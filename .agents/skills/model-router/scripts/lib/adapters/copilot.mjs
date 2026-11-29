// Copilot adapter: .github/agents/<name>.agent.md (VS Code stable, Copilot CLI experimental).
import { yamlStr, yamlList, ours, webTools, hasHarness } from "./common.mjs";

export function toolsFor(route) {
  const n = route.needs ?? {};
  const out = [];
  if (n.read) out.push("read", "search");
  if (n.write) out.push("edit");
  if (n.shell) out.push("execute");
  if (n.web && webTools(route).length) out.push("web");
  return out;
}

// Primary runtime id, then fallbacks that live on a copilot backend (deduplicated).
export function modelList(resolved) {
  const ids = [resolved.primary.runtime_id, ...resolved.fallbacks.filter((f) => f.harness === "copilot").map((f) => f.runtime_id)];
  return [...new Set(ids)];
}

export default {
  id: "copilot",
  status: "stable",
  capabilities: {
    model_per_agent: true,
    effort_per_agent: true,
    tool_limits: true,
    read_only: true,
    web: true,
    subagents: true,
    native_fallback_list: true,
    native: true,
  },
  render({ route, name, resolved, prompt }) {
    if (!ours("copilot")(resolved) || prompt == null) return [];
    const fm = [
      "---",
      `name: ${yamlStr(name)}`,
      `description: ${yamlStr(route.description)}`,
      `model: ${yamlList(modelList(resolved))}`,
      `reasoning-effort: ${yamlStr(resolved.primary.effort)}`,
      `tools: ${yamlList(toolsFor(route))}`,
      "agents: []",
      "---",
    ];
    return [{ path: `.github/agents/${name}.agent.md`, content: `${fm.join("\n")}\n${prompt}` }];
  },
  warnings({ route, name, resolved }) {
    if (!ours("copilot")(resolved) || !route?.needs?.web || !route.tools_override) return [];
    // Copilot has one web tool; a narrower tools_override (fetch-only) cannot be expressed.
    if (webTools(route).length >= 2) return [];
    return [`Route ${name}: tools_override limits web to ${webTools(route).join(", ") || "nothing"}, but Copilot only has a single web tool; the limit is instruction-level only.`];
  },
  harnessWarnings({ profile }) {
    const out = [
      "Copilot CLI support for the model list, reasoning-effort and tools fields is unverified (VS Code is the stable target).",
      "the github.com Copilot cloud agent ignores the model field and is unsupported.",
    ];
    if (hasHarness(profile, "claude-code")) out.push("VS Code also reads .claude/agents; Claude-format agents may load in Copilot.");
    return out;
  },
};
