import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decide, classOf, logDecision } from "../scripts/lib/hook.mjs";
import { parse, render, modelFromTranscript } from "../scripts/lib/harness/claude-code.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const resolved = readJson("resolved.json");
const base = { resolved, routes, catalog };
const PROJECT = "/work/project";
const env = { CLAUDE_PROJECT_DIR: PROJECT };
const fresh = () => ({ model: null, reads: 0, inline: false });

// Run the policy with a lead model and optional state overrides.
// Claude input -> canonical event -> verdict -> Claude hook output.
const run = (input, { lead = "claude-opus-5-5", state = fresh(), e = env } = {}) => {
  const ev = { ...parse(input, e), leadModel: lead };
  return { out: render(decide({ ...base, ev, env: e, state }), ev, input), state };
};
const agent = (tool_input, opts) => run({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input }, opts);
const tool = (tool_name, tool_input = {}, extra = {}, opts) => run({ hook_event_name: "PreToolUse", tool_name, tool_input, ...extra }, opts);
const hso = (r) => r.out?.hookSpecificOutput;
const upd = (r) => hso(r).updatedInput;

test("generic agent is denied and the reason lists routes", () => {
  const h = hso(agent({ subagent_type: "general-purpose", prompt: "x" }));
  assert.equal(h.permissionDecision, "deny");
  assert.match(h.permissionDecisionReason, /runs on the session model/);
  assert.match(h.permissionDecisionReason, /scout \(fast\) → Agent\(subagent_type: "scout", model: "haiku", effort: "low"\); /);
});

test("empty or missing subagent_type counts as general-purpose", () => {
  assert.equal(hso(agent({ subagent_type: "", prompt: "x" })).permissionDecision, "deny");
  assert.equal(hso(agent({ prompt: "x" })).permissionDecision, "deny");
});

test("generic agent is allowed under inline", () => {
  const r = agent({ subagent_type: "Explore" }, { state: { ...fresh(), inline: true } });
  assert.equal(r.out, null);
});

test("scout is pinned to haiku/low whatever the caller passed", () => {
  const r = agent({ subagent_type: "scout", prompt: "p", description: "d", model: "opus", effort: "max", extra: 1 });
  assert.equal(hso(r).permissionDecision, "allow");
  assert.deepEqual(upd(r), { subagent_type: "scout", prompt: "p", description: "d", model: "haiku", effort: "low", extra: 1 });
  assert.equal(hso(r).permissionDecisionReason, "model-router: scout on haiku at low");
});

test("implementer keeps an escalation to opus/high", () => {
  const r = agent({ subagent_type: "implementer", model: "opus", effort: "high" });
  assert.equal(upd(r).model, "opus");
  assert.equal(upd(r).effort, "high");
});

test("implementer sonnet/max is clamped to high", () => {
  const r = agent({ subagent_type: "implementer", model: "sonnet", effort: "max" });
  assert.equal(upd(r).model, "sonnet");
  assert.equal(upd(r).effort, "high");
});

test("implementer sonnet/xhigh is capped by write_effort_cap", () => {
  assert.equal(upd(agent({ subagent_type: "implementer", model: "sonnet", effort: "xhigh" })).effort, "high");
});

test("implementer with no model or effort gets primary values", () => {
  const r = agent({ subagent_type: "implementer" });
  assert.equal(upd(r).model, "sonnet");
  assert.equal(upd(r).effort, "medium");
});

test("red-team is denied: it runs by dispatch", () => {
  const h = hso(agent({ subagent_type: "red-team" }));
  assert.equal(h.permissionDecision, "deny");
  assert.match(h.permissionDecisionReason, /^Route red-team runs by dispatch on /);
});

test("plugin-prefixed agent names are handled", () => {
  const r = agent({ subagent_type: "materia-stack:reviewer", model: "opus" });
  assert.equal(upd(r).model, "sonnet");
  assert.equal(upd(r).effort, "high");
  assert.equal(hso(agent({ subagent_type: "materia-stack:general-purpose" })).permissionDecision, "deny");
});

test("agents outside the route set produce no output", () => {
  assert.equal(agent({ subagent_type: "claude-code-guide" }).out, null);
});

test("Agent rules also apply inside sub-agents", () => {
  const r = run({ hook_event_name: "PreToolUse", tool_name: "Agent", agent_id: "a1", tool_input: { subagent_type: "general-purpose" } });
  assert.equal(hso(r).permissionDecision, "deny");
});

test("opus lead: Edit inside the project asks, outside is allowed", () => {
  const h = hso(tool("Edit", { file_path: `${PROJECT}/src/a.js` }));
  assert.equal(h.permissionDecision, "ask");
  assert.match(h.permissionDecisionReason, /^Lead is flagship \(claude-opus-5-5\); Edit belongs to route implementer \(mid\)\. Delegate: Agent\(subagent_type: "implementer", model: "sonnet", effort: "medium"\)/);
  assert.match(h.permissionDecisionReason, /add #inline\.$/);
  assert.equal(tool("Edit", { file_path: "/elsewhere/a.js" }).out, null);
  assert.equal(tool("Write", { file_path: `${PROJECT}/../other/a.js` }).out, null);
  assert.equal(hso(tool("Write", { file_path: "rel/a.js" }, { cwd: PROJECT })).permissionDecision, "ask");
});

test("sonnet lead: Edit is allowed", () => {
  assert.equal(tool("Edit", { file_path: `${PROJECT}/a.js` }, {}, { lead: "sonnet" }).out, null);
});

test("Edit with agent_id is allowed", () => {
  assert.equal(tool("Edit", { file_path: `${PROJECT}/a.js` }, { agent_id: "a1" }).out, null);
});

test("Edit is allowed under inline", () => {
  assert.equal(tool("Edit", { file_path: `${PROJECT}/a.js` }, {}, { state: { ...fresh(), inline: true } }).out, null);
});

test("WebFetch is denied for an opus lead", () => {
  const h = hso(tool("WebFetch", { url: "https://example.com" }));
  assert.equal(h.permissionDecision, "deny");
  assert.match(h.permissionDecisionReason, /route web-extractor \(fast\)/);
});

test("unknown tools produce no output", () => {
  assert.equal(tool("Bash", { command: "ls" }).out, null);
});

test("read budget denies the 11th Read and resets on UserPromptSubmit", () => {
  const state = fresh();
  for (let i = 1; i <= 10; i++) assert.equal(tool("Read", { file_path: "/p/a" }, {}, { state }).out, null, `read ${i}`);
  const h = hso(tool("Read", { file_path: "/p/a" }, {}, { state }));
  assert.equal(h.permissionDecision, "deny");
  assert.match(h.permissionDecisionReason, /read budget 10 spent this prompt/);
  assert.match(h.permissionDecisionReason, /route scout/);
  run({ hook_event_name: "UserPromptSubmit", prompt: "next" }, { state });
  assert.equal(state.reads, 0);
  assert.equal(tool("Grep", {}, {}, { state }).out, null);
});

test("Edit asks, but WebSearch and WebFetch stay hard denies", () => {
  assert.equal(hso(tool("Write", { file_path: `${PROJECT}/a.js` })).permissionDecision, "ask");
  assert.equal(hso(tool("WebSearch", { query: "x" })).permissionDecision, "deny");
  assert.equal(hso(tool("WebFetch", { url: "https://x" })).permissionDecision, "deny");
});

test("logDecision writes metadata only, never the prompt or tool input", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mr-log-"));
  const input = { hook_event_name: "PreToolUse", session_id: "sl", tool_name: "Agent", tool_input: { subagent_type: "scout", prompt: "SECRET" } };
  const ev = { ...parse(input, env), leadModel: "claude-opus-5-5" };
  logDecision({ MODEL_ROUTER_STATE_DIR: dir }, ev, decide({ ...base, ev, env, state: fresh() }));
  const raw = fs.readFileSync(path.join(dir, "decisions.jsonl"), "utf8");
  const rec = JSON.parse(raw.trim());
  assert.deepEqual([rec.tool, rec.route, rec.decision, rec.lead], ["agent", "scout", "allow", "claude-opus-5-5"]);
  assert.ok(!raw.includes("SECRET"));
});

test("an unknown lead model counts as flagship", () => {
  assert.equal(hso(tool("Edit", { file_path: `${PROJECT}/a.js` }, {}, { lead: null })).permissionDecision, "ask");
});

test("classOf", () => {
  assert.equal(classOf("claude-opus-5-5[1m]", base), "flagship");
  assert.equal(classOf("claude-haiku-5-5-20261001", base), "fast");
  assert.equal(classOf("sonnet", base), "mid");
  assert.equal(classOf("claude-fable-5-2", base), routes.lead_policy.unknown_lead_class);
  assert.equal(classOf(null, base), "flagship");
});

test("MODEL_ROUTER=off disables the policy", () => {
  assert.equal(agent({ subagent_type: "general-purpose" }, { e: { ...env, MODEL_ROUTER: "off" } }).out, null);
});

test("UserPromptSubmit lists every route and the inline marker", () => {
  const r = run({ hook_event_name: "UserPromptSubmit", prompt: "do it #inline" });
  const ctx = hso(r).additionalContext;
  assert.match(ctx, /^model-router: lead claude-opus-5-5 \(flagship\)\ninline mode on for this turn\n/);
  for (const n of Object.keys(resolved.routes)) assert.ok(ctx.includes(`${n} (`), n);
  assert.match(ctx, /red-team \(flagship\) → dispatch, see references\/harnesses\.md section 5/);
  assert.ok(ctx.split("\n").length <= 12);
  assert.equal(r.state.inline, true);
});

test("SessionStart and PostModelSwitch record the model", () => {
  const state = fresh();
  assert.equal(run({ hook_event_name: "SessionStart", model: "sonnet" }, { state }).out, null);
  assert.equal(state.model, "sonnet");
  run({ hook_event_name: "PostModelSwitch", to_model: "opus" }, { state });
  assert.equal(state.model, "opus");
});

// End to end through the CLI.
const HOOK = path.join(SK, "scripts", "hook.mjs");
const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), "mr-hook-"));
const cli = (input, extraEnv = {}, raw) =>
  spawnSync("node", [HOOK], {
    input: raw ?? JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, MODEL_ROUTER: "", MODEL_ROUTER_PROFILE: "", MODEL_ROUTER_STATE_DIR: stateDir, CLAUDE_PROJECT_DIR: PROJECT, ...extraEnv },
  });
const transcript = (model) => {
  const f = path.join(stateDir, `t-${model}.jsonl`);
  fs.writeFileSync(f, `{"type":"assistant","message":{"model":"${model}"}}\n{"type":"assistant","message":{"model":"<synthetic>"}}\n`);
  return f;
};

test("cli: Agent call is pinned", () => {
  const r = cli({ hook_event_name: "PreToolUse", session_id: "s1", tool_name: "Agent", tool_input: { subagent_type: "scout", model: "opus", effort: "max" } });
  assert.equal(r.status, 0);
  const h = JSON.parse(r.stdout).hookSpecificOutput;
  assert.equal(h.updatedInput.model, "haiku");
  assert.equal(h.updatedInput.effort, "low");
});

test("cli: lead Edit is denied from the transcript model, reads persist across calls", () => {
  const t = transcript("claude-opus-5-5");
  const ev = (tool_name, tool_input) => ({ hook_event_name: "PreToolUse", session_id: "s2", transcript_path: t, tool_name, tool_input });
  const r = cli(ev("Edit", { file_path: `${PROJECT}/a.js` }));
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask");
  assert.equal(cli(ev("Edit", { file_path: "/elsewhere/a.js" })).stdout, "");
  for (let i = 0; i < 10; i++) assert.equal(cli(ev("Read", { file_path: "/p/a" })).stdout, "");
  assert.equal(JSON.parse(cli(ev("Read", { file_path: "/p/a" })).stdout).hookSpecificOutput.permissionDecision, "deny");
  const p = cli({ hook_event_name: "UserPromptSubmit", session_id: "s2", transcript_path: t, prompt: "go" });
  assert.match(JSON.parse(p.stdout).hookSpecificOutput.additionalContext, /lead claude-opus-5-5 \(flagship\)/);
  assert.equal(cli(ev("Read", { file_path: "/p/a" })).stdout, "");
});

test("cli: the lead model falls back to state from SessionStart", () => {
  const base = { session_id: "s3", tool_name: "Edit", tool_input: { file_path: `${PROJECT}/a.js` } };
  assert.equal(cli({ hook_event_name: "SessionStart", session_id: "s3", model: "sonnet" }).stdout, "");
  assert.equal(cli({ hook_event_name: "PreToolUse", ...base }).stdout, "");
});

test("cli: MODEL_ROUTER=off prints nothing", () => {
  const r = cli({ hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "general-purpose" } }, { MODEL_ROUTER: "off" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

test("cli: malformed stdin exits 0 with no output", () => {
  const r = cli(null, {}, "{not json");
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
});

// Transcript parsing.
const writeTranscript = (name, lines, pad = 0) => {
  const f = path.join(stateDir, name);
  fs.writeFileSync(f, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");
  return f;
};
const asst = (model, extra = {}) => ({ type: "assistant", message: { model, content: [] }, ...extra });
const delegation = { type: "assistant", message: { model: "claude-opus-5-5", content: [{ type: "tool_use", name: "Agent", input: { subagent_type: "implementer", model: "sonnet" } }] } };

test("transcript: an Agent tool_use input model is not the lead model", () => {
  const f = writeTranscript("t-delegate.jsonl", [asst("claude-opus-5-5"), delegation]);
  assert.equal(modelFromTranscript(f), "claude-opus-5-5");
});

test("transcript: sidechain and synthetic entries are ignored", () => {
  const f = writeTranscript("t-side.jsonl", [asst("claude-opus-5-5"), asst("claude-haiku-5-5", { isSidechain: true }), asst("<synthetic>")]);
  assert.equal(modelFromTranscript(f), "claude-opus-5-5");
});

test("transcript: a truncated first line in the tail is ignored", () => {
  const big = asst("claude-haiku-5-5", { pad: "x".repeat(300 * 1024) });
  // Cut inside the big line so the tail starts mid-line with a fragment that looks like an entry.
  const frag = '{"type":"assistant","message":{"model":"claude-haiku-5-5"}}' + "y".repeat(300 * 1024);
  const f = writeTranscript("t-trunc.jsonl", [frag, asst("claude-opus-5-5")]);
  assert.equal(modelFromTranscript(f), "claude-opus-5-5");
  const g = writeTranscript("t-trunc2.jsonl", [big, "not json"]);
  assert.equal(modelFromTranscript(g), null);
});

test("cli: lead Edit stays denied after the lead delegated to a sonnet agent", () => {
  const f = writeTranscript("t-e2e.jsonl", [asst("claude-opus-5-5"), delegation]);
  const r = cli({ hook_event_name: "PreToolUse", session_id: "s4", transcript_path: f, tool_name: "Edit", tool_input: { file_path: `${PROJECT}/a.js` } });
  assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, "ask");
});
