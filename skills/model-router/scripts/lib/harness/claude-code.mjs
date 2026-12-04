// Claude Code adapter: maps Claude hook JSON to the canonical event and canonical verdicts back to
// Claude hook JSON. Zero dependencies.
import fs from "node:fs";

export const id = "claude-code";

// ask: can prompt the user. rewriteArgs: can replace tool input. setsAgentModel: sub-agent model
// is a tool argument. modelInPayload: the hook payload carries the session model on every event.
export const caps = { ask: true, rewriteArgs: true, setsAgentModel: true, modelInPayload: false };

// Claude tool name -> canonical tool.
export const toolMap = {
  Agent: "agent",
  Edit: "edit",
  Write: "edit",
  NotebookEdit: "edit",
  Read: "read",
  Grep: "read",
  Glob: "read",
  WebSearch: "web_search",
  WebFetch: "web_fetch",
  Bash: "shell",
};

// Call syntax for a route agent in route lines and delegate hints.
export const agentCall = (name, primary) => `Agent(subagent_type: "${name}", model: "${primary.runtime_id}", effort: "${primary.effort}")`;

const EVENTS = { SessionStart: "session_start", PostModelSwitch: "model_switch", UserPromptSubmit: "prompt", PreToolUse: "pre_tool" };
const TAIL_BYTES = 256 * 1024;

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

// Claude input -> canonical event. leadModel is the transcript model, else the optional
// state.model; the entry may also fill the state fallback after loading state by ev.session.
export function parse(input, env = {}, state = null) {
  const event = EVENTS[input.hook_event_name] ?? null;
  const ti = input.tool_input && typeof input.tool_input === "object" ? input.tool_input : {};
  const { subagent_type, file_path, notebook_path, ...rest } = ti;
  const args = { ...rest };
  if (subagent_type !== undefined) args.agent_type = subagent_type;
  const file = file_path ?? notebook_path;
  if (file !== undefined) args.file_path = file;
  const rawTool = input.tool_name ?? null;
  return {
    event,
    session: input.session_id ?? null,
    cwd: input.cwd ?? null,
    projectDir: env.CLAUDE_PROJECT_DIR ?? null,
    prompt: input.prompt ?? null,
    model: input.hook_event_name === "PostModelSwitch" ? (input.to_model ?? null) : (input.model ?? null),
    leadModel: modelFromTranscript(input.transcript_path) ?? state?.model ?? null,
    inSubagent: Boolean(input.agent_id),
    tool: rawTool ? (toolMap[rawTool] ?? null) : null,
    rawTool,
    args,
  };
}

// Canonical args -> Claude tool_input field names, over the original tool_input.
const toHarnessArgs = (args, toolInput) => {
  const out = { ...toolInput };
  for (const [k, v] of Object.entries(args)) {
    if (k === "agent_type") out.subagent_type = v;
    else if (k === "file_path") out[!("file_path" in toolInput) && "notebook_path" in toolInput ? "notebook_path" : "file_path"] = v;
    else out[k] = v;
  }
  return out;
};

// Canonical verdict -> Claude hook output object, or null for no output.
export function render(verdict, ev, rawInput) {
  if (!verdict) return null;
  if (ev.event === "prompt") {
    return verdict.context ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: verdict.context } } : null;
  }
  if (ev.event !== "pre_tool") return null;
  const h = { hookEventName: "PreToolUse", permissionDecision: verdict.decision, permissionDecisionReason: verdict.reason };
  if (verdict.args) h.updatedInput = toHarnessArgs(verdict.args, rawInput?.tool_input ?? {});
  return { hookSpecificOutput: h };
}
