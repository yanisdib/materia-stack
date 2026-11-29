#!/usr/bin/env node
// Lint for routes.json and the files wired to it. Zero dependencies, Node >= 18.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ENV_VARS = ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_EFFORT_LEVEL"];
const WRITE_TOOLS = ["Edit", "Write", "Bash"];
const AGENT_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isStrArr = (v) => Array.isArray(v) && v.every((x) => typeof x === "string");
const isSubset = (a, b) => a.every((x) => b.includes(x));
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

function collector() {
  const out = [];
  const add = (level) => (rule, message) => out.push({ level, rule, message });
  return { out, err: add("ERROR"), warn: add("WARN") };
}

// Every (route, role, entry) that names a model, for the per-model rules.
function* uses(registry) {
  for (const [name, route] of Object.entries(registry.routes ?? {})) {
    if (!isObj(route)) continue;
    if (isObj(route.primary)) yield { route: name, role: "primary", entry: route.primary, tools: route.tools ?? [] };
    for (const [i, fb] of (Array.isArray(route.fallbacks) ? route.fallbacks : []).entries()) {
      if (isObj(fb)) yield { route: name, role: `fallback ${i + 1}`, entry: fb, tools: route.tools ?? [] };
    }
  }
}

export function checkRegistry(registry, { skillDir = path.join(scriptDir, "..") } = {}) {
  const { out, err } = collector();
  if (!isObj(registry)) {
    err("R01", "registry is not an object");
    return out;
  }

  // R01 schema
  for (const k of ["version", "verified", "rules", "sensitive_paths", "models", "routes", "escalation"]) {
    if (!(k in registry)) err("R01", `missing top-level key ${k}`);
  }
  const order = registry.rules?.effort_order;
  if (!isStrArr(order)) err("R01", "rules.effort_order must be an array of strings");
  const efforts = isStrArr(order) ? order : [];
  const models = isObj(registry.models) ? registry.models : {};
  const routes = isObj(registry.routes) ? registry.routes : {};
  if (!isObj(registry.models)) err("R01", "models must be an object");
  if (!isObj(registry.routes)) err("R01", "routes must be an object");

  for (const [key, m] of Object.entries(models)) {
    if (!isObj(m)) { err("R01", `model ${key} is not an object`); continue; }
    for (const f of ["backend", "family", "class", "slug"]) {
      if (typeof m[f] !== "string") err("R01", `model ${key}: ${f} must be a string`);
    }
    if (!isObj(m.usd_per_m) || typeof m.usd_per_m.in !== "number" || typeof m.usd_per_m.out !== "number") err("R01", `model ${key}: usd_per_m needs numeric in and out`);
    if (typeof m.context !== "number") err("R01", `model ${key}: context must be a number`);
    if (!isStrArr(m.supported_efforts)) err("R01", `model ${key}: supported_efforts must be an array of strings`);
    else for (const e of m.supported_efforts) if (!efforts.includes(e)) err("R01", `model ${key}: unknown effort ${e}`);
    if (typeof m.mandatory_reasoning !== "boolean") err("R01", `model ${key}: mandatory_reasoning must be a boolean`);
    if (m.backend === "pro" && typeof m.alias !== "string") err("R01", `model ${key}: pro model needs an alias`);
    if (m.backend === "openrouter" && typeof m.default_effort !== "string") err("R01", `model ${key}: openrouter model needs default_effort`);
  }

  const checkEntry = (where, e) => {
    if (!isObj(e)) { err("R01", `${where} is not an object`); return false; }
    if (typeof e.model !== "string" || !(e.model in models)) { err("R01", `${where}: unknown model ${JSON.stringify(e.model)}`); return false; }
    if (typeof e.effort !== "string" || !efforts.includes(e.effort)) err("R01", `${where}: effort ${JSON.stringify(e.effort)} not in effort_order`);
    if (!isStrArr(e.allowed_efforts)) { err("R01", `${where}: allowed_efforts must be an array of strings`); return false; }
    for (const a of e.allowed_efforts) if (!efforts.includes(a)) err("R01", `${where}: allowed effort ${a} not in effort_order`);
    return true;
  };

  for (const [name, r] of Object.entries(routes)) {
    if (!isObj(r)) { err("R01", `route ${name} is not an object`); continue; }
    if (typeof r.purpose !== "string") err("R01", `route ${name}: purpose must be a string`);
    if (!(typeof r.agent === "string" || r.agent === null)) err("R01", `route ${name}: agent must be a string or null`);
    if (r.access !== "tools" && r.access !== "none") err("R01", `route ${name}: access must be "tools" or "none"`);
    if (!isStrArr(r.tools)) err("R01", `route ${name}: tools must be an array of strings`);
    if (!(Number.isInteger(r.max_turns) || r.max_turns === null)) err("R01", `route ${name}: max_turns must be an integer or null`);
    if (typeof r.omit_claude_md !== "boolean") err("R01", `route ${name}: omit_claude_md must be a boolean`);
    if (!isStrArr(r.never)) err("R01", `route ${name}: never must be an array of strings`);
    if (!Array.isArray(r.fallbacks) || r.fallbacks.length === 0) err("R01", `route ${name}: fallbacks must be a non-empty array`);
    if (checkEntry(`route ${name} primary`, r.primary) && !r.primary.allowed_efforts.includes(r.primary.effort)) {
      err("R03", `route ${name}: primary effort ${r.primary.effort} not in its allowed_efforts`);
    }
    for (const [i, fb] of (Array.isArray(r.fallbacks) ? r.fallbacks : []).entries()) {
      if (checkEntry(`route ${name} fallback ${i + 1}`, fb) && !fb.allowed_efforts.includes(fb.effort)) {
        err("R03", `route ${name}: fallback ${i + 1} effort ${fb.effort} not in its allowed_efforts`);
      }
    }
  }

  // Per-use rules: R02, R03, R04, R06, R07, R12
  for (const { route, role, entry, tools } of uses(registry)) {
    const m = models[entry.model];
    if (!m) continue;
    const label = `route ${route} ${role} (${entry.model})`;
    const all = [entry.effort, ...(Array.isArray(entry.allowed_efforts) ? entry.allowed_efforts : [])];
    if (Array.isArray(m.supported_efforts)) {
      for (const e of all) if (!m.supported_efforts.includes(e)) err("R03", `${label}: effort ${e} not in supported_efforts`);
    }
    if (m.mandatory_reasoning === true && all.includes("none")) err("R04", `${label}: effort none on a mandatory-reasoning model`);
    const slug = String(m.slug);
    const rank = (e) => efforts.indexOf(e);
    const writes = Array.isArray(tools) && tools.some((t) => WRITE_TOOLS.includes(t));
    if (slug.includes("sonnet") && writes && all.some((e) => rank(e) > rank("high"))) err("R06", `${label}: Sonnet with write tools above high`);
    if (slug.includes("opus")) {
      if (all.includes("max")) err("R07", `${label}: Opus at max`);
      if (Array.isArray(entry.allowed_efforts) && !isSubset(entry.allowed_efforts, ["high", "xhigh"])) err("R07", `${label}: Opus allowed_efforts must be within high and xhigh`);
    }
    if (role === "primary" && m.backend !== "pro" && !routes[route].independence) err("R12", `${label}: primary is not backend pro and the route sets no independence`);
  }

  // R02 cross-family fallback
  for (const [name, r] of Object.entries(routes)) {
    const p = models[r?.primary?.model];
    if (!p || !Array.isArray(r.fallbacks)) continue;
    const ok = r.fallbacks.some((f) => models[f?.model]?.family !== p.family && models[f?.model]?.class === p.class);
    if (!ok) err("R02", `route ${name}: no fallback with a different family and the same class as the primary`);
  }

  // R05 implementer, R09 scout
  const impl = routes.implementer;
  if (impl?.primary && Array.isArray(impl.primary.allowed_efforts) && !isSubset(impl.primary.allowed_efforts, ["medium", "high"])) {
    err("R05", "implementer allowed_efforts must be a subset of medium and high");
  }
  for (const fb of impl?.fallbacks ?? []) {
    if (Array.isArray(fb?.allowed_efforts) && !isSubset(fb.allowed_efforts, ["medium", "high"])) err("R05", "implementer fallback allowed_efforts must be a subset of medium and high");
  }
  const scout = routes.scout;
  if (scout) {
    if (Array.isArray(scout.primary?.allowed_efforts) && !isSubset(scout.primary.allowed_efforts, ["low", "medium"])) err("R09", "scout primary allowed_efforts must be a subset of low and medium");
    const ds = (scout.fallbacks ?? []).filter((f) => models[f?.model]?.family === "deepseek");
    if (ds.length === 0 || ds.some((f) => f.effort !== "none")) err("R09", "scout needs a DeepSeek fallback with effort none");
    if (!isObj(scout.edit_limits)) err("R09", "scout needs edit_limits");
  }

  // R08 read-only roles
  for (const name of ["reviewer", "architect"]) {
    const bad = (routes[name]?.tools ?? []).filter((t) => WRITE_TOOLS.includes(t));
    if (bad.length) err("R08", `${name} has write tools: ${bad.join(", ")}`);
  }
  const rt = routes["red-team"];
  if (rt) {
    if (rt.access !== "none") err("R08", 'red-team access must be "none"');
    if (!Array.isArray(rt.tools) || rt.tools.length) err("R08", "red-team tools must be empty");
    if (!rt.independence) err("R08", "red-team needs independence");
    if (typeof rt.output_schema !== "string") err("R08", "red-team needs output_schema");
    else {
      try { readJson(path.join(skillDir, rt.output_schema)); } catch (e) { err("R08", `red-team output_schema unreadable: ${e.message}`); }
    }
    for (const { entry } of uses({ routes: { "red-team": rt } })) {
      if (models[entry.model]?.family === "anthropic") err("R08", `red-team chain contains anthropic model ${entry.model}`);
    }
  }

  // R10 ladder, R06 for ladder steps
  const esc = registry.escalation;
  const ladder = esc?.ladder;
  if (!Array.isArray(ladder) || ladder.length === 0) err("R10", "escalation.ladder must be a non-empty array");
  else {
    const rank = (e) => efforts.indexOf(e);
    const inherit = routes[esc.route]?.tools ?? [];
    const writes = inherit.some((t) => WRITE_TOOLS.includes(t));
    if (!routes[esc.route]) err("R10", `escalation.route ${esc.route} is not a route`);
    ladder.forEach((s, i) => { if (s?.step !== i + 1) err("R10", `ladder step ${i + 1} is numbered ${s?.step}`); });
    if (ladder[ladder.length - 1]?.action !== "stop_and_report") err("R10", "last ladder step must be stop_and_report");
    const last = {};
    let sonnetSteps = 0;
    for (const s of ladder) {
      if (!s || s.action) continue;
      const slug = String(models[s.model]?.slug ?? "");
      if (!models[s.model]) { err("R10", `ladder step ${s.step}: unknown model ${s.model}`); continue; }
      if (!efforts.includes(s.effort)) { err("R10", `ladder step ${s.step}: unknown effort ${s.effort}`); continue; }
      if (slug.includes("sonnet")) {
        if (rank(s.effort) > rank("high")) err("R10", `ladder step ${s.step}: Sonnet above high`);
        if (writes && rank(s.effort) > rank("high")) err("R06", `ladder step ${s.step}: Sonnet with write tools above high`);
        sonnetSteps++;
      }
      if (slug.includes("opus")) {
        if (!["high", "xhigh"].includes(s.effort)) err("R10", `ladder step ${s.step}: Opus must be high or xhigh`);
        if (s.effort === "max") err("R07", `ladder step ${s.step}: Opus at max`);
        if (sonnetSteps < 2) err("R10", `ladder step ${s.step}: Opus before two Sonnet steps`);
      }
      if (s.model in last && rank(s.effort) < rank(last[s.model])) err("R10", `ladder step ${s.step}: effort decreases within ${s.model}`);
      last[s.model] = s.effort;
    }
    const first = ladder[0];
    if (first?.model !== routes.implementer?.primary?.model) err("R10", "ladder step 1 model must equal the implementer primary model");
  }

  // R11 sensitive paths
  if (!isStrArr(registry.sensitive_paths) || registry.sensitive_paths.length === 0) err("R11", "sensitive_paths must be a non-empty array of strings");

  return out;
}

export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end < 0) return null;
  const fm = {};
  for (const line of lines.slice(1, end)) {
    const i = line.indexOf(":");
    if (i > 0) fm[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return fm;
}

export function checkWiring(registry, repoDir) {
  const { out, err, warn } = collector();
  const routes = isObj(registry?.routes) ? registry.routes : {};
  const models = isObj(registry?.models) ? registry.models : {};
  const agents = new Set();

  for (const [name, r] of Object.entries(routes)) {
    if (!r?.agent) continue;
    agents.add(r.agent);
    const file = path.join(repoDir, "agents", `${r.agent}.md`);
    let fm = null;
    try { fm = parseFrontmatter(fs.readFileSync(file, "utf8")); } catch { /* reported below */ }
    if (!fm) { err("W01", `route ${name}: agents/${r.agent}.md missing or has no frontmatter`); continue; }
    const want = {
      name: r.agent,
      model: models[r.primary?.model]?.alias,
      effort: r.primary?.effort,
      maxTurns: String(r.max_turns),
    };
    for (const [k, v] of Object.entries(want)) if (fm[k] !== v) err("W01", `agents/${r.agent}.md: ${k} is ${JSON.stringify(fm[k])}, expected ${JSON.stringify(v)}`);
    const tools = (fm.tools ?? "").split(",").map((t) => t.trim()).filter(Boolean).sort().join(",");
    if (tools !== [...(r.tools ?? [])].sort().join(",")) err("W01", `agents/${r.agent}.md: tools differ from route ${name}`);
    if ((fm.omitClaudeMd === "true") !== (r.omit_claude_md === true)) err("W01", `agents/${r.agent}.md: omitClaudeMd does not match omit_claude_md`);
    if (models[r.primary?.model]?.backend === "pro" && !AGENT_EFFORTS.includes(fm.effort)) err("W01", `agents/${r.agent}.md: effort ${fm.effort} is not a Claude Code effort`);

    const link = path.join(repoDir, ".claude", "agents", `${r.agent}.md`);
    checkLink(link, path.join(repoDir, "agents", `${r.agent}.md`), err, "W02");
  }
  checkLink(path.join(repoDir, ".claude", "skills", "model-router"), path.join(repoDir, ".agents", "skills", "model-router"), err, "W02");

  // W03 plugin manifest
  const manifest = path.join(repoDir, ".claude-plugin", "plugin.json");
  try {
    const p = readJson(manifest);
    if (typeof p.version !== "string" || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/.test(p.version)) err("W03", "plugin.json version is not semver");
    if ("agents" in p) {
      for (const a of [].concat(p.agents)) {
        if (typeof a !== "string" || !a.startsWith("./") || !a.endsWith(".md") || !fs.existsSync(path.join(repoDir, a))) err("W03", `plugin.json agents entry ${JSON.stringify(a)} is not an existing ./...md path`);
      }
    }
  } catch (e) {
    err("W03", `plugin.json unreadable: ${e.message}`);
  }

  // W04 stray agents
  try {
    for (const f of fs.readdirSync(path.join(repoDir, "agents"))) {
      if (f.endsWith(".md") && !agents.has(f.slice(0, -3))) warn("W04", `agents/${f} belongs to no route`);
    }
  } catch { /* no agents dir: W01 already reports */ }
  return out;
}

function checkLink(link, target, err, rule) {
  const rel = path.relative(process.cwd(), link) || link;
  try {
    if (!fs.lstatSync(link).isSymbolicLink()) return err(rule, `${rel} is not a symlink`);
    if (fs.realpathSync(link) !== fs.realpathSync(target)) err(rule, `${rel} does not resolve to ${path.basename(target)}`);
  } catch {
    err(rule, `${rel} is missing or dangling`);
  }
}

export function checkEnv(env) {
  return ENV_VARS.filter((v) => env[v]).map((v) => ({ level: "WARN", rule: "E01", message: `${v} is set and can override routing` }));
}

export function checkOnline(registry, modelsJson) {
  const { out, err, warn } = collector();
  const list = Array.isArray(modelsJson?.data) ? modelsJson.data : [];
  const byId = new Map(list.map((m) => [m.id, m]));
  const verified = Date.parse(registry.verified) / 1000;
  const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());
  const prefixes = new Set();
  for (const [key, m] of Object.entries(registry.models ?? {})) {
    if (m.backend !== "openrouter") continue;
    prefixes.add(m.slug.split("/")[0]);
    const live = byId.get(m.slug);
    if (!live) { err("O01", `${key}: slug ${m.slug} not found`); continue; }
    const r = live.reasoning;
    if (!r) continue;
    if (r.supported_efforts && !same(r.supported_efforts, m.supported_efforts)) warn("O01", `${key}: supported_efforts differ from the live list`);
    if (typeof r.mandatory === "boolean" && r.mandatory !== m.mandatory_reasoning) warn("O01", `${key}: mandatory differs from the live list`);
    if (r.default_effort && r.default_effort !== m.default_effort) warn("O01", `${key}: default_effort differs from the live list`);
  }
  const known = new Set(Object.values(registry.models ?? {}).map((m) => m.slug));
  for (const prefix of prefixes) {
    const fresh = list.filter((m) => m.id.startsWith(`${prefix}/`) && !known.has(m.id) && m.created > verified).map((m) => m.id);
    if (fresh.length) warn("O01", `newer ${prefix} models since ${registry.verified} (may include unrelated models): ${fresh.slice(0, 5).join(", ")}`);
  }
  return out;
}

function findRepo(from) {
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, ".claude-plugin", "plugin.json"))) return d;
    if (path.dirname(d) === d) return null;
  }
}

export async function main(argv, env = process.env) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const registryFile = path.resolve(opt("--registry") ?? path.join(scriptDir, "..", "routes.json"));
  const results = [];
  let registry;
  try {
    registry = readJson(registryFile);
  } catch (e) {
    results.push({ level: "ERROR", rule: "R01", message: `cannot read ${registryFile}: ${e.message}` });
  }
  if (registry) {
    const skillDir = path.join(scriptDir, "..");
    results.push(...checkRegistry(registry, { skillDir }));
    const repo = opt("--repo") ? path.resolve(opt("--repo")) : findRepo(scriptDir);
    if (repo && isObj(registry.routes)) results.push(...checkWiring(registry, repo));
    else console.log("wiring checks skipped");
    results.push(...checkEnv(env));
    if (argv.includes("--online")) {
      try {
        const res = await fetch(env.ROUTER_MODELS_URL || "https://openrouter.ai/api/v1/models");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        results.push(...checkOnline(registry, await res.json()));
      } catch (e) {
        results.push({ level: "WARN", rule: "O01", message: `online check failed: ${e.message}` });
      }
    }
  }
  for (const r of results) console.log(`${r.level} ${r.rule}: ${r.message}`);
  const errors = results.filter((r) => r.level === "ERROR").length;
  console.log(`${errors} errors, ${results.length - errors} warnings`);
  return errors ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = await main(process.argv.slice(2), process.env);
}
