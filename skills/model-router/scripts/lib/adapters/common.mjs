// Helpers shared by the adapters.

// Claude Code tool names implied by each need. Overrides may only narrow this set.
export const CLAUDE_TOOLS = {
  read: ["Read", "Grep", "Glob"],
  write: ["Edit", "Write"],
  shell: ["Bash"],
  web: ["WebSearch", "WebFetch"],
};
export const WRITE_TOOLS = [...CLAUDE_TOOLS.write, ...CLAUDE_TOOLS.shell];
export const impliedTools = (route) => Object.keys(CLAUDE_TOOLS).filter((k) => route.needs?.[k]).flatMap((k) => CLAUDE_TOOLS[k]);

// tools_override clamped to what the route's needs imply (rule R13 reports the excess).
export const overrideOf = (route) => (Array.isArray(route.tools_override) ? route.tools_override.filter((t) => impliedTools(route).includes(t)) : null);

// YAML scalar. Plain only when it matches a conservative safe pattern: starts with a letter or digit,
// then letters, digits, spaces and ._/@+-, with no trailing space. ": " and " #" cannot occur in it.
// Reserved scalars and numbers are always quoted. The JSON double-quoted form is valid YAML.
// flow=true is for items of a flow list, where "," is a separator and is quoted too.
const SAFE = /^[A-Za-z0-9](?:[A-Za-z0-9 ._\/@+,-]*[A-Za-z0-9._\/@+,-])?$/;
const RESERVED = /^(?:y|n|yes|no|on|off|true|false|null)$/i;
export function yamlStr(s, flow = false) {
  const v = String(s);
  const plain = SAFE.test(v) && !RESERVED.test(v) && !(flow && v.includes(",")) && !(/^\d/.test(v) && !/\s/.test(v));
  return plain ? v : JSON.stringify(v);
}
export const yamlList = (items) => `[${items.map((s) => yamlStr(s, true)).join(", ")}]`;

export const ours = (id) => (resolved) => resolved?.primary?.harness === id;

// Route tools_override (Claude tool names) narrows web access to the named tools.
export const webTools = (route) => (route.tools_override ? overrideOf(route).filter((t) => /^Web/.test(t)) : ["WebFetch", "WebSearch"]);

export const hasHarness = (profile, id) => (profile?.backends ?? []).some((b) => b.harness === id);

// Routes that need no capability at all (red-team): the agent should hold zero tools.
export const noTools = (route) => !!route && !Object.values(route.needs ?? {}).some(Boolean);
