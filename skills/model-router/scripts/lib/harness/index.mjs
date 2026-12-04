// Harness adapter registry. Each adapter exports {id, caps, toolMap, parse, render, agentCall} and
// optionally {genericAgents, wiring}.
//   caps.ask: can prompt the user. caps.rewriteArgs: can replace tool input. caps.setsAgentModel: the
//   sub-agent model is a tool argument. caps.modelInPayload: payloads carry the session model.
//   caps.preToolTools (optional Set of canonical tools): the tools that reach pre-tool hooks; absent
//   means all. caps.promptEvent (optional, default true): a per-prompt event exists.
import * as claudeCode from "./claude-code.mjs";
import * as codex from "./codex.mjs";
import * as copilot from "./copilot.mjs";
import * as antigravity from "./antigravity.mjs";
import * as opencode from "./opencode.mjs";

export const adapters = {
  [claudeCode.id]: claudeCode,
  [codex.id]: codex,
  [copilot.id]: copilot,
  [antigravity.id]: antigravity,
  [opencode.id]: opencode,
};

const str = (v) => typeof v === "string" && v !== "";
const COPILOT_EVENTS = /^(sessionStart|userPromptSubmitted|preToolUse|postToolUse|subagentStart|subagentStop)$/;

// Ordered detection predicates over the raw hook input, most specific first. First match wins. Wiring
// always passes --harness explicitly; detection is the fallback for shared plugin hooks files.
// OpenCode is an in-process plugin and is never detected.
export const detectors = [
  {
    id: copilot.id,
    // VS Code: PascalCase event name under hookEventName, with a session or tool field. Before Antigravity,
    // which shares the camelCase key. unverified.
    test: (i) => str(i.hookEventName) && /^[A-Z]/.test(i.hookEventName) && (str(i.sessionId) || str(i.tool_name) || str(i.toolName)),
  },
  {
    id: antigravity.id,
    // unverified: conversationId and toolCall.
    test: (i) => str(i.conversationId) || (i.toolCall !== null && typeof i.toolCall === "object"),
  },
  {
    id: copilot.id,
    // camelCase keys, or a camelCase event name under `event`. unverified: toolName, toolArgs, sessionId.
    test: (i) => str(i.toolName) || i.toolArgs !== undefined || str(i.sessionId) || (str(i.event) && COPILOT_EVENTS.test(i.event)),
  },
  {
    id: codex.id,
    // snake_case like Claude, with turn_id, or a model on an event other than SessionStart (Claude only
    // sends it there). unverified: turn_id and model on every event.
    test: (i) => str(i.hook_event_name) && (str(i.turn_id) || (str(i.model) && i.hook_event_name !== "SessionStart")),
  },
  {
    id: claudeCode.id,
    // Claude: snake_case keys, PascalCase hook_event_name, and a tool_input, transcript_path or session_id.
    test: (i) =>
      typeof i?.hook_event_name === "string" &&
      (i.tool_input !== undefined || typeof i.transcript_path === "string" || typeof i.session_id === "string"),
  },
];

// Adapter id for a raw hook input, or null when unknown.
export function detect(input) {
  if (!input || typeof input !== "object") return null;
  try {
    return detectors.find((d) => d.test(input))?.id ?? null;
  } catch {
    return null;
  }
}
