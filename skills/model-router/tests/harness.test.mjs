import test from "node:test";
import assert from "node:assert/strict";
import { detect, adapters } from "../scripts/lib/harness/index.mjs";
import * as cc from "../scripts/lib/harness/claude-code.mjs";

test("detect: Claude-shaped input", () => {
  assert.equal(detect({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: {} }), "claude-code");
  assert.equal(detect({ hook_event_name: "UserPromptSubmit", transcript_path: "/t.jsonl", prompt: "x" }), "claude-code");
  assert.equal(detect({ hook_event_name: "SessionStart", session_id: "s", model: "sonnet" }), "claude-code");
});

test("detect: unknown input is null", () => {
  assert.equal(detect(null), null);
  assert.equal(detect("x"), null);
  assert.equal(detect({}), null);
  assert.equal(detect({ hook_event_name: "PreToolUse" }), null);
  assert.equal(detect({ hookEventName: "preToolUse", toolInput: {} }), null);
});

test("registry exposes the adapter interface", () => {
  const a = adapters["claude-code"];
  assert.equal(a.id, "claude-code");
  for (const k of ["caps", "toolMap", "parse", "render"]) assert.ok(a[k], k);
  assert.deepEqual(a.caps, { ask: true, rewriteArgs: true, setsAgentModel: true, modelInPayload: false });
});

test("toolMap covers the Claude tools", () => {
  const m = cc.toolMap;
  assert.deepEqual(
    ["Agent", "Edit", "Write", "NotebookEdit", "Read", "Grep", "Glob", "WebSearch", "WebFetch", "Bash"].map((t) => m[t]),
    ["agent", "edit", "edit", "edit", "read", "read", "read", "web_search", "web_fetch", "shell"],
  );
});

test("parse: Agent call", () => {
  const ev = cc.parse(
    { hook_event_name: "PreToolUse", session_id: "s", cwd: "/c", agent_id: "a", tool_name: "Agent", tool_input: { subagent_type: "scout", model: "opus", prompt: "p" } },
    { CLAUDE_PROJECT_DIR: "/proj" },
  );
  assert.deepEqual(ev, {
    event: "pre_tool", session: "s", cwd: "/c", projectDir: "/proj", prompt: null, model: null, leadModel: null,
    inSubagent: true, tool: "agent", rawTool: "Agent", args: { agent_type: "scout", model: "opus", prompt: "p" },
  });
});

test("parse: file_path, notebook_path, unknown tools and lead state fallback", () => {
  assert.equal(cc.parse({ hook_event_name: "PreToolUse", tool_name: "Write", tool_input: { file_path: "/a" } }, {}).args.file_path, "/a");
  const nb = cc.parse({ hook_event_name: "PreToolUse", tool_name: "NotebookEdit", tool_input: { notebook_path: "/n.ipynb" } }, {});
  assert.deepEqual([nb.tool, nb.args.file_path, nb.args.notebook_path], ["edit", "/n.ipynb", undefined]);
  assert.equal(cc.parse({ hook_event_name: "PreToolUse", tool_name: "Mystery", tool_input: {} }, {}).tool, null);
  assert.equal(cc.parse({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: {} }, {}, { model: "sonnet" }).leadModel, "sonnet");
});

test("parse: session and prompt events", () => {
  const s = cc.parse({ hook_event_name: "SessionStart", model: "sonnet" }, {});
  assert.deepEqual([s.event, s.model], ["session_start", "sonnet"]);
  const m = cc.parse({ hook_event_name: "PostModelSwitch", to_model: "opus" }, {});
  assert.deepEqual([m.event, m.model], ["model_switch", "opus"]);
  const p = cc.parse({ hook_event_name: "UserPromptSubmit", prompt: "hi" }, {});
  assert.deepEqual([p.event, p.prompt], ["prompt", "hi"]);
  assert.equal(cc.parse({ hook_event_name: "Stop" }, {}).event, null);
});

test("render: allow with args rewrites the original tool_input", () => {
  const raw = { hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { subagent_type: "scout", prompt: "p", extra: 1 } };
  const ev = cc.parse(raw, {});
  const out = cc.render({ decision: "allow", reason: "r", args: { ...ev.args, model: "haiku", effort: "low" } }, ev, raw);
  assert.deepEqual(out, {
    hookSpecificOutput: {
      hookEventName: "PreToolUse", permissionDecision: "allow", permissionDecisionReason: "r",
      updatedInput: { subagent_type: "scout", prompt: "p", extra: 1, model: "haiku", effort: "low" },
    },
  });
});

test("render: deny, prompt context and null", () => {
  const raw = { hook_event_name: "PreToolUse", tool_name: "WebFetch", tool_input: { url: "u" } };
  const ev = cc.parse(raw, {});
  assert.deepEqual(cc.render({ decision: "deny", reason: "no" }, ev, raw), {
    hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "no" },
  });
  const pr = { hook_event_name: "UserPromptSubmit", prompt: "x" };
  assert.deepEqual(cc.render({ decision: "allow", reason: "r", context: "ctx" }, cc.parse(pr, {}), pr), {
    hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "ctx" },
  });
  assert.equal(cc.render(null, ev, raw), null);
});
