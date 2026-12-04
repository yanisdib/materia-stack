// Copilot adapter (VS Code and Copilot CLI). Everything below comes from official docs read through
// summaries (https://docs.github.com/en/copilot/reference/hooks-reference and
// https://code.visualstudio.com/docs/agent-customization/hooks), NOT from recorded payloads. Each field
// name relied on is marked "unverified". Accepts both input shapes, never throws, fails open.
// The Copilot cloud agent treats ask as deny (unverified); nothing here changes for it.
import { first, objOf, canonicalArgs, changedArgs, toolOf, hookCommand, jsonFile } from "./common.mjs";

export const id = "copilot";

// The payload carries no model, so the lead model comes from env or the profile. Agent files pin the
// model. unverified: all four.
// subagentSignal lifecycle: subagentStart and subagentStop events keep a running-sub-agent counter.
export const caps = { ask: true, rewriteArgs: true, setsAgentModel: false, modelInPayload: false, subagentSignal: "lifecycle" };

// unverified: tool names (lower case; lookup also lower-cases the payload name).
export const toolMap = {
  task: "agent",
  create: "edit",
  edit: "edit",
  str_replace_editor: "edit",
  apply_patch: "edit",
  view: "read",
  glob: "read",
  grep: "read",
  web_fetch: "web_fetch",
  bash: "shell",
  powershell: "shell",
};

// Generic agents: unverified, left empty.
export const genericAgents = [];

// unverified: the task tool's argument names.
export const agentCall = (name) => `task(agent: "${name}")`;

// Event name -> canonical, ignoring case and separators (sessionStart, SessionStart, session_start).
const EVENTS = { sessionstart: "session_start", userpromptsubmitted: "prompt", userpromptsubmit: "prompt", pretooluse: "pre_tool", subagentstart: "subagent_start", subagentstop: "subagent_stop" };
const key = (s) => String(s).toLowerCase().replace(/[^a-z]/g, "");

// unverified: the camelCase shape carries no event name, so it is inferred from the fields present.
// The wiring also passes the event name (--event), which wins over inference.
function eventOf(input, hint) {
  const name = first(hint, input.hookEventName, input.hook_event_name, input.event);
  if (name) return EVENTS[key(name)] ?? null;
  if (input.toolResult !== undefined || input.tool_response !== undefined) return null;
  if (first(input.toolName, input.tool_name)) return "pre_tool";
  if (typeof input.prompt === "string") return "prompt";
  if ("source" in input || "initialPrompt" in input) return "session_start";
  return null;
}

// VS Code's PascalCase alias shape: snake_case fields.
const pascal = (input) => input?.tool_input !== undefined || input?.tool_name !== undefined || input?.hook_event_name !== undefined || input?.session_id !== undefined;

export function parse(input, env = {}, state = null, opts = {}) {
  const rawTool = first(input.toolName, input.tool_name); // unverified: toolName (alias tool_name)
  const tool = toolOf(toolMap, rawTool);
  const ti = objOf(input.toolArgs ?? input.tool_input); // unverified: toolArgs (alias tool_input); may be a JSON string
  return {
    event: eventOf(input, opts?.event),
    session: first(input.sessionId, input.session_id), // unverified: sessionId (alias session_id)
    cwd: first(input.cwd),
    projectDir: null,
    prompt: typeof input.prompt === "string" ? input.prompt : null, // unverified: prompt on userPromptSubmitted
    model: null,
    leadModel: state?.model ?? null,
    inSubagent: null,
    tool,
    rawTool,
    args: canonicalArgs(ti, tool),
  };
}

// Canonical verdict -> Copilot hook output, or null. Prompt events produce no output: a context field
// for them is not documented (unverified), so only the state updates of the policy run.
export function render(verdict, ev, rawInput) {
  if (!verdict || ev.event !== "pre_tool") return null;
  const out = { permissionDecision: verdict.decision, permissionDecisionReason: verdict.reason }; // unverified
  let updated;
  if (verdict.args) {
    const given = rawInput?.toolArgs ?? rawInput?.tool_input;
    const raw = objOf(given);
    const diff = changedArgs(verdict.args, raw, ev.tool);
    if (Object.keys(diff).length) {
      updated = { ...raw, ...diff };
      out.modifiedArgs = typeof given === "string" ? JSON.stringify(updated) : updated; // unverified: modifiedArgs
    }
  }
  if (pascal(rawInput)) {
    // unverified: VS Code may read the Claude-style nested form for its PascalCase events; add it alongside.
    const h = { hookEventName: "PreToolUse", permissionDecision: verdict.decision, permissionDecisionReason: verdict.reason };
    if (updated) h.updatedInput = updated;
    out.hookSpecificOutput = h;
  }
  return out;
}

// Hook wiring. unverified: .github/hooks/*.json shape, the bash and powershell keys, timeoutSec, and
// that the command runs from the repository root. A dedicated file, so it is always overwritten.
export function wiring({ hook }) {
  const command = hookCommand(hook, id);
  // The camelCase payload carries no event name, so each entry passes its own (--event).
  const entry = (event) => [{ type: "command", bash: `${command} --event ${event}`, powershell: `${command} --event ${event}`, timeoutSec: 5 }];
  const events = ["sessionStart", "userPromptSubmitted", "preToolUse", "subagentStart", "subagentStop"];
  const doc = { version: 1, hooks: Object.fromEntries(events.map((e) => [e, entry(e)])) };
  return [{ path: ".github/hooks/model-router.json", content: jsonFile(doc), command, needs: hook }];
}
