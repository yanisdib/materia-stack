// Deterministic model-router policy for Claude Code hooks. Pure functions except the state and
// transcript helpers. Zero dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const TAIL_BYTES = 256 * 1024;
const EDIT_TOOLS = ["Edit", "Write", "NotebookEdit"];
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

// Model of the last main-thread assistant entry in the transcript tail, ignoring <synthetic>.
export function modelFromTranscript(file) {
  if (!file || !fs.existsSync(file)) return null;
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString("utf8").split("\n");
    // The first line may be cut when the read did not start at byte 0.
    if (size > len) lines.shift();
    let last = null;
    for (const line of lines) {
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        continue;
      }
      const m = e?.message?.model;
      if (e?.type === "assistant" && e.isSidechain !== true && typeof m === "string" && m !== "<synthetic>") last = m;
    }
    return last;
  } finally {
    fs.closeSync(fd);
  }
}

// Per-session state file.
export function statePath(env, sessionId) {
  const dir = env.MODEL_ROUTER_STATE_DIR ?? path.join(os.tmpdir(), "model-router");
  return path.join(dir, `${String(sessionId ?? "").replace(/[^A-Za-z0-9_-]/g, "") || "session"}.json`);
}

export function loadState(env, sessionId) {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(env, sessionId), "utf8"));
    return { model: s.model ?? null, reads: Number(s.reads) || 0, inline: Boolean(s.inline) };
  } catch {
    return { model: null, reads: 0, inline: false };
  }
}

export function saveState(env, sessionId, state) {
  const file = statePath(env, sessionId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(state));
}

// "<name> (<class>) -> Agent(...)" or the dispatch pointer.
export function routeLine(name, resolved) {
  const r = resolved.routes[name];
  const p = r.primary;
  if (p?.harness !== "claude-code") return `${name} (${r.class}) → dispatch, see references/harnesses.md section 5`;
  return `${name} (${r.class}) → Agent(subagent_type: "${name}", model: "${p.runtime_id}", effort: "${p.effort}")`;
}

const allRouteLines = (resolved) => Object.keys(resolved.routes).map((n) => routeLine(n, resolved));

const verdict = (decision, reason) => ({
  hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: reason },
});
const deny = (reason) => verdict("deny", reason);

// Clamp an effort down to a cap using the catalog order.
const clamp = (effort, cap, order) => (order.indexOf(effort) > order.indexOf(cap) ? cap : effort);

// Agent tool: pin model and effort for route agents, deny generic agents.
function decideAgent(ctx) {
  const { input, resolved, routes, catalog, state } = ctx;
  const lp = routes.lead_policy;
  const ti = input.tool_input ?? {};
  const raw = typeof ti.subagent_type === "string" ? ti.subagent_type.trim() : "";
  const type = (raw.includes(":") ? raw.slice(raw.lastIndexOf(":") + 1) : raw) || "general-purpose";
  if (lp.generic_agents.includes(type)) {
    if (state.inline) return null;
    return deny(`${type} runs on the session model. Routed work goes to a route agent: ${allRouteLines(resolved).join("; ")}`);
  }
  const route = resolved.routes[type];
  const def = routes.routes[type];
  if (!route || !def) return null;
  const p = route.primary;
  if (p.harness !== "claude-code") return deny(`Route ${type} runs by dispatch on ${p.model}; follow references/harnesses.md section 5.`);

  const esc = routes.escalation;
  const isEsc = type === esc.route;
  const ladder = isEsc ? esc.ladder.filter((s) => s.class) : [];
  const models = new Set([p.runtime_id]);
  const efforts = new Set(def.allowed_efforts);
  for (const s of ladder) {
    efforts.add(s.effort);
    const hit = Object.values(resolved.routes).find((r) => r.primary?.harness === "claude-code" && r.class === s.class);
    if (hit) models.add(hit.primary.runtime_id);
  }
  const model = models.has(ti.model) ? ti.model : p.runtime_id;
  const order = catalog.effort_order;
  let effort = efforts.has(ti.effort) ? ti.effort : p.effort;
  // Escalation route: an out-of-set request clamps down to the highest allowed effort below it.
  if (isEsc && !efforts.has(ti.effort) && order.includes(ti.effort)) {
    const below = [...efforts].filter((e) => order.indexOf(e) <= order.indexOf(ti.effort)).sort((a, b) => order.indexOf(b) - order.indexOf(a));
    effort = below[0] ?? effort;
  }
  if (effort === "max" && type !== "red-team") effort = clamp(effort, "xhigh", order);
  const cap = catalog.models?.[keyOf(resolved, model)]?.caps?.write_effort_cap;
  if (def.needs?.write && cap) effort = clamp(effort, cap, order);
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      permissionDecisionReason: `model-router: ${type} on ${model} at ${effort}`,
      updatedInput: { ...ti, model, effort },
    },
  };
}

const outside = (env, input, file) => {
  const base = path.resolve(env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd());
  const rel = path.relative(base, path.resolve(input.cwd ?? base, file));
  return rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
};

// Lead-context tools: deny work that belongs to a route of a different class.
function decideLead(ctx, lead) {
  const { input, env, resolved, routes, state, leadModel } = ctx;
  const lp = routes.lead_policy;
  const tool = input.tool_name;
  const head = `Lead is ${lead} (${leadModel ?? "unknown"})`;
  const tail = `Or ask the user to add ${lp.inline_marker}.`;
  const call = (r) => routeLine(r, resolved).split(" → ")[1];
  if (Object.hasOwn(lp.tool_routes, tool)) {
    const r = lp.tool_routes[tool];
    if (!resolved.routes[r] || resolved.routes[r].class === lead) return null;
    if (EDIT_TOOLS.includes(tool)) {
      const f = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
      if (typeof f === "string" && f && outside(env, input, f)) return null;
    }
    const how = lp.tool_decisions?.[tool] === "ask" ? "ask" : "deny";
    return verdict(how, `${head}; ${tool} belongs to route ${r} (${resolved.routes[r].class}). Delegate: ${call(r)} with a brief from skills/model-router/SKILL.md. ${tail}`);
  }
  if (lp.read_tools.includes(tool)) {
    state.reads += 1;
    const r = lp.read_budget_route;
    if (state.reads > lp.read_budget && resolved.routes[r] && resolved.routes[r].class !== lead) {
      return deny(`${head}; read budget ${lp.read_budget} spent this prompt, ${tool} belongs to route ${r} (${resolved.routes[r].class}). Delegate: ${call(r)} with a brief from skills/model-router/SKILL.md. ${tail}`);
    }
  }
  return null;
}

// Metadata-only decision log (route, tool, decision, model; never prompts or tool input). Best effort.
export function logDecision(env, input, out, leadModel) {
  try {
    const h = out?.hookSpecificOutput;
    if (input.hook_event_name !== "PreToolUse" || !h?.permissionDecision) return;
    const file = path.join(path.dirname(statePath(env, input.session_id)), "decisions.jsonl");
    const route = input.tool_name === "Agent" ? (input.tool_input?.subagent_type ?? "") : "";
    const line = { t: Date.now(), session: input.session_id ?? null, tool: input.tool_name, route, decision: h.permissionDecision, lead: leadModel ?? null, sub: Boolean(input.agent_id) };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(line) + "\n");
  } catch {}
}

// ctx = {input, env, resolved, routes, catalog, state, leadModel}. Returns the hook output or null.
// Mutates ctx.state; the caller persists it.
export function decide(ctx) {
  const { input, env, resolved, routes, state } = ctx;
  if (env.MODEL_ROUTER === "off") return null;
  const lp = routes.lead_policy;
  switch (input.hook_event_name) {
    case "SessionStart":
      if (input.model) state.model = input.model;
      return null;
    case "PostModelSwitch":
      if (input.to_model) state.model = input.to_model;
      return null;
    case "UserPromptSubmit": {
      state.reads = 0;
      state.inline = String(input.prompt ?? "").includes(lp.inline_marker);
      const lead = classOf(ctx.leadModel, ctx);
      const lines = [
        `model-router: lead ${ctx.leadModel ?? "unknown"} (${lead})`,
        ...(state.inline ? ["inline mode on for this turn"] : []),
        ...allRouteLines(resolved),
        `Lead Edit/Write/Web tools and reads past ${lp.read_budget} are denied when their route's class differs from yours. Add ${lp.inline_marker} to a prompt to work inline.`,
      ];
      return { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: lines.join("\n") } };
    }
    case "PreToolUse":
      if (input.tool_name === "Agent") return decideAgent(ctx);
      if (input.agent_id || state.inline) return null;
      return decideLead(ctx, classOf(ctx.leadModel, ctx));
    default:
      return null;
  }
}
