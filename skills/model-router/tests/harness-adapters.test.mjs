// Adapters for Codex, Copilot, Antigravity and OpenCode, capability degrade, sub-agent heuristic,
// lead-model fallback chain and hook wiring generation. The payloads are built from docs read through
// summaries, not recorded: these tests pin the adapters' own contract, not the harnesses'.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, routeLine, logDecision, stateKey, statePath } from "../scripts/lib/hook.mjs";
import { loadContext, handle } from "../scripts/lib/run.mjs";
import { generate, planWiring, fileStatus, isOurs } from "../scripts/lib/generate.mjs";
import { checkWiring, checkSchema } from "../scripts/lib/rules.mjs";
import { adapters, detect } from "../scripts/lib/harness/index.mjs";
import * as claude from "../scripts/lib/harness/claude-code.mjs";
import * as codex from "../scripts/lib/harness/codex.mjs";
import * as copilot from "../scripts/lib/harness/copilot.mjs";
import * as antigravity from "../scripts/lib/harness/antigravity.mjs";
import * as opencode from "../scripts/lib/harness/opencode.mjs";
import { plugin } from "../scripts/opencode-plugin.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const profilePath = (n) => path.join(SK, "profiles", "examples", `${n}.json`);
const ctxFor = (n) => loadContext({ MODEL_ROUTER_PROFILE: n ? profilePath(n) : "" });
const tmp = (p = "mr-ha-") => fs.mkdtempSync(path.join(os.tmpdir(), p));
const fresh = () => ({ model: null, reads: 0, inline: false });
const CODEX = ctxFor("chatgpt-codex");
const COPILOT = ctxFor("copilot-pro");
const OPENCODE = ctxFor("opencode-mixed");
const ANTI = ctxFor("antigravity-openrouter");
const DEFAULT = ctxFor();
const P = "/work/project";

// raw input -> canonical event -> verdict -> harness output.
const go = (adapter, input, { data = DEFAULT, state = fresh(), env = {}, lead, routes = data.routes, event = null } = {}) => {
  const ev = { ...adapter.parse(input, env, null, { event }), harness: adapter.id };
  if (lead !== undefined) ev.leadModel = lead;
  const verdict = decide({ ev, env, resolved: data.resolved, routes, catalog: data.catalog, state, adapter });
  return { ev, verdict, out: verdict && !verdict.silent ? adapter.render(verdict, ev, input) : null, state };
};
const denyAsk = (data) => ({ ...data.routes, lead_policy: { ...data.routes.lead_policy, ask_fallback: "deny" } });

test("registry: every adapter has the interface and the documented caps", () => {
  for (const id of ["claude-code", "codex", "copilot", "antigravity", "opencode"]) {
    const a = adapters[id];
    assert.equal(a.id, id);
    for (const k of ["caps", "toolMap", "parse", "render", "agentCall"]) assert.ok(a[k], `${id}.${k}`);
  }
  const base = (a) => ({ ask: a.caps.ask, rewriteArgs: a.caps.rewriteArgs, setsAgentModel: a.caps.setsAgentModel, modelInPayload: a.caps.modelInPayload });
  assert.deepEqual(base(codex), { ask: false, rewriteArgs: true, setsAgentModel: false, modelInPayload: true });
  assert.deepEqual(base(copilot), { ask: true, rewriteArgs: true, setsAgentModel: false, modelInPayload: false });
  assert.deepEqual(base(antigravity), { ask: true, rewriteArgs: true, setsAgentModel: false, modelInPayload: true });
  assert.deepEqual(base(opencode), { ask: true, rewriteArgs: false, setsAgentModel: false, modelInPayload: true });
  assert.deepEqual([...codex.caps.preToolTools].sort(), ["agent", "edit", "shell"]);
  assert.deepEqual(codex.genericAgents, ["default", "worker", "explorer"]);
  assert.deepEqual(opencode.genericAgents, ["general", "explore"]);
  assert.deepEqual([copilot.genericAgents, antigravity.genericAgents], [[], []]);
});

test("agentCall: Claude keeps its exact syntax, the others stay short", () => {
  const p = { runtime_id: "haiku", effort: "low" };
  assert.equal(claude.agentCall("scout", p), 'Agent(subagent_type: "scout", model: "haiku", effort: "low")');
  assert.equal(codex.agentCall("scout", p), 'spawn_agent(agent: "scout")');
  assert.equal(copilot.agentCall("scout", p), 'task(agent: "scout")');
  assert.match(antigravity.agentCall("scout", p), /^invoke_subagent\(/);
  assert.match(opencode.agentCall("scout", p), /^subagent\(/);
});

test("routeLine: adapter call when native, dispatch pointer for dispatch routes, null for another harness's", () => {
  assert.equal(routeLine("scout", CODEX.resolved, codex), 'scout (fast) → spawn_agent(agent: "scout")');
  assert.match(routeLine("red-team", CODEX.resolved, codex), /→ dispatch, see references\/harnesses\.md section 5$/);
  assert.equal(routeLine("scout", DEFAULT.resolved, codex), null);
  assert.match(routeLine("scout", DEFAULT.resolved), /→ Agent\(subagent_type: "scout", model: "haiku", effort: "low"\)$/);
});

// ---- detection ----

test("detect: ordered, most specific first", () => {
  assert.equal(detect({ hookEventName: "PreToolUse", conversationId: "c", toolCall: { name: "run_command", args: {} } }), "antigravity");
  assert.equal(detect({ conversationId: "c" }), "antigravity");
  assert.equal(detect({ hookEventName: "SessionStart", modelName: "m" }), null);
  assert.equal(detect({ sessionId: "s", toolName: "bash", toolArgs: "{}" }), "copilot");
  assert.equal(detect({ toolArgs: {} }), "copilot");
  assert.equal(detect({ sessionId: "s", cwd: "/p", prompt: "x" }), "copilot");
  assert.equal(detect({ hook_event_name: "UserPromptSubmit", session_id: "s", turn_id: "t", prompt: "x" }), "codex");
  assert.equal(detect({ hook_event_name: "PreToolUse", session_id: "s", model: "gpt-6", tool_name: "apply_patch", tool_input: {} }), "codex");
  // Claude only sends model on SessionStart, so these stay Claude.
  assert.equal(detect({ hook_event_name: "SessionStart", session_id: "s", model: "sonnet" }), "claude-code");
  assert.equal(detect({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: {} }), "claude-code");
  assert.equal(detect({ hookEventName: "preToolUse", toolInput: {} }), null);
  assert.equal(detect({ conversationId: 5, toolCall: null }), null);
});

// ---- Codex ----

test("codex parse: PreToolUse, patch file, snake_case and alternative spellings", () => {
  const ev = codex.parse({ hook_event_name: "PreToolUse", session_id: "s", cwd: "/c", model: "gpt-6.2-sol", turn_id: "t", tool_name: "spawn_agent", tool_use_id: "u", tool_input: { agent_type: "scout", message: "m" } });
  assert.deepEqual(ev, {
    event: "pre_tool", session: "s", cwd: "/c", projectDir: null, prompt: null, model: "gpt-6.2-sol", leadModel: "gpt-6.2-sol",
    inSubagent: null, agentName: null, tool: "agent", rawTool: "spawn_agent", args: { message: "m", agent_type: "scout" },
  });
  const patch = codex.parse({ hook_event_name: "PreToolUse", tool_name: "apply_patch", tool_input: { input: "*** Begin Patch\n*** Update File: src/a.js\n@@\n*** End Patch" } });
  assert.deepEqual([patch.tool, patch.args.file_path], ["edit", "src/a.js"]);
  assert.equal(codex.parse({ hook_event_name: "PreToolUse", tool_name: "exec_command", tool_input: {} }).tool, "shell");
  assert.equal(codex.parse({ hook_event_name: "PreToolUse", tool_name: "WebSearch", tool_input: {} }).tool, null);
  assert.equal(codex.parse({ hookEventName: "SessionStart", sessionId: "s", model: "m" }).event, "session_start");
  assert.equal(codex.parse({ hook_event_name: "SubagentStart" }).event, "subagent_start");
  assert.equal(codex.parse({ hook_event_name: "Stop" }).event, null);
  assert.doesNotThrow(() => codex.parse({}));
});

test("codex render: allow, deny, ask is unsupported, prompt context", () => {
  const raw = { hook_event_name: "PreToolUse", tool_name: "spawn_agent", tool_input: { agent_type: "default", prompt: "p" } };
  const ev = codex.parse(raw);
  assert.deepEqual(codex.render({ decision: "deny", reason: "no" }, ev, raw), { hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "no" } });
  assert.deepEqual(codex.render({ decision: "allow", reason: "ok" }, ev, raw).hookSpecificOutput.permissionDecision, "allow");
  assert.equal(codex.render({ decision: "ask", reason: "q" }, ev, raw), null);
  const up = codex.render({ decision: "allow", reason: "r", args: { ...ev.args, agent_type: "scout" } }, ev, raw);
  assert.deepEqual(up.hookSpecificOutput.updatedInput, { agent_type: "scout", prompt: "p" });
  const pr = { hook_event_name: "UserPromptSubmit", prompt: "x" };
  assert.deepEqual(codex.render({ decision: "allow", reason: "r", context: "ctx" }, codex.parse(pr), pr), { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "ctx" } });
});

test("codex degrade: ask becomes ask_fallback, and the original intent is logged", () => {
  const edit = { hook_event_name: "PreToolUse", session_id: "s", model: "gpt-6.2-astra", tool_name: "apply_patch", tool_input: { input: `*** Update File: ${P}/a.js` }, cwd: P };
  // Default ask_fallback allow: a silent allow, no output, intent kept.
  const a = go(codex, edit, { data: CODEX });
  assert.deepEqual([a.verdict.decision, a.verdict.intent, a.verdict.silent, a.out], ["allow", "ask", true, null]);
  assert.match(a.verdict.reason, /^Lead is flagship \(gpt-6\.2-astra\); apply_patch belongs to route implementer \(mid\)/);
  // ask_fallback deny: a deny that still names the delegate call.
  const d = go(codex, edit, { data: CODEX, routes: denyAsk(CODEX) });
  assert.deepEqual([d.verdict.decision, d.verdict.intent], ["deny", "ask"]);
  assert.equal(d.out.hookSpecificOutput.permissionDecision, "deny");
  assert.match(d.verdict.reason, /Delegate: spawn_agent\(agent: "implementer"\)/);
  // A lead of the implementer's class is untouched.
  assert.equal(go(codex, { ...edit, model: "gpt-6.2-sol" }, { data: CODEX, routes: denyAsk(CODEX) }).verdict, null);
});

test("log keeps the original intent of a degraded verdict", () => {
  const dir = tmp();
  const env = { MODEL_ROUTER_STATE_DIR: dir, MODEL_ROUTER_PROFILE: profilePath("chatgpt-codex") };
  const input = { hook_event_name: "PreToolUse", session_id: "sd", model: "gpt-6.2-astra", tool_name: "apply_patch", tool_input: { input: `*** Update File: ${P}/a.js` }, cwd: P };
  assert.equal(handle({ adapter: codex, input, env, ...CODEX }), null);
  const rec = JSON.parse(fs.readFileSync(path.join(dir, "decisions.jsonl"), "utf8").trim());
  assert.deepEqual([rec.tool, rec.decision, rec.intent], ["edit", "allow", "ask"]);
});

test("codex: route agents are allowed without a rewrite, generic agents and dispatch routes are denied", () => {
  const call = (agent_type) => go(codex, { hook_event_name: "PreToolUse", model: "gpt-6.2-astra", tool_name: "spawn_agent", tool_input: { agent_type, model: "x", effort: "max" } }, { data: CODEX });
  const ok = call("scout");
  assert.equal(ok.verdict.decision, "allow");
  assert.equal(ok.verdict.args, undefined);
  assert.equal(ok.out.hookSpecificOutput.updatedInput, undefined);
  for (const g of ["default", "worker", "explorer", "general-purpose"]) assert.equal(call(g).verdict.decision, "deny", g);
  assert.match(call("default").verdict.reason, /scout \(fast\) → spawn_agent\(agent: "scout"\); /);
  assert.match(call("red-team").verdict.reason, /^Route red-team runs by dispatch on /);
  assert.equal(call("something-else").verdict, null);
});

test("codex: a Claude-primary route is not ours, and nothing is denied when no route is native", () => {
  const call = (agent_type) => go(codex, { hook_event_name: "PreToolUse", model: "m", tool_name: "spawn_agent", tool_input: { agent_type } }, { data: DEFAULT });
  assert.equal(call("scout").verdict, null);
  assert.equal(call("default").verdict, null);
});

test("codex prompt context only mentions rules that can fire", () => {
  const prompt = { hook_event_name: "UserPromptSubmit", model: "gpt-6.2-astra", prompt: "go" };
  const soft = go(codex, prompt, { data: CODEX }).verdict.context.split("\n");
  assert.equal(soft.at(-1), "Generic agents are denied: routed work goes to a route agent. Add #inline to a prompt to work inline.");
  assert.ok(soft.some((l) => l.startsWith("scout (fast) → spawn_agent")));
  const hard = go(codex, prompt, { data: CODEX, routes: denyAsk(CODEX) }).verdict.context.split("\n");
  assert.equal(hard.at(-1), "Lead Edit/Write tools are denied when their route's class differs from yours. Add #inline to a prompt to work inline.");
  assert.ok(!hard.at(-1).includes("Web") && !hard.at(-1).includes("reads"));
  assert.equal(go(codex, prompt, { data: CODEX }).out.hookSpecificOutput.additionalContext.split("\n")[0], "model-router: lead gpt-6.2-astra (flagship)");
});

test("claude prompt context keeps the original policy sentence", () => {
  const r = go(claude, { hook_event_name: "UserPromptSubmit", prompt: "go" }, { lead: "claude-opus-5-5" });
  assert.equal(r.verdict.context.split("\n").at(-1), "Lead Edit/Write/Web tools and reads past 10 are denied when their route's class differs from yours. Add #inline to a prompt to work inline.");
});

// ---- Copilot ----

test("copilot parse: camelCase and PascalCase shapes, toolArgs as a JSON string", () => {
  const camel = copilot.parse({ sessionId: "s", timestamp: 1, cwd: "/c", toolName: "task", toolArgs: JSON.stringify({ agent_type: "scout", prompt: "p" }) });
  assert.deepEqual(camel, {
    event: "pre_tool", session: "s", cwd: "/c", projectDir: null, prompt: null, model: null, leadModel: null,
    inSubagent: null, tool: "agent", rawTool: "task", args: { prompt: "p", agent_type: "scout" },
  });
  const pascal = copilot.parse({ hook_event_name: "PreToolUse", session_id: "s", tool_name: "str_replace_editor", tool_input: { path: "/a.js" } });
  assert.deepEqual([pascal.event, pascal.session, pascal.tool, pascal.args.file_path], ["pre_tool", "s", "edit", "/a.js"]);
  assert.equal(copilot.parse({ sessionId: "s", cwd: "/c", prompt: "hi" }).event, "prompt");
  assert.equal(copilot.parse({ sessionId: "s", source: "new" }).event, "session_start");
  assert.equal(copilot.parse({ hookEventName: "userPromptSubmitted", prompt: "x" }).event, "prompt");
  assert.equal(copilot.parse({ toolName: "view", toolArgs: "{}" }).tool, "read");
  assert.equal(copilot.parse({ toolName: "Bash", toolArgs: "{}" }).tool, "shell");
  assert.equal(copilot.parse({ toolName: "bash", toolArgs: "not json" }).event, "pre_tool");
  assert.doesNotThrow(() => copilot.parse({}));
});

test("copilot render: deny, ask, allow and modifiedArgs", () => {
  const raw = { sessionId: "s", cwd: P, toolName: "edit", toolArgs: JSON.stringify({ path: `${P}/a.js` }) };
  const ev = copilot.parse(raw);
  assert.deepEqual(copilot.render({ decision: "ask", reason: "q" }, ev, raw), { permissionDecision: "ask", permissionDecisionReason: "q" });
  assert.deepEqual(copilot.render({ decision: "deny", reason: "no" }, ev, raw), { permissionDecision: "deny", permissionDecisionReason: "no" });
  assert.deepEqual(copilot.render({ decision: "allow", reason: "ok" }, ev, raw), { permissionDecision: "allow", permissionDecisionReason: "ok" });
  const mod = copilot.render({ decision: "allow", reason: "ok", args: { ...ev.args, extra: 1 } }, ev, raw);
  assert.equal(mod.modifiedArgs, JSON.stringify({ path: `${P}/a.js`, extra: 1 }));
  const pascal = { hook_event_name: "PreToolUse", tool_name: "edit", tool_input: { path: "/a" } };
  const out = copilot.render({ decision: "deny", reason: "no" }, copilot.parse(pascal), pascal);
  assert.equal(out.permissionDecision, "deny");
  assert.equal(out.hookSpecificOutput.permissionDecision, "deny");
  // Prompt events produce no output.
  const pr = { sessionId: "s", cwd: P, prompt: "x" };
  assert.equal(copilot.render({ decision: "allow", reason: "r", context: "ctx" }, copilot.parse(pr), pr), null);
});

test("copilot: edit asks (it can ask), agent files pin the model, reads still count", () => {
  const edit = { sessionId: "s", cwd: P, toolName: "edit", toolArgs: { path: `${P}/a.js` } };
  const e = go(copilot, edit, { data: COPILOT, lead: "claude-opus-5-5" });
  assert.equal(e.out.permissionDecision, "ask");
  assert.match(e.verdict.reason, /Delegate: task\(agent: "implementer"\)/);
  const task = go(copilot, { sessionId: "s", toolName: "task", toolArgs: { agent_type: "scout", prompt: "p" } }, { data: COPILOT, lead: "claude-opus-5-5" });
  assert.equal(task.verdict.decision, "allow");
  assert.equal(task.verdict.args, undefined);
  assert.equal(go(copilot, { sessionId: "s", toolName: "task", toolArgs: { agent_type: "general-purpose" } }, { data: COPILOT }).out.permissionDecision, "deny");
  const state = fresh();
  for (let i = 0; i < 10; i++) assert.equal(go(copilot, { sessionId: "s", toolName: "view", toolArgs: {} }, { data: COPILOT, lead: "claude-opus-5-5", state }).out, null);
  assert.equal(go(copilot, { sessionId: "s", toolName: "view", toolArgs: {} }, { data: COPILOT, lead: "claude-opus-5-5", state }).out.permissionDecision, "deny");
  // The prompt event resets the budget even though it renders nothing.
  assert.equal(go(copilot, { sessionId: "s", cwd: P, prompt: "next" }, { data: COPILOT, state }).out, null);
  assert.equal(state.reads, 0);
});

// ---- Antigravity ----

test("antigravity parse and render", () => {
  const raw = { hookEventName: "PreToolUse", conversationId: "c1", workspacePaths: [P], transcriptPath: "/t", modelName: "gemini-4-argon", cwd: P, toolCall: { id: "i", name: "write_file", args: { path: `${P}/a.js`, content: "x" } } };
  const ev = antigravity.parse(raw);
  assert.deepEqual(ev, {
    event: "pre_tool", session: "c1", cwd: P, projectDir: P, prompt: null, model: "gemini-4-argon", leadModel: "gemini-4-argon",
    inSubagent: null, tool: "edit", rawTool: "write_file", args: { content: "x", file_path: `${P}/a.js` },
  });
  assert.equal(antigravity.parse({ hookEventName: "SessionStart", conversationId: "c", modelName: "m" }).event, "session_start");
  assert.equal(antigravity.parse({ hookEventName: "PreInvocation", conversationId: "c" }).event, null);
  assert.equal(antigravity.parse({ hookEventName: "PreToolUse", toolCall: { name: "invoke_subagent", args: "{\"agent\":\"scout\"}" } }).args.agent_type, "scout");
  assert.deepEqual(["read_file", "run_command", "search_web"].map((n) => antigravity.parse({ hookEventName: "PreToolUse", toolCall: { name: n } }).tool), ["read", "shell", "web_search"]);
  assert.deepEqual(antigravity.render({ decision: "ask", reason: "q" }, ev, raw), { decision: "ask", reason: "q" });
  assert.deepEqual(antigravity.render({ decision: "deny", reason: "no" }, ev, raw), { decision: "deny", reason: "no" });
  assert.deepEqual(antigravity.render({ decision: "allow", reason: "ok" }, ev, raw), { decision: "allow", reason: "ok" });
  assert.deepEqual(antigravity.render({ decision: "allow", reason: "ok", args: { ...ev.args, content: "y" } }, ev, raw).overwrite, { content: "y" });
  assert.equal(antigravity.render({ decision: "allow", reason: "r", context: "c" }, antigravity.parse({ hookEventName: "SessionStart" }), {}), null);
});

test("antigravity: edit asks for a flagship lead, the read budget is off, dispatch-only web routes are left alone", () => {
  const call = (name, args = {}) => ({ hookEventName: "PreToolUse", conversationId: "c", modelName: "gemini-4-argon", cwd: P, toolCall: { name, args } });
  assert.equal(go(antigravity, call("write_file", { path: `${P}/a.js` }), { data: ANTI }).out.decision, "ask");
  // web-researcher runs by dispatch here, so there is nothing native to delegate to: no verdict.
  assert.equal(go(antigravity, call("search_web", { query: "q" }), { data: ANTI }).verdict, null);
  const state = fresh();
  for (let i = 0; i < 15; i++) assert.equal(go(antigravity, call("read_file", { path: "/a" }), { data: ANTI, state }).out, null);
  assert.equal(state.reads, 0);
  const r = go(antigravity, call("invoke_subagent", { agent: "scout" }), { data: ANTI });
  assert.equal(r.verdict.decision, "allow");
  assert.equal(r.verdict.args, undefined);
});

// ---- OpenCode ----

test("opencode parse and render over a plain object", () => {
  const raw = { hook: "evaluate", sessionID: "o1", agent: "build", action: "subagent", resources: ["general"], model: { providerID: "openai", id: "gpt-6.2-astra", variant: "high" }, directory: P };
  const ev = opencode.parse(raw);
  assert.deepEqual(ev, {
    event: "pre_tool", session: "o1", cwd: P, projectDir: P, prompt: null, model: "openai/gpt-6.2-astra", leadModel: "openai/gpt-6.2-astra",
    inSubagent: null, agentName: "build", tool: "agent", rawTool: "subagent", args: { agent_type: "general" },
  });
  const edit = opencode.parse({ hook: "evaluate", action: "edit", resources: ["src/a.js"] });
  assert.deepEqual([edit.tool, edit.args.file_path], ["edit", "src/a.js"]);
  const fetch = opencode.parse({ hook: "evaluate", action: "webfetch", resources: ["https://x"] });
  assert.deepEqual([fetch.tool, fetch.args.url], ["web_fetch", "https://x"]);
  const before = opencode.parse({ hook: "execute.before", tool: "websearch", input: { query: "q" }, agent: { name: "scout" } });
  assert.deepEqual([before.tool, before.args.query, before.agentName], ["web_search", "q", "scout"]);
  assert.deepEqual(["read", "glob", "grep", "shell"].map((t) => opencode.parse({ hook: "evaluate", action: t }).tool), ["read", "read", "read", "shell"]);
  assert.deepEqual(opencode.render({ decision: "deny", reason: "no" }, ev, raw), { effect: "deny", message: "no" });
  assert.deepEqual(opencode.render({ decision: "ask", reason: "q" }, ev, raw), { effect: "ask", message: "q" });
  assert.equal(opencode.render({ decision: "allow", reason: "ok" }, ev, raw), null);
  const rawBefore = { hook: "execute.before", tool: "edit", input: {} };
  assert.deepEqual(opencode.render({ decision: "deny", reason: "no" }, opencode.parse(rawBefore), rawBefore), { error: "no" });
  assert.equal(opencode.render({ decision: "ask", reason: "q" }, opencode.parse(rawBefore), rawBefore), null);
  assert.doesNotThrow(() => opencode.parse({}));
});

test("opencode: generic agents are denied, route agents pass, sub-agents skip the lead policy", () => {
  const sub = (name) => ({ hook: "evaluate", sessionID: "o", agent: "build", action: "subagent", resources: [name], model: { providerID: "openai", id: "gpt-6.2-astra" } });
  assert.equal(go(opencode, sub("general"), { data: OPENCODE }).out.effect, "deny");
  assert.equal(go(opencode, sub("explore"), { data: OPENCODE }).out.effect, "deny");
  assert.equal(go(opencode, sub("scout"), { data: OPENCODE }).out, null);
  const edit = (agent) => ({ hook: "evaluate", sessionID: "o", agent, action: "edit", resources: [`${P}/a.js`], directory: P, model: { providerID: "openai", id: "gpt-6.2-astra" } });
  assert.equal(go(opencode, edit("build"), { data: OPENCODE }).out.effect, "ask");
  const s = go(opencode, edit("implementer"), { data: OPENCODE });
  assert.equal(s.out, null);
  assert.equal(s.ev.inSubagent, true);
});

test("opencode plugin: permission hook blocks, execute.before is the fallback, both fail open", async () => {
  const dir = tmp();
  const saved = { ...process.env };
  Object.assign(process.env, { MODEL_ROUTER_PROFILE: profilePath("opencode-mixed"), MODEL_ROUTER_STATE_DIR: dir, MODEL_ROUTER: "" });
  try {
    const hooks = {};
    const ctx = { directory: P, permission: { hook: (n, cb) => (hooks[`permission.${n}`] = cb) }, tool: { hook: (n, cb) => (hooks[`tool.${n}`] = cb) } };
    await plugin.setup(ctx);
    assert.deepEqual(Object.keys(hooks), ["permission.evaluate"]);
    const out = {};
    await hooks["permission.evaluate"]({ sessionID: "p1", agent: "build", action: "subagent", resources: ["general"] }, out);
    assert.equal(out.effect, "deny");
    assert.match(out.message, /^general runs on the session model\./);
    const ok = {};
    await hooks["permission.evaluate"]({ sessionID: "p1", agent: "build", action: "subagent", resources: ["scout"] }, ok);
    assert.deepEqual(ok, {});
    // One writable object instead of (input, output).
    const one = { sessionID: "p1", agent: "build", action: "subagent", resources: ["general"] };
    await hooks["permission.evaluate"](one);
    assert.equal(one.effect, "deny");

    const fb = {};
    await plugin.setup({ tool: { hook: (n, cb) => (fb[n] = cb) } });
    assert.deepEqual(Object.keys(fb), ["execute.before"]);
    await assert.rejects(() => fb["execute.before"]({ tool: "subagent", sessionID: "p2", agent: "build", input: { subagent_type: "general" } }), /runs on the session model/);
    await fb["execute.before"]({ tool: "subagent", sessionID: "p2", input: { subagent_type: "scout" } });

    // Fail open: a broken profile and a missing ctx never throw.
    process.env.MODEL_ROUTER_PROFILE = path.join(dir, "missing.json");
    const bad = {};
    await hooks["permission.evaluate"]({ action: "subagent", resources: ["general"] }, bad);
    assert.deepEqual(bad, {});
    await assert.doesNotReject(() => plugin.setup(undefined));
  } finally {
    for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
    Object.assign(process.env, saved);
  }
});

// ---- sub-agent detection ----

test("sub-agent signal, lifecycle: start and stop events gate the lead policy, the count clamps at 0", () => {
  const routes = denyAsk(CODEX);
  const edit = { hook_event_name: "PreToolUse", session_id: "s", model: "gpt-6.2-astra", tool_name: "apply_patch", tool_input: { input: `*** Update File: ${P}/a.js` }, cwd: P };
  const ev = (hook_event_name) => ({ hook_event_name, session_id: "s", model: "gpt-6.2-astra" });
  const state = fresh();
  const run = (input) => go(codex, input, { data: CODEX, routes, state });
  assert.equal(run(edit).out.hookSpecificOutput.permissionDecision, "deny"); // lead
  run(ev("SubagentStart"));
  run(ev("SubagentStart"));
  assert.equal(state.subagents, 2);
  const inside = run(edit);
  assert.equal(inside.out, null); // sub-agent running: lead rules skipped
  assert.equal(inside.ev.inSubagent, true);
  run(ev("SubagentStop"));
  assert.equal(run(edit).out, null);
  run(ev("SubagentStop"));
  assert.equal(run(edit).out.hookSpecificOutput.permissionDecision, "deny"); // back to the lead
  run(ev("SubagentStop"));
  assert.equal(state.subagents, 0);
  // Agent-call rules apply inside a sub-agent too.
  run(ev("SubagentStart"));
  assert.equal(run({ hook_event_name: "PreToolUse", tool_name: "spawn_agent", tool_input: { agent_type: "default" } }).out.hookSpecificOutput.permissionDecision, "deny");
  // A prompt or a new session clears a count left by a missed stop event.
  run({ hook_event_name: "UserPromptSubmit", prompt: "x", model: "gpt-6.2-astra" });
  assert.equal(state.subagents, 0);
});

test("sub-agent signal, lifecycle for Copilot: the --event hint names events the payload does not", () => {
  assert.equal(copilot.caps.subagentSignal, "lifecycle");
  assert.equal(copilot.parse({ sessionId: "s" }, {}, null, { event: "subagentStart" }).event, "subagent_start");
  assert.equal(copilot.parse({ sessionId: "s" }, {}, null, { event: "subagentStop" }).event, "subagent_stop");
  assert.equal(copilot.parse({ hookEventName: "subagentStart" }).event, "subagent_start");
  const state = fresh();
  const edit = { sessionId: "s", cwd: P, toolName: "edit", toolArgs: { path: `${P}/a.js` } };
  const lead = (input, event) => go(copilot, input, { data: COPILOT, state, lead: "claude-opus-5-5", event });
  assert.equal(lead(edit).out.permissionDecision, "ask"); // lead policy fires with no sub-agent
  lead({ sessionId: "s" }, "subagentStart");
  assert.equal(state.subagents, 1);
  assert.equal(lead(edit).out, null); // inside implementer or scout: skipped
  lead({ sessionId: "s" }, "subagentStop");
  assert.equal(lead(edit).out.permissionDecision, "ask");
  lead({ sessionId: "s" }, "subagentStop");
  assert.equal(state.subagents, 0);
});

test("sub-agent signal, none or undecidable: the lead policy is skipped, agent rules stay", () => {
  const bare = { ...copilot, caps: { ...copilot.caps, subagentSignal: undefined } };
  const edit = { sessionId: "s", cwd: P, toolName: "edit", toolArgs: { path: `${P}/a.js` } };
  const r = go(bare, edit, { data: COPILOT, lead: "claude-opus-5-5" });
  assert.equal(r.verdict, null);
  assert.equal(r.ev.inSubagent, null);
  const agent = go(bare, { sessionId: "s", toolName: "task", toolArgs: { agent_type: "general-purpose" } }, { data: COPILOT });
  assert.equal(agent.verdict.decision, "deny");
  // model signal without a model, flag signal without an agent name: cannot tell.
  assert.equal(go(antigravity, { hookEventName: "PreToolUse", conversationId: "c", cwd: P, toolCall: { name: "write_file", args: { path: `${P}/a.js` } } }, { data: ANTI }).verdict, null);
  assert.equal(go(opencode, { hook: "evaluate", action: "edit", resources: [`${P}/a.js`], directory: P }, { data: OPENCODE, lead: "openai/gpt-6.2-astra" }).verdict, null);
});

test("sub-agent signal, model and flag", () => {
  // Antigravity: a route agent name or a differing model right after an agent call is a sub-agent.
  const call = (model) => ({ hookEventName: "PreToolUse", conversationId: "c", modelName: model, cwd: P, toolCall: { name: "write_file", args: { path: `${P}/a.js` } } });
  const state = fresh();
  assert.equal(go(antigravity, call("gemini-4-argon"), { data: ANTI, state }).out.decision, "ask"); // first call records the model
  assert.equal(state.model, "gemini-4-argon");
  state.spawnedAt = Date.now();
  const sub = go(antigravity, call("gemini-4-hydrogen"), { data: ANTI, state });
  assert.equal(sub.out, null);
  assert.equal(sub.ev.inSubagent, true);
  assert.equal(state.model, "gemini-4-argon");
  // OpenCode: the agent name is the flag.
  const edit = (agent) => ({ hook: "evaluate", sessionID: "o", agent, action: "edit", resources: [`${P}/a.js`], directory: P, model: { providerID: "openai", id: "gpt-6.2-astra" } });
  assert.equal(go(opencode, edit("build"), { data: OPENCODE }).ev.inSubagent, false);
  assert.equal(go(opencode, edit("pkg:scout"), { data: OPENCODE }).verdict, null);
});

test("a lead model switch does not make the lead look like a sub-agent for good", () => {
  // Prompt-event harness: the prompt refreshes the recorded model.
  const state = { ...fresh(), model: "gpt-6.2-astra" };
  go(codex, { hook_event_name: "UserPromptSubmit", prompt: "x", model: "gpt-6-luna" }, { data: CODEX, state });
  assert.equal(state.model, "gpt-6-luna");
  // No prompt event: a differing model with no recent agent call is the lead switching.
  const call = (model) => ({ hookEventName: "PreToolUse", conversationId: "c", modelName: model, cwd: P, toolCall: { name: "write_file", args: { path: `${P}/a.js` } } });
  const st = fresh();
  go(antigravity, call("gemini-4-argon"), { data: ANTI, state: st });
  const sw = go(antigravity, call("gemini-4-hydrogen"), { data: ANTI, state: st });
  assert.equal(sw.ev.inSubagent, false);
  assert.equal(st.model, "gemini-4-hydrogen");
  // An old agent call is outside the window too.
  st.spawnedAt = Date.now() - 31 * 60 * 1000;
  assert.equal(go(antigravity, call("gemini-4-argon"), { data: ANTI, state: st }).ev.inSubagent, false);
  // The first call of a session is not recorded while a sub-agent runs or when a route agent is named.
  const st2 = { ...fresh(), subagents: 1 };
  go(opencode, { hook: "evaluate", action: "read", agent: "scout", model: { providerID: "p", id: "m" } }, { data: OPENCODE, state: st2 });
  assert.equal(st2.model, null);
  const st3 = fresh();
  go(opencode, { hook: "evaluate", action: "read", agent: "build", model: { providerID: "p", id: "m" } }, { data: OPENCODE, state: st3 });
  assert.equal(st3.model, "p/m");
});

test("session_start records the model the heuristic compares with", () => {
  const state = fresh();
  go(codex, { hook_event_name: "SessionStart", session_id: "s", model: "gpt-6.2-astra" }, { data: CODEX, state });
  assert.equal(state.model, "gpt-6.2-astra");
});

// ---- lead model fallback chain ----

test("lead model: payload, then state, then MODEL_ROUTER_LEAD_MODEL, then profile lead_model, then unknown", () => {
  const dir = tmp();
  const withLead = path.join(dir, "p.json");
  fs.writeFileSync(withLead, JSON.stringify({ ...JSON.parse(fs.readFileSync(profilePath("copilot-pro"), "utf8")), lead_model: "gpt-6-luna" }));
  const loaded = (extra = {}, file = withLead) => ({ env: { MODEL_ROUTER_STATE_DIR: dir, MODEL_ROUTER_PROFILE: file, ...extra }, ...loadContext({ MODEL_ROUTER_PROFILE: file }) });
  const codexProfile = profilePath("chatgpt-codex");
  const lead = (adapter, input, c) => {
    handle({ adapter, input, ...c });
    const lines = fs.readFileSync(path.join(dir, "decisions.jsonl"), "utf8").trim().split("\n");
    return JSON.parse(lines.at(-1)).lead;
  };
  const generic = (sessionId) => ({ sessionId, toolName: "task", toolArgs: { agent_type: "general-purpose" } });
  assert.equal(lead(copilot, generic("a"), loaded()), "gpt-6-luna"); // profile
  assert.equal(lead(copilot, generic("b"), loaded({ MODEL_ROUTER_LEAD_MODEL: "sonnet" })), "sonnet"); // env beats profile
  const c = loaded({}, codexProfile);
  handle({ adapter: codex, input: { hook_event_name: "SessionStart", session_id: "c", model: "gpt-6.2-sol" }, ...c });
  const codexTask = (model) => ({ hook_event_name: "PreToolUse", session_id: "c", tool_name: "spawn_agent", tool_input: { agent_type: "default" }, ...(model ? { model } : {}) });
  assert.equal(lead(codex, codexTask(), loaded({ MODEL_ROUTER_LEAD_MODEL: "sonnet" }, codexProfile)), "gpt-6.2-sol"); // state beats env
  assert.equal(lead(codex, codexTask("gpt-6.2-astra"), c), "gpt-6.2-astra"); // payload beats state
  // Nothing at all: unknown, which the policy treats as flagship.
  const plain = { env: { MODEL_ROUTER_STATE_DIR: dir, MODEL_ROUTER_PROFILE: profilePath("copilot-pro") }, ...COPILOT };
  assert.equal(lead(copilot, generic("d"), plain), null);
  assert.equal(go(copilot, { sessionId: "d", cwd: P, toolName: "edit", toolArgs: { path: `${P}/a` } }, { data: COPILOT, lead: null }).verdict.decision, "ask");
});

// ---- schema ----

test("schema: profile lead_model and lead_policy.ask_fallback", () => {
  const { catalog, routes, profile } = DEFAULT;
  const errs = (o) => checkSchema({ catalog, routes, profile, skDir: SK, ...o }).map((f) => f.message);
  assert.deepEqual(errs({}), []);
  assert.deepEqual(errs({ profile: { ...profile, lead_model: "opus" } }), []);
  assert.match(errs({ profile: { ...profile, lead_model: 3 } })[0], /lead_model must be a non-empty string/);
  assert.match(errs({ profile: { ...profile, lead_model: "" } })[0], /lead_model/);
  assert.match(errs({ routes: { ...routes, lead_policy: { ...routes.lead_policy, ask_fallback: "ask" } } })[0], /ask_fallback must be allow or deny/);
});

// ---- generator ----

// A project root holding a symlink skills/model-router -> this skill, so wiring paths read the same on
// every machine.
const project = () => {
  const root = tmp("mr-gen-");
  fs.mkdirSync(path.join(root, "skills"));
  const skDir = path.join(root, "skills", "model-router");
  fs.symlinkSync(SK, skDir);
  return { root, skDir };
};
const HOOK_PATH = "skills/model-router/scripts/hook.mjs";

test("generate writes the Copilot hook wiring next to the agent files", () => {
  const { root, skDir } = project();
  const { resolved, routes, profile } = COPILOT;
  const args = { routes, profile, resolved, root, skDir };
  assert.equal(generate({ ...args, check: true }).drift.some((d) => d.path === ".github/hooks/model-router.json"), true);
  const r = generate(args);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(generate({ ...args, check: true }).drift, []);
  const doc = JSON.parse(fs.readFileSync(path.join(root, ".github/hooks/model-router.json"), "utf8"));
  assert.equal(doc.version, 1);
  for (const event of ["sessionStart", "userPromptSubmitted", "preToolUse", "subagentStart", "subagentStop"]) {
    assert.equal(doc.hooks[event][0].bash, `node ${HOOK_PATH} --harness copilot --event ${event}`, event);
  }
  assert.ok(fs.existsSync(path.join(root, ".github/agents/scout.agent.md")));
  // Drift and doctor.
  fs.writeFileSync(path.join(root, ".github/hooks/model-router.json"), "{}");
  assert.deepEqual(generate({ ...args, check: true }).drift, [{ path: ".github/hooks/model-router.json", reason: "differs" }]);
  const w06 = () => checkWiring({ routes, resolved, root, skDir }).filter((f) => f.id === "W06");
  assert.match(w06()[0].message, /differs from the generated hook wiring/);
  fs.rmSync(path.join(root, ".github/hooks/model-router.json"));
  assert.match(w06()[0].message, /is missing/);
  generate(args);
  assert.deepEqual(w06(), []);
});

test("wiring paths are relative to the target root, not to a repo guess", () => {
  // A root that is not the skill's repo: the skill sits next to it.
  const base = tmp("mr-rel-");
  const root = path.join(base, "proj");
  fs.mkdirSync(root);
  fs.symlinkSync(SK, path.join(base, "kit"));
  const skDir = path.join(base, "kit");
  const files = (c) => planWiring({ routes: c.routes, resolved: c.resolved, root, skDir });
  assert.equal(JSON.parse(files(CODEX)[0].content).hooks.PreToolUse[0].hooks[0].command, "node ../kit/scripts/hook.mjs --harness codex");
  assert.match(files(OPENCODE)[0].content, /^import plugin from "\.\.\/\.\.\/\.\.\/\.\.\/kit\/scripts\/opencode-plugin\.mjs";$/m);
  // And the same skill inside the root.
  const inside = project();
  const oc = planWiring({ routes: OPENCODE.routes, resolved: OPENCODE.resolved, root: inside.root, skDir: inside.skDir })[0];
  assert.match(oc.content, /^import plugin from "\.\.\/\.\.\/\.\.\/skills\/model-router\/scripts\/opencode-plugin\.mjs";$/m);
  assert.equal(oc.needs, "skills/model-router/scripts/opencode-plugin.mjs");
  // Doctor: the script must exist relative to the root.
  generate({ routes: OPENCODE.routes, profile: OPENCODE.profile, resolved: OPENCODE.resolved, root: inside.root, skDir: inside.skDir });
  const w06 = () => checkWiring({ routes: OPENCODE.routes, resolved: OPENCODE.resolved, root: inside.root, skDir: inside.skDir }).filter((f) => f.id === "W06");
  assert.deepEqual(w06(), []);
  fs.unlinkSync(inside.skDir);
  assert.match(w06()[0].message, /skills\/model-router\/scripts\/opencode-plugin\.mjs, which does not exist relative to the project root/);
});

test("generate writes each harness's wiring; the default profile gets none", () => {
  const { root, skDir } = project();
  const paths = (c) => planWiring({ routes: c.routes, resolved: c.resolved, root, skDir }).map((f) => f.path);
  assert.deepEqual(paths(DEFAULT), []);
  assert.deepEqual(paths(CODEX), [".codex/hooks.json"]);
  assert.deepEqual(paths(ANTI), [".agents/hooks.json"]);
  assert.deepEqual(paths(OPENCODE), [".opencode/plugins/model-router/index.js"]);
  const codexDoc = JSON.parse(planWiring({ routes: CODEX.routes, resolved: CODEX.resolved, root, skDir })[0].content);
  assert.deepEqual(Object.keys(codexDoc.hooks), ["SessionStart", "UserPromptSubmit", "PreToolUse", "SubagentStart", "SubagentStop"]);
  const [oc] = planWiring({ routes: OPENCODE.routes, resolved: OPENCODE.resolved, root, skDir });
  assert.match(oc.content, /^import plugin from "\.\.\/\.\.\/\.\.\/skills\/model-router\/scripts\/opencode-plugin\.mjs";$/m);
  generate({ routes: OPENCODE.routes, profile: OPENCODE.profile, resolved: OPENCODE.resolved, root, skDir });
  assert.ok(fs.existsSync(path.resolve(root, ".opencode/plugins/model-router", "../../../skills/model-router/scripts/opencode-plugin.mjs")));
});

test("shared hook files are never clobbered: write if absent or ours, else warn; ours keeps unknown top-level keys", () => {
  const { root, skDir } = project();
  const { resolved, routes, profile } = CODEX;
  const args = { routes, profile, resolved, root, skDir };
  const file = path.join(root, ".codex", "hooks.json");
  const foreign = JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "./my-own-hook.sh" }] }] } });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, foreign);
  const r = generate(args);
  assert.equal(fs.readFileSync(file, "utf8"), foreign);
  assert.deepEqual(r.skipped.map((s) => s.path), [".codex/hooks.json"]);
  assert.equal(r.skipped[0].command, `node ${HOOK_PATH} --harness codex`);
  assert.ok(fs.existsSync(path.join(root, ".codex", "agents", "scout.toml")));
  // Not drift, but the doctor says so.
  assert.deepEqual(generate({ ...args, check: true }).drift, []);
  assert.equal(generate({ ...args, check: true }).skipped.length, 1);
  assert.match(checkWiring({ routes, resolved, root, skDir }).find((f) => f.id === "W06").message, /not written by model-router/);
  // Ours (generated earlier, then edited) is replaced.
  fs.rmSync(file);
  generate(args);
  const ours = fs.readFileSync(file, "utf8");
  assert.ok(isOurs(ours));
  fs.writeFileSync(file, ours.replace('"timeout": 5', '"timeout": 9'));
  assert.deepEqual(generate({ ...args, check: true }).drift, [{ path: ".codex/hooks.json", reason: "differs" }]);
  generate(args);
  assert.equal(fs.readFileSync(file, "utf8"), ours);
  // Unknown top-level keys of our own file survive a rewrite, and are not drift.
  const extra = { ...JSON.parse(ours), model: "x", hooks_config: { a: 1 } };
  fs.writeFileSync(file, JSON.stringify({ ...extra, hooks: { PreToolUse: extra.hooks.PreToolUse } }));
  assert.deepEqual(generate({ ...args, check: true }).drift, [{ path: ".codex/hooks.json", reason: "differs" }]);
  generate(args);
  const after = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual([after.model, after.hooks_config], ["x", { a: 1 }]);
  assert.deepEqual(Object.keys(after.hooks), ["SessionStart", "UserPromptSubmit", "PreToolUse", "SubagentStart", "SubagentStop"]);
  assert.deepEqual(generate({ ...args, check: true }).drift, []);
  assert.equal(fileStatus(planWiring({ routes, resolved, root, skDir })[0], root), "ok");
  assert.equal(isOurs("{not json"), false);
  assert.equal(isOurs(JSON.stringify({ hooks: {} })), false);
  assert.equal(isOurs(foreign), false);
  assert.equal(isOurs(JSON.stringify({ hooks: [{ command: 'node "$CLAUDE_PROJECT_DIR/skills/model-router/scripts/hook.mjs" --harness claude-code' }, { command: "other.sh" }] })), false);
  assert.equal(fileStatus({ path: "nope.json", content: "" }, root), "missing");
});

test("CLI generate warns about a foreign shared hooks file and writes the rest", () => {
  const root = tmp("mr-cli-");
  fs.mkdirSync(path.join(root, ".agents"), { recursive: true });
  fs.writeFileSync(path.join(root, ".agents", "hooks.json"), JSON.stringify({ hooks: { Stop: [{ command: "echo done" }] } }));
  const r = spawnSync(process.execPath, [path.join(SK, "scripts", "router.mjs"), "generate", "--root", root, "--profile", profilePath("antigravity-openrouter")], { encoding: "utf8", env: { ...process.env, MODEL_ROUTER_PROFILE: "" } });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /WARN W06: \.agents\/hooks\.json holds hooks not written by model-router.*--harness antigravity/);
  assert.ok(!r.stdout.includes("wrote .agents/hooks.json"));
  assert.match(r.stdout, /wrote \.agents\/agents\/scout\.md/);
});

// ---- command entry ----

const HOOK = path.join(SK, "scripts", "hook.mjs");
const cli = (args, input, extra = {}) =>
  spawnSync(process.execPath, [HOOK, ...args], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, MODEL_ROUTER: "", MODEL_ROUTER_STATE_DIR: tmp(), MODEL_ROUTER_PROFILE: profilePath("chatgpt-codex"), ...extra } });

test("cli: --harness codex denies a generic agent", () => {
  const r = cli(["--harness", "codex"], { hook_event_name: "PreToolUse", session_id: "x", model: "gpt-6.2-astra", tool_name: "spawn_agent", tool_input: { agent_type: "worker" } });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "deny");
});

test("cli: --harness copilot and antigravity, and detection without the flag", () => {
  const cp = cli(["--harness", "copilot"], { sessionId: "x", toolName: "task", toolArgs: JSON.stringify({ agent_type: "general-purpose" }) }, { MODEL_ROUTER_PROFILE: profilePath("copilot-pro") });
  assert.equal(JSON.parse(cp.stdout).permissionDecision, "deny");
  const ag = cli([], { hookEventName: "PreToolUse", conversationId: "x", modelName: "m", toolCall: { name: "invoke_subagent", args: { agent: "general-purpose" } } }, { MODEL_ROUTER_PROFILE: profilePath("antigravity-openrouter") });
  assert.equal(JSON.parse(ag.stdout).decision, "deny");
  const cx = cli([], { hook_event_name: "PreToolUse", session_id: "x", turn_id: "t", model: "gpt-6.2-astra", tool_name: "spawn_agent", tool_input: { agent_type: "default" } });
  assert.equal(JSON.parse(cx.stdout).hookSpecificOutput.permissionDecision, "deny");
});

test("cli: Copilot lifecycle across processes, with --event and per-harness state", () => {
  const stateDir = tmp();
  const env = { MODEL_ROUTER_PROFILE: profilePath("copilot-pro"), MODEL_ROUTER_STATE_DIR: stateDir, MODEL_ROUTER_LEAD_MODEL: "claude-opus-5-5" };
  const edit = { sessionId: "life", cwd: P, toolName: "edit", toolArgs: { path: `${P}/a.js` } };
  const decision = () => cli(["--harness", "copilot", "--event", "preToolUse"], edit, env).stdout;
  assert.match(decision(), /"permissionDecision":"ask"/);
  assert.equal(cli(["--harness", "copilot", "--event", "subagentStart"], { sessionId: "life", cwd: P }, env).stdout, "");
  assert.equal(decision(), ""); // a sub-agent runs: lead policy skipped
  cli(["--harness", "copilot", "--event", "subagentStop"], { sessionId: "life", cwd: P }, env);
  assert.match(decision(), /"permissionDecision":"ask"/);
  assert.deepEqual(fs.readdirSync(stateDir).filter((f) => f.endsWith(".json")), ["copilot.s-life.json"]);
});

test("cli: unknown harness, unknown payload and garbage print nothing and exit 0", () => {
  for (const [args, input] of [[["--harness", "nope"], { a: 1 }], [[], { a: 1 }], [["--harness"], { a: 1 }]]) {
    const r = cli(args, input);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
  }
});

// ---- regression tests for the review ----

test("non-native routes: a fallback on this harness is the delegate", () => {
  const withFallback = structuredClone(DEFAULT.resolved);
  withFallback.routes["red-team"].fallbacks = [{ ...withFallback.routes.scout.primary }];
  assert.equal(routeLine("red-team", withFallback, claude), 'red-team (flagship) → Agent(subagent_type: "red-team", model: "haiku", effort: "low")');
  const ev = { event: "pre_tool", tool: "agent", harness: "claude-code", args: { agent_type: "red-team" }, inSubagent: false };
  const v = decide({ ev, env: {}, resolved: withFallback, routes: DEFAULT.routes, catalog: DEFAULT.catalog, state: fresh() });
  assert.equal(v.decision, "allow");
  assert.equal(v.args.model, "haiku");
  // Unchanged for the default profile: red-team has no Claude entry, so it is still denied as dispatch.
  assert.match(go(claude, { hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "red-team" } }).verdict.reason, /^Route red-team runs by dispatch/);
});

test("non-native routes: lead rules, agent rules, generic denial and route lines follow nativeness", () => {
  // Antigravity lead on its own profile: web routes are dispatch-only, so web_fetch has no delegate.
  const call = (name, args) => ({ hookEventName: "PreToolUse", conversationId: "c", modelName: "gemini-4-argon", cwd: P, toolCall: { name, args } });
  assert.equal(go(antigravity, call("search_web", {}), { data: ANTI }).verdict, null);
  // A route that lives on another harness: not ours (no deny), a dispatch route stays denied as an agent call.
  assert.equal(go(codex, { hook_event_name: "PreToolUse", model: "m", tool_name: "spawn_agent", tool_input: { agent_type: "scout" } }, { data: ANTI }).verdict, null);
  assert.match(go(antigravity, call("invoke_subagent", { agent: "web-analyst" }), { data: ANTI }).verdict.reason, /^Route web-analyst runs by dispatch/);
  // Codex asked to route over an antigravity profile: no native route, so generic agents pass.
  assert.equal(go(codex, { hook_event_name: "PreToolUse", model: "m", tool_name: "spawn_agent", tool_input: { agent_type: "default" } }, { data: ANTI }).verdict, null);
  // Prompt context: foreign routes omitted, dispatch-primary routes keep their pointer, no lead rule fires.
  const ctx = go(codex, { hook_event_name: "UserPromptSubmit", prompt: "x", model: "gpt-6.2-astra" }, { data: ANTI }).verdict.context.split("\n");
  assert.ok(!ctx.some((l) => l.startsWith("scout ")));
  assert.ok(ctx.some((l) => /^web-extractor \(fast\) → dispatch/.test(l)));
  assert.match(ctx.at(-1), /^Generic agents are denied/);
  // Read budget: the budget route must be native.
  const st = fresh();
  for (let i = 0; i < 12; i++) go(copilot, { sessionId: "s", toolName: "view", toolArgs: {} }, { data: ANTI, state: st, lead: "claude-opus-5-5" });
  assert.equal(st.reads, 0);
});

test("state key: harness prefix, hashed odd ids, cwd hash without a session id", () => {
  const key = (o) => stateKey({ harness: "codex", ...o });
  assert.equal(key({ session: "abc-1_2" }), "codex.s-abc-1_2");
  assert.notEqual(stateKey({ harness: "codex", session: "x" }), stateKey({ harness: "copilot", session: "x" }));
  // Sanitising would map both to "ab".
  const a = key({ session: "a/b" });
  const b = key({ session: "a.b" });
  assert.notEqual(a, b);
  assert.notEqual(a, key({ session: "ab" }));
  assert.match(a, /^codex\.h-[0-9a-f]{12}$/);
  assert.match(key({ session: null, cwd: "/p/one" }), /^codex\.c-[0-9a-f]{12}$/);
  assert.notEqual(key({ session: null, cwd: "/p/one" }), key({ session: null, cwd: "/p/two" }));
  assert.equal(key({ session: null, cwd: "/p/one" }), key({ session: "", cwd: "/p/one" }));
  assert.equal(statePath({ MODEL_ROUTER_STATE_DIR: "/s" }, a), path.join("/s", `${a}.json`));
  // Two sessions with different odd ids keep separate state files.
  const dir = tmp();
  const env = { MODEL_ROUTER_STATE_DIR: dir, MODEL_ROUTER_PROFILE: profilePath("chatgpt-codex") };
  for (const session_id of ["a/b", "a.b"]) handle({ adapter: codex, input: { hook_event_name: "SessionStart", session_id, model: session_id }, env, ...CODEX });
  assert.equal(fs.readdirSync(dir).length, 2);
});

test("deny tail: no #inline where no prompt event can carry it", () => {
  const edit = { hookEventName: "PreToolUse", conversationId: "c", modelName: "gemini-4-argon", cwd: P, toolCall: { name: "write_file", args: { path: `${P}/a.js` } } };
  const ag = go(antigravity, edit, { data: ANTI }).verdict.reason;
  assert.ok(ag.endsWith("Or set MODEL_ROUTER=off."));
  assert.ok(!ag.includes("#inline"));
  const oc = go(opencode, { hook: "evaluate", agent: "build", action: "edit", resources: [`${P}/a.js`], directory: P, model: { providerID: "openai", id: "gpt-6.2-astra" } }, { data: OPENCODE }).verdict.reason;
  assert.ok(oc.endsWith("Or set MODEL_ROUTER=off."));
  // Harnesses with a prompt event keep it.
  assert.ok(go(claude, { hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: `${P}/a.js` } }, { lead: "claude-opus-5-5", env: { CLAUDE_PROJECT_DIR: P } }).verdict.reason.endsWith("Or ask the user to add #inline."));
  assert.ok(go(copilot, { sessionId: "s", cwd: P, toolName: "edit", toolArgs: { path: `${P}/a.js` } }, { data: COPILOT, lead: "claude-opus-5-5" }).verdict.reason.endsWith("Or ask the user to add #inline."));
});

test("detect: a PascalCase hookEventName with sessionId or tool_name is Copilot, Antigravity needs conversationId or toolCall", () => {
  assert.equal(detect({ hookEventName: "PreToolUse", sessionId: "s", toolName: "edit" }), "copilot");
  assert.equal(detect({ hookEventName: "PreToolUse", tool_name: "edit", tool_input: {} }), "copilot");
  assert.equal(detect({ hookEventName: "SessionStart", sessionId: "s" }), "copilot");
  assert.equal(detect({ hookEventName: "PreToolUse", modelName: "m" }), null);
  assert.equal(detect({ hookEventName: "PreToolUse", conversationId: "c" }), "antigravity");
  assert.equal(detect({ hookEventName: "PreToolUse", toolCall: { name: "x" } }), "antigravity");
  // The Antigravity shape never reaches the VS Code predicate.
  assert.equal(detect({ hookEventName: "PreToolUse", conversationId: "c", toolCall: { name: "run_command" }, modelName: "m" }), "antigravity");
});

test("log: route is a known route name, else other", () => {
  const dir = tmp();
  const env = { MODEL_ROUTER_STATE_DIR: dir };
  const log = (name) => {
    const input = { hook_event_name: "PreToolUse", session_id: "lg", tool_name: "Agent", tool_input: { subagent_type: name, prompt: "SECRET" } };
    const ev = { ...claude.parse(input, {}), harness: "claude-code", leadModel: "claude-opus-5-5" };
    logDecision(env, ev, decide({ resolved: DEFAULT.resolved, routes: DEFAULT.routes, catalog: DEFAULT.catalog, ev, env, state: fresh() }));
  };
  log("scout");
  log("red-team");
  log("general-purpose");
  log("Explore");
  const recs = fs.readFileSync(path.join(dir, "decisions.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(recs.map((r) => r.route), ["scout", "red-team", "other", "other"]);
  assert.ok(!JSON.stringify(recs).includes("SECRET"));
});

test("antigravity render reads args where parse does (toolCall.args, then toolArgs)", () => {
  const raw = { hookEventName: "PreToolUse", conversationId: "c", toolCall: { name: "edit_file" }, toolArgs: { path: "/a.js", content: "x" } };
  const ev = antigravity.parse(raw);
  assert.deepEqual(ev.args, { content: "x", file_path: "/a.js" });
  assert.deepEqual(antigravity.render({ decision: "allow", reason: "r", args: { ...ev.args, content: "y" } }, ev, raw).overwrite, { content: "y" });
  // And with toolCall.args present it wins, as in parse.
  const raw2 = { ...raw, toolCall: { name: "edit_file", args: { path: "/b.js", content: "z" } } };
  const ev2 = antigravity.parse(raw2);
  assert.equal(ev2.args.file_path, "/b.js");
  assert.deepEqual(antigravity.render({ decision: "allow", reason: "r", args: { ...ev2.args, content: "w" } }, ev2, raw2).overwrite, { content: "w" });
});
