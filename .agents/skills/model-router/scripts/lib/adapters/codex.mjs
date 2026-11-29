// Codex adapter (experimental): .codex/agents/<name>.toml.
import { ours, noTools } from "./common.mjs";

// TOML basic string. JSON escapes are valid TOML except raw DEL.
const basic = (s) => JSON.stringify(String(s)).replace(/\x7f/g, "\\u007f");

// TOML multiline basic string body. Backslashes and control characters (except newline and tab) are
// escaped. In every run of quotes, all quotes are escaped when the run has three or more or ends the text,
// so no run of three quotes and no closing delimiter is formed early. Shorter runs stay raw.
export function multiline(text) {
  const esc = text
    .replace(/\\/g, "\\\\")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, (c) => (c === "\r" ? "\\r" : `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`))
    .replace(/"+/g, (run, at, whole) => (run.length >= 3 || at + run.length === whole.length ? run.replace(/"/g, '\\"') : run));
  return `"""\n${esc}"""`;
}

export default {
  id: "codex",
  status: "experimental",
  capabilities: {
    model_per_agent: true,
    effort_per_agent: true,
    tool_limits: false,
    read_only: false,
    web: true,
    subagents: true,
    native_fallback_list: false,
    native: true,
  },
  render({ route, name, resolved, prompt }) {
    if (!ours("codex")(resolved) || prompt == null) return [];
    const p = resolved.primary;
    const lines = [
      `name = ${basic(name)}`,
      `description = ${basic(route.description)}`,
      `developer_instructions = ${multiline(prompt)}`,
      `model = ${basic(p.runtime_id)}`,
      `model_reasoning_effort = ${basic(p.effort)}`,
    ];
    return [{ path: `.codex/agents/${name}.toml`, content: `${lines.join("\n")}\n` }];
  },
  harnessWarnings() {
    return ["project-level [agents] support in Codex is unverified."];
  },
  warnings({ route, name, resolved }) {
    if (!ours("codex")(resolved)) return [];
    const out = [];
    if (route.read_only || route.needs?.write === false) {
      out.push(`Route ${name}: read-only and tool limits are instruction-level only; run the session with sandbox_mode = read-only (sandbox_mode cannot be set per role).`);
    }
    if (noTools(route)) out.push(`Route ${name}: Codex cannot limit an agent to no tools; the no-tools rule is instruction-level only.`);
    return out;
  },
};
