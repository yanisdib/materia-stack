// Antigravity adapter: .agents/agents/<name>.md (Google AI Pro/Ultra). Web is not supported.
import { yamlStr, yamlList, ours } from "./common.mjs";

export const MODELS = ["flash", "pro"];

export function toolsFor(route) {
  const n = route.needs ?? {};
  const out = [];
  if (n.read) out.push("view_file", "grep_search");
  if (n.write) out.push("replace_file_content");
  if (n.shell) out.push("run_command");
  return out;
}

// Errors for the doctor (A02): the runtime id must be flash or pro.
function validate({ name, resolved }) {
  if (!ours("antigravity")(resolved) || MODELS.includes(resolved.primary.runtime_id)) return [];
  return [`Route ${name}: Antigravity runtime id ${JSON.stringify(resolved.primary.runtime_id)} must be one of ${MODELS.join(", ")}.`];
}

export default {
  id: "antigravity",
  status: "stable",
  capabilities: {
    model_per_agent: true,
    effort_per_agent: false,
    tool_limits: true,
    read_only: true,
    web: false,
    subagents: true,
    native_fallback_list: false,
    native: true,
  },
  validate,
  render({ route, name, resolved, prompt }) {
    if (!ours("antigravity")(resolved) || prompt == null) return [];
    const [err] = validate({ name, resolved });
    if (err) throw new Error(err);
    const fm = [
      "---",
      `name: ${yamlStr(name)}`,
      `description: ${yamlStr(route.description)}`,
      `model: ${yamlStr(resolved.primary.runtime_id)}`,
      `tools: ${yamlList(toolsFor(route))}`,
      `commandExecutionPolicy: ${route.needs?.shell ? "sandbox" : "off"}`,
      "---",
    ];
    return [{ path: `.agents/agents/${name}.md`, content: `${fm.join("\n")}\n${prompt}` }];
  },
  warnings({ name, resolved }) {
    if (!ours("antigravity")(resolved)) return [];
    return [`Route ${name}: effort not enforceable per agent.`];
  },
};
