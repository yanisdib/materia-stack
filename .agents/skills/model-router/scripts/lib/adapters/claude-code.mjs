// Claude Code adapter: agents/<name>.md with YAML frontmatter.
import { noTools, yamlStr, CLAUDE_TOOLS as TOOLS, overrideOf } from "./common.mjs";
const AGENT_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

// tools_override narrows the derived list (web-extractor: WebFetch only). It never adds a tool (R13).
export function toolsFor(route) {
  if (route.tools_override) return overrideOf(route);
  return Object.keys(TOOLS).filter((k) => route.needs?.[k]).flatMap((k) => TOOLS[k]);
}

const ours = (resolved) => resolved?.primary?.harness === "claude-code";

export default {
  id: "claude-code",
  status: "stable",
  capabilities: {
    model_per_agent: true,
    effort_per_agent: true,
    tool_limits: true,
    read_only: true,
    web: true,
    subagents: true,
    native_fallback_list: false,
    native: true,
  },
  render({ route, name, resolved, prompt }) {
    if (!ours(resolved) || prompt == null) return [];
    const p = resolved.primary;
    const fm = ["---", `name: ${yamlStr(name)}`, `description: ${yamlStr(route.description)}`, `model: ${yamlStr(p.runtime_id)}`, `effort: ${yamlStr(p.effort)}`];
    if (route.max_turns != null) fm.push(`maxTurns: ${route.max_turns}`);
    // Claude Code cannot express zero tools (no tools key means all tools), so use the read set.
    const tools = noTools(route) ? TOOLS.read : toolsFor(route);
    if (tools.length) fm.push(`tools: ${tools.join(", ")}`);
    if (route.fresh_context) fm.push("omitClaudeMd: true");
    fm.push("---");
    return [{ path: `agents/${name}.md`, content: `${fm.join("\n")}\n${prompt}` }];
  },
  warnings({ route, name, resolved }) {
    if (!ours(resolved)) return [];
    const out = [];
    if (noTools(route)) out.push(`Route ${name}: Claude Code cannot express zero tools; rendered tools: Read, Grep, Glob. The prompt forbids using them.`);
    if (!AGENT_EFFORTS.includes(resolved.primary.effort)) out.push(`Route ${name}: effort ${resolved.primary.effort} is not a Claude Code agent effort (${AGENT_EFFORTS.join(", ")}).`);
    return out;
  },
};
