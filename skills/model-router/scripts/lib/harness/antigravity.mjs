// Antigravity adapter. Everything below comes from official docs read through summaries
// (https://antigravity.google/docs/hooks), NOT from recorded payloads. Each field name relied on is
// marked "unverified". Accepts alternative spellings, never throws, fails open.
import { first, objOf, canonicalArgs, changedArgs, toolOf, hookCommand, jsonFile } from "./common.mjs";

export const id = "antigravity";

// Agent files pin the model. There is no prompt event that carries context, so the per-prompt read
// budget cannot reset: promptEvent false switches that rule off. unverified: all of it.
// subagentSignal model: a payload model that differs from the session lead model is a sub-agent.
export const caps = { ask: true, rewriteArgs: true, setsAgentModel: false, modelInPayload: true, promptEvent: false, subagentSignal: "model" };

// unverified: tool names.
export const toolMap = {
  read_file: "read",
  write_file: "edit",
  edit_file: "edit",
  run_command: "shell",
  search_web: "web_search",
  invoke_subagent: "agent",
};

// Generic agents: unverified, left empty.
export const genericAgents = [];

// unverified: the invoke_subagent argument names.
export const agentCall = (name) => `invoke_subagent(agent: "${name}")`;

// unverified: event names. PreInvocation fires before every model call, so it is not a prompt event.
const EVENTS = { sessionstart: "session_start", pretooluse: "pre_tool" };

// Raw tool args, read the same way by parse and render.
const rawArgs = (input) => objOf((input?.toolCall ?? input?.tool_call ?? {}).args ?? input?.toolArgs);

export function parse(input, env = {}, state = null) {
  const name = first(input.hookEventName, input.hook_event_name); // unverified: hookEventName
  const call = input.toolCall ?? input.tool_call ?? {}; // unverified: toolCall {id, name, args}
  const rawTool = first(call.name, input.toolName);
  const tool = toolOf(toolMap, rawTool);
  const model = first(input.modelName, input.model); // unverified: modelName
  const paths = input.workspacePaths ?? input.workspace_paths; // unverified: workspacePaths
  return {
    event: name ? (EVENTS[String(name).toLowerCase()] ?? null) : null,
    session: first(input.conversationId, input.conversation_id), // unverified: conversationId
    cwd: first(input.cwd),
    projectDir: Array.isArray(paths) ? first(...paths) : null,
    prompt: null,
    model,
    leadModel: model ?? state?.model ?? null,
    inSubagent: null,
    tool,
    rawTool,
    args: canonicalArgs(rawArgs(input), tool),
  };
}

// Canonical verdict -> Antigravity hook output, or null. unverified: decision, reason, and overwrite
// (shallow-merged into the tool args, so only changed keys are sent).
export function render(verdict, ev, rawInput) {
  if (!verdict || ev.event !== "pre_tool") return null;
  const out = { decision: verdict.decision, reason: verdict.reason };
  if (verdict.args) {
    const raw = rawArgs(rawInput);
    const diff = changedArgs(verdict.args, raw, ev.tool);
    if (Object.keys(diff).length) out.overwrite = diff;
  }
  return out;
}

// Hook wiring. unverified: .agents/hooks.json shape (flat command entries per event) and that the
// command runs from the project root. Shared file: generate never overwrites hooks it did not write.
export function wiring({ hook }) {
  const command = hookCommand(hook, id);
  const entry = [{ type: "command", command, timeout: 5 }];
  const doc = { hooks: { SessionStart: entry, PreToolUse: entry } };
  return [{ path: ".agents/hooks.json", content: jsonFile(doc), shared: true, command, needs: hook }];
}
