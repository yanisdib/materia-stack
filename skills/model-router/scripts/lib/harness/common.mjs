// Helpers shared by the hook adapters. Defensive by design: none of these throw, because the hook
// payloads of most harnesses are documented but not recorded (see references/harnesses.md section 7).

export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// First non-empty string among the values, else null.
export const first = (...vals) => vals.find((v) => typeof v === "string" && v) ?? null;

// An object, or the object inside a JSON string, else {}.
export function objOf(v) {
  if (isObj(v)) return v;
  if (typeof v === "string") {
    try {
      const p = JSON.parse(v);
      return isObj(p) ? p : {};
    } catch {
      return {};
    }
  }
  return {};
}

// Argument spellings seen or plausible for the target agent and the edited file.
// unverified: which of these each harness really uses; the first present string key wins.
export const AGENT_KEYS = ["agent_type", "subagent_type", "agent", "agent_name", "subagent", "subagentName", "subagent_name", "agentName", "role", "name"];
export const FILE_KEYS = ["file_path", "filePath", "path", "notebook_path", "absolutePath", "AbsolutePath", "TargetFile", "targetFile", "file"];

const keyIn = (obj, keys) => keys.find((k) => typeof obj[k] === "string" && obj[k]);

// First file named by an apply_patch style patch text. unverified: the patch grammar and which
// argument carries it (input, patch, command).
function patchFile(ti) {
  for (const k of ["input", "patch", "command", "diff"]) {
    const v = Array.isArray(ti[k]) ? ti[k].filter((x) => typeof x === "string").join("\n") : ti[k];
    if (typeof v !== "string") continue;
    const m = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/m.exec(v);
    if (m) return m[1].trim();
  }
  return null;
}

// Raw tool input -> canonical args. The agent key is renamed to agent_type for agent tools only; the
// file key to file_path; every other key is kept.
export function canonicalArgs(ti, tool = null) {
  const args = {};
  const agentKey = tool === "agent" ? keyIn(ti, AGENT_KEYS) : null;
  const fileKey = keyIn(ti, FILE_KEYS);
  for (const [k, v] of Object.entries(ti)) if (k !== agentKey && k !== fileKey) args[k] = v;
  if (agentKey) args.agent_type = ti[agentKey];
  if (fileKey) args.file_path = ti[fileKey];
  else if (tool === "edit") {
    const f = patchFile(ti);
    if (f) args.file_path = f;
  }
  return args;
}

// Keys of canonical args that differ from the canonical form of the raw tool input, under the
// harness's own key names. Used for argument rewrites.
export function changedArgs(args, raw, tool = null) {
  const base = canonicalArgs(raw, tool);
  const agentKey = keyIn(raw, AGENT_KEYS) ?? "agent_type";
  const fileKey = keyIn(raw, FILE_KEYS) ?? "file_path";
  const out = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    if (JSON.stringify(v) === JSON.stringify(base[k])) continue;
    out[k === "agent_type" ? agentKey : k === "file_path" ? fileKey : k] = v;
  }
  return out;
}

// Lookup by exact name, then lower case.
export const toolOf = (map, raw) => (raw ? (map[raw] ?? map[String(raw).toLowerCase()] ?? null) : null);

// `node <hook> --harness <id>`, quoting the path when it holds whitespace.
export const hookCommand = (hook, id) => `node ${/\s/.test(hook) ? JSON.stringify(hook) : hook} --harness ${id}`;

export const jsonFile = (doc) => `${JSON.stringify(doc, null, 2)}\n`;
