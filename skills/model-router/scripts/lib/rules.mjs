// Doctor checks. Each check returns findings: { level: ERROR|WARN|INFO, id, message }.
import fs from "node:fs";
import path from "node:path";
import { SK_DIR, readJson, loadAll, findRepoRoot, containedPath } from "./load.mjs";
import { resolve, candidates } from "./resolve.mjs";
import { ADAPTERS, HARNESSES } from "./adapters/index.mjs";
import { MODELS as ANTIGRAVITY_MODELS } from "./adapters/antigravity.mjs";
import { impliedTools, WRITE_TOOLS } from "./adapters/common.mjs";
import { planFiles, planWiring, fileStatus, driftOf, staleFiles } from "./generate.mjs";
import { runOnline } from "./online.mjs";

const CLASSES = ["fast", "mid", "flagship"];
const BILLING = ["allowance", "credits", "metered"];
const MANDATORY_ROUTES = ["implementer", "scout", "red-team"];
const ROUTE_NAME = /^[a-z0-9][a-z0-9-]*$/;
// Runtime ids reach YAML and TOML files: no whitespace, quotes or control characters.
const RUNTIME_ID = /^[A-Za-z0-9._:/@#+-]+$/;
const ENV_VARS = ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_EFFORT_LEVEL"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStr = (v) => typeof v === "string";
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isStrArr = (v) => Array.isArray(v) && v.every(isStr);
const subset = (a, b) => a.every((x) => b.includes(x));
const finding = (level, id, message) => ({ level, id, message });

// S01 schema. Collects every problem; callers stop when any exists.
export function checkSchema({ catalog, routes, profile, skDir = SK_DIR }) {
  const out = [];
  const bad = (m) => out.push(finding("ERROR", "S01", m));

  // catalog
  const order = isObj(catalog) && isStrArr(catalog.effort_order) ? catalog.effort_order : null;
  if (!isObj(catalog)) bad("catalog is not an object");
  else {
    if (!isNum(catalog.version)) bad("catalog: version must be a number");
    if (!isStr(catalog.verified)) bad("catalog: verified must be a string");
    if (!order) bad("catalog: effort_order must be an array of strings");
    if (!isObj(catalog.models) || !Object.keys(catalog.models).length) bad("catalog: models must be a non-empty object");
    for (const [k, m] of Object.entries(isObj(catalog.models) ? catalog.models : {})) {
      if (!isObj(m)) { bad(`catalog model ${k} is not an object`); continue; }
      if (!isStr(m.family)) bad(`catalog model ${k}: family must be a string`);
      if (!CLASSES.includes(m.class)) bad(`catalog model ${k}: class must be one of ${CLASSES.join(", ")}`);
      if (!isObj(m.usd_per_m) || !isNum(m.usd_per_m.in) || !isNum(m.usd_per_m.out)) bad(`catalog model ${k}: usd_per_m needs numeric in and out`);
      if (!isNum(m.context)) bad(`catalog model ${k}: context must be a number`);
      if (!isStrArr(m.supported_efforts)) bad(`catalog model ${k}: supported_efforts must be an array of strings`);
      else if (order && !subset(m.supported_efforts, order)) bad(`catalog model ${k}: supported_efforts has an effort outside effort_order`);
      if (typeof m.mandatory_reasoning !== "boolean") bad(`catalog model ${k}: mandatory_reasoning must be a boolean`);
      if ("default_effort" in m && !(order && order.includes(m.default_effort))) bad(`catalog model ${k}: default_effort is not in effort_order`);
      if ("openrouter_slug" in m && !isStr(m.openrouter_slug)) bad(`catalog model ${k}: openrouter_slug must be a string`);
      if ("caps" in m && !isObj(m.caps)) bad(`catalog model ${k}: caps must be an object`);
      else if (m.caps?.write_effort_cap !== undefined && !(order && order.includes(m.caps.write_effort_cap))) bad(`catalog model ${k}: write_effort_cap is not in effort_order`);
    }
  }

  // routes
  if (!isObj(routes)) bad("routes is not an object");
  else {
    if (routes.version !== 2) bad("routes: version must be 2");
    if (!isObj(routes.rules)) bad("routes: rules must be an object");
    if (!isStrArr(routes.billing_order_default) || !subset(routes.billing_order_default, BILLING)) bad("routes: billing_order_default must list allowance, credits, metered");
    if (!isStrArr(routes.sensitive_paths)) bad("routes: sensitive_paths must be an array of strings");
    if (!isObj(routes.routes) || !Object.keys(routes.routes).length) bad("routes: routes must be a non-empty object");
    if (isObj(routes.routes)) {
      for (const m of MANDATORY_ROUTES) if (!Object.hasOwn(routes.routes, m)) bad(`routes: mandatory route ${m} is missing`);
    }
    for (const [n, r] of Object.entries(isObj(routes.routes) ? routes.routes : {})) {
      if (!ROUTE_NAME.test(n)) bad(`route ${JSON.stringify(n)}: name must match ${ROUTE_NAME}`);
      if (!isObj(r)) { bad(`route ${n} is not an object`); continue; }
      for (const k of ["description", "purpose"]) if (!isStr(r[k])) bad(`route ${n}: ${k} must be a string`);
      if (!CLASSES.includes(r.class)) bad(`route ${n}: class must be one of ${CLASSES.join(", ")}`);
      if (order && !order.includes(r.effort)) bad(`route ${n}: effort is not in effort_order`);
      if (!isStrArr(r.allowed_efforts) || (order && !subset(r.allowed_efforts, order))) bad(`route ${n}: allowed_efforts must be efforts from effort_order`);
      if (!isObj(r.needs) || ["read", "write", "shell", "web"].some((k) => typeof r.needs[k] !== "boolean")) bad(`route ${n}: needs must hold booleans read, write, shell, web`);
      for (const k of ["read_only", "fresh_context"]) if (typeof r[k] !== "boolean") bad(`route ${n}: ${k} must be a boolean`);
      if (!(Number.isInteger(r.max_turns) || r.max_turns === null)) bad(`route ${n}: max_turns must be an integer or null`);
      if (!isStrArr(r.never)) bad(`route ${n}: never must be an array of strings`);
      if (!(isStr(r.prompt) || r.prompt === null)) bad(`route ${n}: prompt must be a string or null`);
      else if (r.prompt) {
        let inside = true;
        try { containedPath(path.join(skDir, "prompts"), path.resolve(skDir, r.prompt)); } catch { inside = false; }
        if (!inside) bad(`route ${n}: prompt ${r.prompt} must resolve inside prompts/`);
        else if (!fs.existsSync(path.join(skDir, r.prompt))) bad(`route ${n}: prompt file ${r.prompt} not found`);
      }
      if ("max_fallbacks" in r && !(Number.isInteger(r.max_fallbacks) && r.max_fallbacks >= 0)) bad(`route ${n}: max_fallbacks must be a non-negative integer`);
      if ("independence" in r && r.independence !== "author_family_differs") bad(`route ${n}: independence must be author_family_differs`);
      if ("output_schema" in r && !isStr(r.output_schema)) bad(`route ${n}: output_schema must be a string`);
      if ("tools_override" in r && !isStrArr(r.tools_override)) bad(`route ${n}: tools_override must be an array of strings`);
      if ("edit_limits" in r && !isObj(r.edit_limits)) bad(`route ${n}: edit_limits must be an object`);
      else if (isObj(r.edit_limits)) {
        for (const k of ["max_files", "max_changed_lines"]) if (k in r.edit_limits && !isNum(r.edit_limits[k])) bad(`route ${n}: edit_limits.${k} must be a number`);
      }
      if ("allow_max" in r && typeof r.allow_max !== "boolean") bad(`route ${n}: allow_max must be a boolean`);
    }
    if (isObj(routes.lead_policy) && "ask_fallback" in routes.lead_policy && !["allow", "deny"].includes(routes.lead_policy.ask_fallback)) bad("lead_policy: ask_fallback must be allow or deny");
    const e = routes.escalation;
    if (!isObj(e)) bad("routes: escalation must be an object");
    else {
      const known = (n) => isObj(routes.routes) && Object.hasOwn(routes.routes, n);
      if (!isStr(e.route)) bad("escalation: route must be a string");
      else if (isObj(routes.routes) && !known(e.route)) bad(`escalation: route ${e.route} is not a route`);
      if (!isStr(e.escalated_fallbacks_from)) bad("escalation: escalated_fallbacks_from must be a string");
      else if (isObj(routes.routes) && !known(e.escalated_fallbacks_from)) bad(`escalation: escalated_fallbacks_from ${e.escalated_fallbacks_from} is not a route`);
      if (!isStrArr(e.triggers)) bad("escalation: triggers must be an array of strings");
      if (!Array.isArray(e.ladder)) bad("escalation: ladder must be an array");
      else {
        for (const s of e.ladder) {
          if (!isObj(s) || !isNum(s.step)) bad("escalation: every ladder step needs a numeric step");
          else if (!isStr(s.action) && !(CLASSES.includes(s.class) && order && order.includes(s.effort))) bad(`escalation: ladder step ${s.step} needs an action or a class and effort`);
        }
      }
    }
  }

  // profile
  if (!isObj(profile)) bad("profile is not an object");
  else {
    if (!isNum(profile.version)) bad("profile: version must be a number");
    if (!isStr(profile.name)) bad("profile: name must be a string");
    if (!HARNESSES.includes(profile.lead_harness)) bad(`profile: lead_harness must be one of ${HARNESSES.join(", ")}`);
    if ("billing_order" in profile && !(isStrArr(profile.billing_order) && subset(profile.billing_order, BILLING))) bad("profile: billing_order must list allowance, credits, metered");
    if ("lead_model" in profile && !(isStr(profile.lead_model) && profile.lead_model)) bad("profile: lead_model must be a non-empty string");
    if (typeof profile.runtime_ids_verified !== "boolean") bad("profile: runtime_ids_verified must be a boolean");
    if (!Array.isArray(profile.backends) || !profile.backends.length) bad("profile: backends must be a non-empty array");
    const ids = new Set();
    for (const b of Array.isArray(profile.backends) ? profile.backends : []) {
      if (!isObj(b) || !isStr(b.id)) { bad("profile: every backend needs a string id"); continue; }
      if (ids.has(b.id)) bad(`profile: duplicate backend id ${b.id}`);
      ids.add(b.id);
      if (!HARNESSES.includes(b.harness)) bad(`backend ${b.id}: harness must be one of ${HARNESSES.join(", ")}`);
      if (!BILLING.includes(b.billing)) bad(`backend ${b.id}: billing must be one of ${BILLING.join(", ")}`);
      if (!isObj(b.models) || !Object.keys(b.models).length) bad(`backend ${b.id}: models must be a non-empty object`);
      else {
        for (const [k, v] of Object.entries(b.models)) {
          if (isObj(catalog?.models) && !(k in catalog.models)) bad(`backend ${b.id}: unknown catalog model ${k}`);
          if (!isStr(v)) bad(`backend ${b.id}: runtime id for ${k} must be a string`);
          else if (!RUNTIME_ID.test(v)) bad(`backend ${b.id}: runtime id for ${k} must match ${RUNTIME_ID}`);
          // Antigravity runs Google models only, addressed as flash or pro. Every model counts, not only primaries.
          if (b.harness === "antigravity") {
            const fam = isObj(catalog?.models) && isObj(catalog.models[k]) ? catalog.models[k].family : undefined;
            if (fam !== undefined && fam !== "google") bad(`backend ${b.id}: antigravity model ${k} is of family ${fam}, only google models are allowed`);
            if (isStr(v) && !ANTIGRAVITY_MODELS.includes(v)) bad(`backend ${b.id}: antigravity runtime id for ${k} must be one of ${ANTIGRAVITY_MODELS.join(", ")}`);
          }
        }
      }
    }
    const fams = isObj(catalog?.models) ? new Set(Object.values(catalog.models).map((m) => m?.family)) : null;
    const famList = (label, v) => {
      if (!isStrArr(v)) return bad(`${label} must be an array of family names`);
      for (const f of v) if (fams && !fams.has(f)) bad(`${label}: unknown family ${f}`);
    };
    if ("prefer_families" in profile) famList("profile: prefer_families", profile.prefer_families);
    if ("route_prefs" in profile && !isObj(profile.route_prefs)) bad("profile: route_prefs must be an object");
    for (const [n, rp] of Object.entries(isObj(profile.route_prefs) ? profile.route_prefs : {})) {
      if (isObj(routes?.routes) && !Object.hasOwn(routes.routes, n)) bad(`route_prefs ${n}: not a route`);
      if (!isObj(rp) || !("prefer_families" in rp)) bad(`route_prefs ${n}: needs prefer_families`);
      else famList(`route_prefs ${n}: prefer_families`, rp.prefer_families);
    }
    if ("pins" in profile && !isObj(profile.pins)) bad("profile: pins must be an object");
    for (const [n, pin] of Object.entries(isObj(profile.pins) ? profile.pins : {})) {
      if (isObj(routes?.routes) && !Object.hasOwn(routes.routes, n)) bad(`pin ${n}: not a route`);
      const okEntry = (p) => isObj(p) && isStr(p.model) && isStr(p.effort) && (!("backend" in p) || isStr(p.backend));
      if (!isObj(pin) || !okEntry(pin.primary)) bad(`pin ${n}: primary needs model and effort`);
      else if ("fallbacks" in pin && !(Array.isArray(pin.fallbacks) && pin.fallbacks.every(okEntry))) bad(`pin ${n}: fallbacks need model and effort`);
    }
  }
  return out;
}

// Every resolved entry (routes and ladder) and every declared pin, for the per-model rules.
function* uses({ routes, profile, resolved }) {
  const roles = (r) => [["primary", r.primary], ...r.fallbacks.map((f, i) => [`fallback ${i + 1}`, f])].filter(([, e]) => e);
  for (const [name, r] of Object.entries(resolved.routes)) {
    for (const [role, entry] of roles(r)) yield { where: `route ${name} ${role}`, name, role, route: routes.routes[name], entry };
    for (const [fam, chain] of Object.entries(r.by_author_family ?? {})) {
      for (const [role, entry] of roles(chain)) yield { where: `route ${name} by_author_family ${fam} ${role}`, name, role, route: routes.routes[name], entry, byFamily: fam };
    }
  }
  const base = routes.routes[routes.escalation.route];
  for (const s of resolved.escalation) {
    if (s.action || !base) continue;
    for (const [role, entry] of roles(s)) yield { where: `ladder step ${s.step} ${role}`, name: routes.escalation.route, role, route: { ...base, class: s.class }, entry, ladder: true };
  }
  for (const [name, pin] of Object.entries(profile.pins ?? {})) {
    const route = routes.routes[name];
    if (!route) continue;
    const list = [["primary", pin.primary], ...(pin.fallbacks ?? []).map((f, i) => [`fallback ${i + 1}`, f])];
    for (const [role, entry] of list) yield { where: `pin ${name} ${role}`, name, role, route, entry, pin: true };
  }
}

const writes = (route) => Boolean(route?.needs?.write || route?.needs?.shell);

// R03-R13. Needs a resolved profile.
export function checkRules({ catalog, routes, profile, resolved, skDir = SK_DIR }) {
  const out = [];
  const err = (id, m) => out.push(finding("ERROR", id, m));
  const rk = (e) => catalog.effort_order.indexOf(e);
  const list = Object.entries(routes.routes);
  const all = [...uses({ routes, profile, resolved })];

  // R03 effort supported and allowed; R04 no none on mandatory reasoning
  for (const [n, r] of list) if (!r.allowed_efforts.includes(r.effort)) err("R03", `route ${n}: effort ${r.effort} is not in its allowed_efforts`);
  for (const u of all) {
    const m = catalog.models[u.entry.model];
    if (!m) continue;
    if (!m.supported_efforts.includes(u.entry.effort)) err("R03", `${u.where} (${u.entry.model}): effort ${u.entry.effort} is not in supported_efforts`);
    if (u.role === "primary" && !u.ladder && !u.pin && !u.route.allowed_efforts.includes(u.entry.effort)) err("R03", `${u.where}: effort ${u.entry.effort} is not in allowed_efforts`);
    if (u.entry.effort === "none" && m.mandatory_reasoning) err("R04", `${u.where} (${u.entry.model}): effort none on a mandatory-reasoning model`);
  }

  // R05 implementer efforts within medium..high
  const impl = routes.routes.implementer;
  if (impl && !subset(impl.allowed_efforts, ["medium", "high"])) err("R05", "implementer allowed_efforts must be within medium and high");
  for (const u of all) if (u.name === "implementer" && !u.ladder && !["medium", "high"].includes(u.entry.effort)) err("R05", `${u.where}: effort ${u.entry.effort} is outside medium and high`);

  // R06 write or shell routes: mid class at most high; model write_effort_cap honored (ladder included)
  for (const [n, r] of list) {
    if (writes(r) && r.class === "mid" && r.allowed_efforts.some((e) => rk(e) > rk("high"))) err("R06", `route ${n}: write route on mid class allows an effort above high`);
  }
  const base = routes.routes[routes.escalation.route];
  for (const s of routes.escalation.ladder) {
    if (writes(base) && s.class === "mid" && rk(s.effort) > rk("high")) err("R06", `ladder step ${s.step}: mid class write step above high`);
  }
  for (const u of all) {
    const cap = catalog.models[u.entry.model]?.caps?.write_effort_cap;
    if (!writes(u.route)) continue;
    if (cap && rk(u.entry.effort) > rk(cap)) err("R06", `${u.where} (${u.entry.model}): effort ${u.entry.effort} exceeds write_effort_cap ${cap}`);
    if (u.route.class === "mid" && rk(u.entry.effort) > rk("high")) err("R06", `${u.where}: write route on mid class above high`);
  }

  // R07 flagship never max unless allow_max
  for (const [n, r] of list) if (r.class === "flagship" && !r.allow_max && r.allowed_efforts.includes("max")) err("R07", `route ${n}: flagship allows max without allow_max`);
  for (const s of routes.escalation.ladder) if (s.class === "flagship" && s.effort === "max") err("R07", `ladder step ${s.step}: flagship at max`);
  for (const u of all) if (u.route.class === "flagship" && !u.route.allow_max && u.entry.effort === "max") err("R07", `${u.where}: flagship at max`);

  // R08 read-only routes and red-team
  for (const [n, r] of list) if (r.read_only && writes(r)) err("R08", `route ${n}: read_only route needs write or shell`);
  const rt = routes.routes["red-team"];
  if (rt) {
    if (Object.values(rt.needs).some(Boolean)) err("R08", "red-team needs must all be false");
    if (!rt.independence) err("R08", "red-team needs independence");
    if (!isStr(rt.output_schema)) err("R08", "red-team needs output_schema");
    else {
      try { readJson(path.join(skDir, rt.output_schema)); } catch (e) { err("R08", `red-team output_schema unreadable: ${e.message}`); }
    }
    const author = resolved.routes.implementer?.primary?.family;
    const r = resolved.routes["red-team"];
    for (const e of [r?.primary, ...(r?.fallbacks ?? [])].filter(Boolean)) {
      if (author && e.family === author) err("R08", `red-team chain contains ${e.model} of the author family ${author}`);
    }
    for (const u of all) {
      if (u.name === "red-team" && u.byFamily && u.entry.family === u.byFamily) err("R08", `${u.where}: ${u.entry.model} is of the excluded author family ${u.byFamily}`);
    }
  }

  // R09 scout
  const scout = routes.routes.scout;
  if (scout) {
    if (!isObj(scout.edit_limits)) err("R09", "scout needs edit_limits");
    else {
      if (!(scout.edit_limits.max_files <= 3)) err("R09", "scout edit_limits.max_files must be at most 3");
      if (!(scout.edit_limits.max_changed_lines <= 150)) err("R09", "scout edit_limits.max_changed_lines must be at most 150");
    }
    if (scout.needs.shell) err("R09", "scout must not have shell");
    if (!subset(scout.allowed_efforts, ["low", "medium"])) err("R09", "scout allowed_efforts must be within low and medium");
  }

  // R10 ladder
  const esc = routes.escalation;
  const ladder = esc.ladder;
  if (!ladder.length) err("R10", "escalation.ladder must not be empty");
  if (!base) err("R10", `escalation.route ${esc.route} is not a route`);
  if (!routes.routes[esc.escalated_fallbacks_from]) err("R10", `escalated_fallbacks_from ${esc.escalated_fallbacks_from} is not a route`);
  ladder.forEach((s, i) => { if (s.step !== i + 1) err("R10", `ladder step ${i + 1} is numbered ${s.step}`); });
  if (ladder.length && ladder[ladder.length - 1].action !== "stop_and_report") err("R10", "last ladder step must be stop_and_report");
  let prev = -1;
  let mids = 0;
  let first = true;
  for (const s of ladder) {
    if (s.action) continue;
    if (first && base && s.class !== base.class) err("R10", `ladder step ${s.step}: first step class must equal the ${esc.route} class ${base.class}`);
    first = false;
    const key = CLASSES.indexOf(s.class) * 100 + rk(s.effort);
    if (key < prev) err("R10", `ladder step ${s.step}: class or effort goes down`);
    prev = key;
    if (s.class === "mid") mids++;
    if (s.class === "flagship") {
      if (!["high", "xhigh"].includes(s.effort)) err("R10", `ladder step ${s.step}: flagship effort must be high or xhigh`);
      if (mids < 2) err("R10", `ladder step ${s.step}: flagship before two mid steps`);
    }
  }

  // R13 tools_override may only narrow the tools the route's needs imply; read_only never gains write or shell
  for (const [n, r] of list) {
    if (!Array.isArray(r.tools_override)) continue;
    const implied = impliedTools(r);
    for (const t of r.tools_override) {
      if (r.read_only && WRITE_TOOLS.includes(t)) err("R13", `route ${n}: read_only route cannot hold tool ${t} through tools_override`);
      else if (!implied.includes(t)) err("R13", `route ${n}: tools_override ${t} is not implied by the route's needs`);
    }
  }

  // R11 sensitive paths
  if (!routes.sensitive_paths.length) err("R11", "sensitive_paths must not be empty");

  // R12 metered pin primary while a cheaper-billing candidate exists
  for (const [name, pin] of Object.entries(profile.pins ?? {})) {
    const route = routes.routes[name];
    if (!route || route.independence) continue;
    const p = resolved.routes[name]?.primary;
    const backend = p && profile.backends.find((b) => b.id === p.backend);
    if (!backend || backend.billing !== "metered") continue;
    if (candidates(catalog, routes, profile, route, null, name).list.some((c) => c.backend.billing !== "metered")) {
      out.push(finding("WARN", "R12", `route ${name}: pinned primary ${pin.primary.model} is metered while an allowance or credits candidate exists`));
    }
  }
  return out;
}

// X01, X02 and P02 from the resolver, plus its warnings (A01 for capability, X02 for fallbacks).
export function checkResolution(resolved) {
  const out = [];
  for (const e of resolved.errors) out.push(finding("ERROR", e.code, `${e.route ? `route ${e.route}: ` : ""}${e.message} ${e.hint}`));
  for (const [name, r] of Object.entries(resolved.routes)) {
    for (const w of r.warnings) out.push(w.startsWith("Web access") ? finding("WARN", "A01", w) : finding("WARN", "X02", `route ${name}: ${w}`));
  }
  return out;
}

// A01 warnings from each adapter. Route warnings only for routes that produce a file;
// harness-wide warnings once per profile, when the adapter owns at least one such route.
export function checkAdapters({ routes, profile, resolved }) {
  const out = [];
  for (const adapter of Object.values(ADAPTERS)) {
    let owns = false;
    for (const [name, route] of Object.entries(routes.routes)) {
      const res = resolved.routes[name];
      if (res?.primary?.harness !== adapter.id || !route.prompt) continue;
      owns = true;
      for (const e of adapter.validate?.({ route, name, resolved: res, profile }) ?? []) out.push(finding("ERROR", "A02", e));
      for (const w of adapter.warnings({ route, name, resolved: res, profile })) out.push(finding("WARN", "A01", w));
    }
    if (owns) for (const w of adapter.harnessWarnings?.({ profile }) ?? []) out.push(finding("WARN", "A01", `${adapter.id}: ${w}`));
  }
  return out;
}

function checkLink(root, link, target) {
  const rel = path.relative(root, link);
  try {
    if (!fs.lstatSync(link).isSymbolicLink()) return finding("ERROR", "W02", `${rel} is not a symlink`);
    if (fs.realpathSync(link) !== fs.realpathSync(target)) return finding("ERROR", "W02", `${rel} does not resolve to ${path.relative(root, target)}`);
  } catch {
    return finding("ERROR", "W02", `${rel} is missing or dangling`);
  }
  return null;
}

// W02 symlinks, W03 plugin manifest, W04 stray agent files, W06 hook wiring of the other harnesses.
// W01 is covered by G01.
export function checkWiring({ routes, resolved, root, skDir = SK_DIR }) {
  const out = [];
  for (const f of planWiring({ routes, resolved, root, skDir })) {
    if (f.needs && !fs.existsSync(path.resolve(root, f.needs))) out.push(finding("WARN", "W06", `${f.path} runs ${f.needs}, which does not exist relative to the project root ${root} (hooks run from the project root)`));
    const st = fileStatus(f, root);
    if (st === "missing") out.push(finding("WARN", "W06", `${f.path} is missing, so the hook does not enforce routing there (run generate)`));
    else if (st === "differs") out.push(finding("WARN", "W06", `${f.path} differs from the generated hook wiring (run generate)`));
    else if (st === "foreign") out.push(finding("WARN", "W06", `${f.path} holds hooks not written by model-router; add the hook by hand: ${f.command}`));
  }
  const names = Object.entries(resolved.routes).filter(([n, r]) => r.primary?.harness === "claude-code" && routes.routes[n].prompt).map(([n]) => n);
  if (names.length) {
    for (const n of names) out.push(checkLink(root, path.join(root, ".claude", "agents", `${n}.md`), path.join(root, "agents", `${n}.md`)));
    out.push(checkLink(root, path.join(root, ".claude", "skills", "model-router"), path.join(root, "skills", "model-router")));
  }
  try {
    const p = readJson(path.join(root, ".claude-plugin", "plugin.json"));
    if (typeof p.version !== "string" || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(p.version)) out.push(finding("ERROR", "W03", "plugin.json version is not semver"));
    if ("agents" in p) {
      for (const a of [].concat(p.agents)) {
        if (typeof a !== "string" || !a.startsWith("./") || !a.endsWith(".md") || !fs.existsSync(path.join(root, a))) out.push(finding("ERROR", "W03", `plugin.json agents entry ${JSON.stringify(a)} is not an existing ./...md path`));
      }
    }
  } catch (e) {
    out.push(finding("ERROR", "W03", `plugin.json unreadable: ${e.message}`));
  }
  let claudeVersion;
  try { claudeVersion = readJson(path.join(root, ".claude-plugin", "plugin.json")).version; } catch { /* reported above */ }
  const others = [
    [".codex-plugin/plugin.json", (p) => p.extensions?.["com.openai"]?.hooks],
    [".github/plugin/plugin.json", (p) => p.hooks],
    [".antigravity-plugin/plugin.json", () => undefined],
  ];
  for (const [rel, hooksOf] of others) {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) continue;
    try {
      const p = readJson(file);
      if (typeof p.version !== "string" || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(p.version)) out.push(finding("ERROR", "W03", `${rel} version is not semver`));
      else if (p.version !== claudeVersion) out.push(finding("ERROR", "W03", `${rel} version ${p.version} differs from .claude-plugin/plugin.json version ${claudeVersion}`));
      const hp = hooksOf(p);
      if (hp !== undefined && (typeof hp !== "string" || !fs.existsSync(path.resolve(root, hp)))) out.push(finding("ERROR", "W03", `${rel} hooks path ${JSON.stringify(hp)} does not exist`));
    } catch (e) {
      out.push(finding("ERROR", "W03", `${rel} unreadable: ${e.message}`));
    }
  }
  const owned = new Set(Object.entries(routes.routes).filter(([, r]) => r.prompt).map(([n]) => n));
  try {
    for (const f of fs.readdirSync(path.join(root, "agents"))) {
      if (f.endsWith(".md") && !owned.has(f.slice(0, -3))) out.push(finding("WARN", "W04", `agents/${f} belongs to no route`));
    }
  } catch { /* no agents dir: G01 reports missing files */ }
  return out.filter(Boolean);
}

// W05: files of a known route in an adapter dir that the current profile no longer generates.
export function checkStale({ routes, profile, resolved, root, skDir = SK_DIR }) {
  const files = planFiles({ routes, profile, resolved, skDir });
  return staleFiles(files, routes, root).map((f) => finding("WARN", "W05", `${f} is not generated by profile ${profile.name} (stale?); delete it by hand if unused`));
}

// G01: generated files for the default profile must match the files on disk.
export function checkDrift({ catalog, routes, skDir = SK_DIR, root }) {
  const profile = readJson(path.join(skDir, "profiles", "default.json"));
  const resolved = resolve(catalog, routes, profile);
  if (resolved.errors.length) return [finding("ERROR", "G01", "default profile does not resolve, so drift cannot be checked")];
  const files = planFiles({ routes, profile, resolved, skDir, withResolved: true });
  return driftOf(files, root).map((d) => finding("ERROR", "G01", `${d.path} ${d.reason === "missing" ? "is missing" : "differs from the generated output"} (run generate)`));
}

export const checkEnv = (env) => ENV_VARS.filter((v) => env[v]).map((v) => finding("WARN", "E01", `${v} is set and can override routing`));

export const checkProfile = (profile) =>
  profile.runtime_ids_verified === false ? [finding("WARN", "P01", `profile ${profile.name}: runtime ids are not verified; check them against the harness before use`)] : [];

// An exception inside a check becomes an ERROR finding, never a stack trace.
const safe = (label, fn) => {
  try {
    return fn();
  } catch (e) {
    return [finding("ERROR", "I01", `${label} failed: ${e.message}`)];
  }
};

// Schema, then resolution, then the guardrail rules and adapter checks.
// resolved is null when the schema is invalid or resolution throws; findings then hold the errors.
export function guard({ catalog, routes, profile, skDir = SK_DIR }) {
  const schema = checkSchema({ catalog, routes, profile, skDir });
  if (schema.length) return { resolved: null, findings: schema };
  let resolved;
  try {
    resolved = resolve(catalog, routes, profile);
  } catch (e) {
    return { resolved: null, findings: [finding("ERROR", "I01", `resolve failed: ${e.message}`)] };
  }
  return {
    resolved,
    findings: [...safe("rules", () => checkRules({ catalog, routes, profile, resolved, skDir })), ...safe("adapter checks", () => checkAdapters({ routes, profile, resolved }))],
  };
}

// All offline checks. root null skips wiring and drift.
export function runChecks({ catalog, routes, profile, skDir = SK_DIR, root = null, env = {} }) {
  const { resolved, findings } = guard({ catalog, routes, profile, skDir });
  if (!resolved) return findings;
  const out = [...safe("resolution", () => checkResolution(resolved)), ...findings];
  if (root) out.push(...safe("wiring", () => checkWiring({ routes, resolved, root, skDir })), ...safe("drift", () => checkDrift({ catalog, routes, skDir, root })), ...safe("stale files", () => checkStale({ routes, profile, resolved, root, skDir })));
  else out.push(finding("INFO", "W02", "wiring and drift checks skipped (no repo root)"));
  out.push(...checkEnv(env), ...checkProfile(profile));
  return out;
}

// Full doctor run: load files, run checks, optionally compare with OpenRouter.
export async function doctor({ profilePath, online = false, skDir = SK_DIR, root = findRepoRoot(skDir), env = process.env } = {}) {
  let out;
  let data;
  try {
    data = loadAll({ profilePath, skDir });
  } catch (e) {
    out = [finding("ERROR", "S01", `cannot read input files: ${e.message}`)];
  }
  if (data) {
    out = safe("doctor", () => runChecks({ ...data, skDir, root, env }));
    if (online) out.push(...(await runOnline(data.catalog, env)));
  }
  const errors = out.filter((f) => f.level === "ERROR").length;
  const warnings = out.filter((f) => f.level === "WARN").length;
  return { findings: out, errors, warnings };
}
