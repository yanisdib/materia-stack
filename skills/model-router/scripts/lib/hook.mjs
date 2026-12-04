// Deterministic, harness-neutral model-router policy. It consumes canonical events built by a
// harness adapter (see ./harness) and returns canonical verdicts. Pure functions except the state
// and log helpers. Zero dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { adapters } from "./harness/index.mjs";

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");

// Every resolved entry (primary and fallbacks) of every route.
const entries = (resolved) =>
  Object.values(resolved.routes ?? {}).flatMap((r) => [r.primary, ...(r.fallbacks ?? [])].filter(Boolean));

// Catalog key for a runtime id, via the resolved entries.
const keyOf = (resolved, id) => entries(resolved).find((e) => e.runtime_id === id)?.model ?? null;

// Class of a lead model id: exact runtime id, longest catalog key in the id, bare alias, else unknown.
export function classOf(modelId, { resolved, catalog, routes }) {
  const unknown = routes.lead_policy.unknown_lead_class;
  if (!modelId) return unknown;
  const models = catalog.models ?? {};
  const exact = entries(resolved).find((e) => e.runtime_id === modelId);
  if (exact && models[exact.model]) return models[exact.model].class;
  const id = norm(modelId);
  const hit = Object.keys(models)
    .filter((k) => id.includes(norm(k)))
    .sort((a, b) => norm(b).length - norm(a).length)[0];
  if (hit) return models[hit].class;
  if (["opus", "sonnet", "haiku"].includes(id)) {
    const k = Object.keys(models).find((m) => m.startsWith(id));
    if (k) return models[k].class;
  }
  return unknown;
}

const sha12 = (x) => crypto.createHash("sha256").update(String(x)).digest("hex").slice(0, 12);

// State key: harness id, then the session id. A session id with characters outside [A-Za-z0-9_-] (or
// a long one) is hashed, so sanitising can never make two sessions share a file; without a session id
// the key is a short hash of the cwd. The s-, h- and c- namespaces cannot collide with each other.
export function stateKey(ev) {
  const harness = String(ev?.harness ?? "any").replace(/[^A-Za-z0-9_-]/g, "");
  const id = ev?.session == null || ev.session === "" ? null : String(ev.session);
  const part = id === null ? `c-${sha12(ev?.cwd ?? "")}` : /^[A-Za-z0-9_-]{1,100}$/.test(id) ? `s-${id}` : `h-${sha12(id)}`;
  return `${harness}.${part}`;
}

// Per-session state file for a key from stateKey.
export function statePath(env, key) {
  const dir = env.MODEL_ROUTER_STATE_DIR ?? path.join(os.tmpdir(), "model-router");
  return path.join(dir, `${String(key ?? "").replace(/[^A-Za-z0-9_.-]/g, "") || "session"}.json`);
}

// model: session lead model. reads, inline: per prompt. subagents: running sub-agents, from lifecycle
// events. spawnedAt: ms of the last agent tool call.
const blank = () => ({ model: null, reads: 0, inline: false, subagents: 0, spawnedAt: 0 });

export function loadState(env, key) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(env, key), "utf8"));
    return { model: s.model ?? null, reads: Number(s.reads) || 0, inline: Boolean(s.inline), subagents: Math.max(0, Math.trunc(Number(s.subagents)) || 0), spawnedAt: Number(s.spawnedAt) || 0 };
  } catch {
    return blank();
  }
}

export function saveState(env, key, state) {
  const file = statePath(env, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
}

// The adapter for a context: ctx.adapter, else by ev.harness. Callers that build events by hand and
// leave harness unset get the first adapter (the original one); the entry always sets ev.harness.
const LEGACY_HARNESS = "claude-code";
const adapterOf = (ctx) => ctx.adapter ?? adapters[ctx.ev?.harness ?? LEGACY_HARNESS] ?? adapters[LEGACY_HARNESS];

// The first of [primary, ...fallbacks] that runs on the harness, or null. A route is native on a
// harness when it has one; its calls go to that entry.
export const nativeEntry = (resolved, name, harness) =>
  [resolved.routes?.[name]?.primary, ...(resolved.routes?.[name]?.fallbacks ?? [])].filter(Boolean).find((e) => e.harness === harness) ?? null;

// "<name> (<class>) -> <adapter call>" for a native route, the dispatch pointer for a route whose
// primary is dispatch, null for a route that lives on another harness.
export function routeLine(name, resolved, adapter = adapters[LEGACY_HARNESS]) {
  const r = resolved.routes[name];
  const e = nativeEntry(resolved, name, adapter.id);
  if (e) return `${name} (${r.class}) → ${adapter.agentCall(name, e)}`;
  if (r.primary?.harness === "dispatch") return `${name} (${r.class}) → dispatch, see references/harnesses.md section 5`;
  return null;
}

const allRouteLines = (resolved, adapter) => Object.keys(resolved.routes).map((n) => routeLine(n, resolved, adapter)).filter(Boolean);

// What ask_fallback does when the harness cannot ask: allow (default) or deny.
const askFallback = (lp) => (lp.ask_fallback === "deny" ? "deny" : "allow");

const verdict = (decision, reason) => ({ decision, reason });
const deny = (reason) => verdict("deny", reason);

// Clamp an effort down to a cap using the catalog order.
const clamp = (effort, cap, order) => (order.indexOf(effort) > order.indexOf(cap) ? cap : effort);

// Agent tool: pin model and effort for route agents, deny generic agents.
function decideAgent(ctx) {
  const { ev, resolved, routes, catalog, state } = ctx;
  const adapter = adapterOf(ctx);
  const harness = ev.harness ?? adapter.id;
  const lp = routes.lead_policy;
  const generic = new Set([...(lp.generic_agents ?? []), ...(adapter.genericAgents ?? [])]);
  const args = ev.args ?? {};
  const raw = typeof args.agent_type === "string" ? args.agent_type.trim() : "";
  const type = (raw.includes(":") ? raw.slice(raw.lastIndexOf(":") + 1) : raw) || "general-purpose";
  if (generic.has(type)) {
    // Nothing to route to on this harness: denying would only block.
    if (state.inline || !Object.keys(resolved.routes).some((n) => nativeEntry(resolved, n, harness))) return null;
    return deny(`${type} runs on the session model. Routed work goes to a route agent: ${allRouteLines(resolved, adapter).join("; ")}`);
  }
  const route = resolved.routes[type];
  const def = routes.routes[type];
  if (!route || !def) return null;
  const logged = (v) => ({ ...v, route: type });
  const p = nativeEntry(resolved, type, harness);
  if (!p) {
    // A dispatch route is denied as an agent call; a route that lives on another harness is not ours.
    return route.primary?.harness === "dispatch" ? logged(deny(`Route ${type} runs by dispatch on ${route.primary.model}; follow references/harnesses.md section 5.`)) : null;
  }
  // The agent file pins model and effort and the call cannot set them: allow, rewrite nothing.
  if (adapter.caps?.setsAgentModel === false) return logged({ decision: "allow", reason: `model-router: ${type} (agent file pins model and effort)` });

  const esc = routes.escalation;
  const isEsc = type === esc.route;
  const ladder = isEsc ? esc.ladder.filter((s) => s.class) : [];
  const models = new Set([p.runtime_id]);
  const efforts = new Set(def.allowed_efforts);
  for (const s of ladder) {
    efforts.add(s.effort);
    const hit = Object.entries(resolved.routes).map(([n, r]) => [r, nativeEntry(resolved, n, harness)]).find(([r, e]) => e && r.class === s.class);
    if (hit) models.add(hit[1].runtime_id);
  }
  const model = models.has(args.model) ? args.model : p.runtime_id;
  const order = catalog.effort_order;
  let effort = efforts.has(args.effort) ? args.effort : p.effort;
  // Escalation route: an out-of-set request clamps down to the highest allowed effort below it.
  if (isEsc && !efforts.has(args.effort) && order.includes(args.effort)) {
    const below = [...efforts].filter((e) => order.indexOf(e) <= order.indexOf(args.effort)).sort((a, b) => order.indexOf(b) - order.indexOf(a));
    effort = below[0] ?? effort;
  }
  if (effort === "max" && type !== "red-team") effort = clamp(effort, "xhigh", order);
  const cap = catalog.models?.[keyOf(resolved, model)]?.caps?.write_effort_cap;
  if (def.needs?.write && cap) effort = clamp(effort, cap, order);
  return logged({ decision: "allow", reason: `model-router: ${type} on ${model} at ${effort}`, args: { ...args, model, effort } });
}

const outside = (env, ev, file) => {
  const base = path.resolve(ev.projectDir ?? ev.cwd ?? process.cwd());
  const rel = path.relative(base, path.resolve(ev.cwd ?? base, file));
  return rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
};

// Lead-context tools: deny work that belongs to a route of a different class.
function decideLead(ctx, lead) {
  const { ev, env, resolved, routes, state } = ctx;
  const adapter = adapterOf(ctx);
  const lp = routes.lead_policy;
  const tool = ev.tool;
  const name = ev.rawTool ?? tool;
  const head = `Lead is ${lead} (${ev.leadModel ?? "unknown"})`;
  // #inline is read from the prompt event; without one it can never be set.
  const tail = adapter.caps?.promptEvent === false ? "Or set MODEL_ROUTER=off." : `Or ask the user to add ${lp.inline_marker}.`;
  const call = (r) => adapter.agentCall(r, nativeEntry(resolved, r, adapter.id));
  if (Object.hasOwn(lp.tool_routes, tool)) {
    const r = lp.tool_routes[tool];
    if (!resolved.routes[r] || resolved.routes[r].class === lead || !nativeEntry(resolved, r, adapter.id)) return null;
    if (tool === "edit") {
      const f = ev.args?.file_path;
      if (typeof f === "string" && f && outside(env, ev, f)) return null;
    }
    const how = lp.tool_decisions?.[tool] === "ask" ? "ask" : "deny";
    return verdict(how, `${head}; ${name} belongs to route ${r} (${resolved.routes[r].class}). Delegate: ${call(r)} with a brief from skills/model-router/SKILL.md. ${tail}`);
  }
  if (tool === lp.read_tool) {
    // Without a per-prompt event the budget could never reset.
    if (adapter.caps?.promptEvent === false) return null;
    const r = lp.read_budget_route;
    if (!nativeEntry(resolved, r, adapter.id)) return null;
    state.reads += 1;
    if (state.reads > lp.read_budget && resolved.routes[r] && resolved.routes[r].class !== lead) {
      return deny(`${head}; read budget ${lp.read_budget} spent this prompt, ${name} belongs to route ${r} (${resolved.routes[r].class}). Delegate: ${call(r)} with a brief from skills/model-router/SKILL.md. ${tail}`);
    }
  }
  return null;
}

// Metadata-only decision log (canonical tool, route, decision, model; never prompts or tool args).
// Best effort.
export function logDecision(env, ev, out) {
  try {
    if (ev?.event !== "pre_tool" || !out?.decision) return;
    const file = path.join(path.dirname(statePath(env, "x")), "decisions.jsonl");
    // Only a known route name is logged; any other agent name (free text) is "other".
    const route = ev.tool === "agent" ? (out.route ?? "other") : "";
    const line = { t: Date.now(), session: ev.session ?? null, tool: ev.tool, route, decision: out.decision, lead: ev.leadModel ?? null, sub: Boolean(ev.inSubagent) };
    if (out.intent) line.intent = out.intent;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(line) + "\n");
  } catch {}
}

// A differing event model counts as a sub-agent only this long after the last agent tool call.
const SPAWN_WINDOW_MS = 30 * 60 * 1000;

const routeNameOf = (raw, resolved) => {
  if (typeof raw !== "string" || !raw) return null;
  const name = raw.includes(":") ? raw.slice(raw.lastIndexOf(":") + 1) : raw;
  return Object.hasOwn(resolved.routes ?? {}, name) ? name : null;
};

// Is this pre-tool call made inside a sub-agent? true, false, or null when it cannot be told. The lead
// policy only runs on false, so unknown fails open; agent-call rules do not depend on this.
// ev.inSubagent true or false wins. A running agent whose name is a route name is a sub-agent under any
// signal. Otherwise by adapter caps.subagentSignal:
//   flag: the adapter reports the running agent's name; a name that is not a route is the lead.
//   lifecycle: sub-agent start and stop events keep state.subagents; above 0 is a sub-agent. A lead
//     tool call made while a sub-agent runs in parallel is therefore not policed.
//   model: an event model that differs from state.model is a sub-agent, if an agent tool call was seen
//     within SPAWN_WINDOW_MS; otherwise the lead switched models and state.model follows it.
//   none (default): unknown.
function subagentState(ctx) {
  const { ev, resolved, state } = ctx;
  if (ev.inSubagent === true || ev.inSubagent === false) return ev.inSubagent;
  if (routeNameOf(ev.agentName ?? ev.args?.agent_name, resolved)) return true;
  switch (adapterOf(ctx).caps?.subagentSignal ?? "none") {
    case "flag":
      return ev.agentName ? false : null;
    case "lifecycle":
      return state.subagents > 0;
    case "model": {
      if (!ev.model || !state.model) return null;
      if (ev.model === state.model) return false;
      if (state.spawnedAt && (ctx.now ?? Date.now()) - state.spawnedAt < SPAWN_WINDOW_MS) return true;
      state.model = ev.model;
      return false;
    }
    default:
      return null;
  }
}

// The prompt-context sentence about lead rules, limited to the rules that can fire on this harness.
function policyLine(ctx) {
  const { routes } = ctx;
  const adapter = adapterOf(ctx);
  const lp = routes.lead_policy;
  const reach = adapter.caps?.preToolTools;
  const hooked = (t) => !reach || reach.has(t);
  const askDead = adapter.caps?.ask === false && askFallback(lp) !== "deny";
  const native = (r) => Boolean(nativeEntry(ctx.resolved, r, adapter.id));
  const fires = (t) => Object.hasOwn(lp.tool_routes, t) && native(lp.tool_routes[t]) && hooked(t) && !(askDead && lp.tool_decisions?.[t] === "ask");
  const names = [];
  if (fires("edit")) names.push("Edit/Write");
  const web = ["web_search", "web_fetch"].filter(fires);
  if (web.length === 2) names.push("Web");
  else names.push(...web.map((t) => t.replace("_", " ")));
  const reads = hooked(lp.read_tool) && adapter.caps?.promptEvent !== false && native(lp.read_budget_route);
  const inline = `Add ${lp.inline_marker} to a prompt to work inline.`;
  if (!names.length && !reads) return `Generic agents are denied: routed work goes to a route agent. ${inline}`;
  const what = names.length ? `Lead ${names.join("/")} tools${reads ? ` and reads past ${lp.read_budget}` : ""}` : `Lead reads past ${lp.read_budget}`;
  return `${what} are denied when their route's class differs from yours. ${inline}`;
}

// Capability degrade, applied to the verdict of every pre-tool decision.
//   ask unsupported: the verdict becomes lead_policy.ask_fallback; allow means no output at all (silent),
//   so the harness's own permission flow stays in charge. The original intent is kept for the log.
//   rewriteArgs unsupported: no argument rewrite.
function degrade(v, ctx) {
  if (!v) return v;
  const adapter = adapterOf(ctx);
  let out = v;
  if (out.decision === "ask" && adapter.caps?.ask === false) {
    out = askFallback(ctx.routes.lead_policy) === "deny" ? { ...out, decision: "deny", intent: "ask" } : { decision: "allow", reason: out.reason, intent: "ask", silent: true };
  }
  if (out.args && adapter.caps?.rewriteArgs === false) {
    const { args, ...rest } = out;
    out = rest;
  }
  return out;
}

// ctx = {ev, env, resolved, routes, catalog, state, adapter?}. ev is a canonical event:
//   {event, harness, session, cwd, projectDir, prompt, model, leadModel, inSubagent, agentName, tool,
//    rawTool, args}
// event is session_start, model_switch, prompt, subagent_start, subagent_stop or pre_tool. harness is
// the adapter id (set by the entry). Returns a canonical verdict {decision, reason, args?, context?,
// intent?, silent?, route?} or null. silent means log it but render nothing. Mutates ctx.state; the
// caller persists it.
export function decide(ctx) {
  const { ev, env, resolved, routes, state } = ctx;
  if (env.MODEL_ROUTER === "off") return null;
  const lp = routes.lead_policy;
  const count = Math.max(0, Math.trunc(Number(state.subagents)) || 0);
  switch (ev.event) {
    case "session_start":
    case "model_switch":
      if (ev.model) state.model = ev.model;
      if (ev.event === "session_start") state.subagents = 0;
      return null;
    case "subagent_start":
      state.subagents = count + 1;
      return null;
    case "subagent_stop":
      state.subagents = Math.max(0, count - 1);
      return null;
    case "prompt": {
      // A user prompt reaches the lead only: refresh the session model, and drop a sub-agent count
      // that a missed stop event could have left behind.
      if (ev.model) state.model = ev.model;
      state.subagents = 0;
      state.reads = 0;
      state.inline = String(ev.prompt ?? "").includes(lp.inline_marker);
      const lead = classOf(ev.leadModel, ctx);
      const lines = [
        `model-router: lead ${ev.leadModel ?? "unknown"} (${lead})`,
        ...(state.inline ? ["inline mode on for this turn"] : []),
        ...allRouteLines(resolved, adapterOf(ctx)),
        policyLine(ctx),
      ];
      return { decision: "allow", reason: "model-router: route table", context: lines.join("\n") };
    }
    case "pre_tool": {
      if (ev.tool === "agent") {
        if (adapterOf(ctx).caps?.subagentSignal === "model") state.spawnedAt = ctx.now ?? Date.now();
        return degrade(decideAgent(ctx), ctx);
      }
      // No prompt event to refresh the model: take it from the first call of a session made by the lead.
      if (adapterOf(ctx).caps?.promptEvent === false && !state.model && ev.model && count === 0 && !routeNameOf(ev.agentName, resolved)) state.model = ev.model;
      const sub = subagentState(ctx);
      if (ev.inSubagent == null) ev.inSubagent = sub;
      if (sub !== false || state.inline) return null;
      return degrade(decideLead(ctx, classOf(ev.leadModel, ctx)), ctx);
    }
    default:
      return null;
  }
}
