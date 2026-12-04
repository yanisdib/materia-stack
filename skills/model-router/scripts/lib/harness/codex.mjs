// Codex adapter. Everything below comes from official docs read through summaries
// (https://learn.chatgpt.com/docs/hooks), NOT from recorded payloads. Each field name relied on is
// marked "unverified". The parser accepts alternative spellings, never throws, and the hook fails open.
import { first, objOf, canonicalArgs, changedArgs, toolOf, hookCommand, jsonFile } from "./common.mjs";

export const id = "codex";

// ask is unsupported by Codex hooks (unverified), so the core degrades ask via lead_policy.ask_fallback.
// Agent files pin model and effort, so the hook does not set them. preToolTools: web search is hosted
// and never reaches the hook, and Codex has no dedicated read tool (both unverified).
// subagentSignal lifecycle: SubagentStart and SubagentStop events keep a running-sub-agent counter.
export const caps = { ask: false, rewriteArgs: true, setsAgentModel: false, modelInPayload: true, subagentSignal: "lifecycle", preToolTools: new Set(["shell", "edit", "agent"]) };

// unverified: tool names. Bash and exec_command are shell; apply_patch is the edit tool; spawn_agent
// starts a sub-agent. WebSearch is hosted and not hookable, so it is not mapped.
export const toolMap = {
  Bash: "shell",
  exec_command: "shell",
  shell: "shell",
  apply_patch: "edit",
  Edit: "edit",
  Write: "edit",
  spawn_agent: "agent",
  Agent: "agent",
};

// unverified: built-in role names.
export const genericAgents = ["default", "worker", "explorer"];

// unverified: spawn_agent argument names.
export const agentCall = (name) => `spawn_agent(agent: "${name}")`;

// unverified: event names, including SubagentStart and SubagentStop.
const EVENTS = { SessionStart: "session_start", UserPromptSubmit: "prompt", PreToolUse: "pre_tool", SubagentStart: "subagent_start", SubagentStop: "subagent_stop" };

export function parse(input, env = {}, state = null) {
  const name = first(input.hook_event_name, input.hookEventName); // unverified: hook_event_name
  const rawTool = first(input.tool_name, input.toolName); // unverified: tool_name
  const tool = toolOf(toolMap, rawTool);
  const model = first(input.model); // unverified: model on every event
  return {
    event: EVENTS[name] ?? null,
    session: first(input.session_id, input.sessionId), // unverified: session_id
    cwd: first(input.cwd),
    projectDir: null,
    prompt: typeof input.prompt === "string" ? input.prompt : null,
    model,
    // On a sub-agent call the payload model is the sub-agent's, which is what the class rule wants.
    leadModel: model ?? state?.model ?? null,
    inSubagent: null, // unknown: the core falls back to its heuristic
    agentName: first(input.agent_name, input.agent_type), // unverified: name of the running agent
    tool,
    rawTool,
    args: canonicalArgs(objOf(input.tool_input ?? input.toolInput), tool), // unverified: tool_input
  };
}

// Canonical verdict -> Codex hook output, or null. unverified: hookSpecificOutput shape, same as Claude.
export function render(verdict, ev, rawInput) {
  if (!verdict) return null;
  if (ev.event === "prompt") {
    return verdict.context ? { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: verdict.context } } : null;
  }
  if (ev.event !== "pre_tool") return null;
  if (verdict.decision !== "allow" && verdict.decision !== "deny") return null; // ask unsupported: fail open
  const h = { hookEventName: "PreToolUse", permissionDecision: verdict.decision, permissionDecisionReason: verdict.reason };
  if (verdict.args) {
    const raw = objOf(rawInput?.tool_input ?? rawInput?.toolInput);
    const diff = changedArgs(verdict.args, raw, ev.tool);
    if (Object.keys(diff).length) h.updatedInput = { ...raw, ...diff }; // unverified: updatedInput replaces the input
  }
  return { hookSpecificOutput: h };
}

// Hook wiring for the target project. unverified: .codex/hooks.json shape (same as Claude) and that the
// command runs from the project root. Shared file: generate never overwrites hooks it did not write.
export function wiring({ hook }) {
  const command = hookCommand(hook, id);
  const entry = [{ hooks: [{ type: "command", command, timeout: 5 }] }];
  const doc = { hooks: { SessionStart: entry, UserPromptSubmit: entry, PreToolUse: entry, SubagentStart: entry, SubagentStop: entry } };
  return [{ path: ".codex/hooks.json", content: jsonFile(doc), shared: true, command, needs: hook }];
}
