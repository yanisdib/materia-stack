// OpenCode adapter: .opencode/agents/<name>.md.
import { yamlStr, ours, webTools } from "./common.mjs";

export function permissionsFor(route) {
  const n = route.needs ?? {};
  const web = webTools(route);
  const allow = {
    read: !!n.read,
    glob: !!n.read,
    grep: !!n.read,
    edit: !!n.write,
    shell: !!n.shell,
    webfetch: !!n.web && web.includes("WebFetch"),
    websearch: !!n.web && web.includes("WebSearch"),
    subagent: false,
  };
  return Object.entries(allow).map(([action, ok]) => ({ action, resource: "*", effect: ok ? "allow" : "deny" }));
}

export default {
  id: "opencode",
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
    if (!ours("opencode")(resolved) || prompt == null) return [];
    const p = resolved.primary;
    const fm = ["---", `description: ${yamlStr(route.description)}`, "mode: subagent", `model: ${yamlStr(`${p.runtime_id}#${p.effort}`)}`, "permissions:"];
    for (const x of permissionsFor(route)) fm.push(`  - action: ${x.action}`, `    resource: "*"`, `    effect: ${x.effect}`);
    fm.push("---");
    return [{ path: `.opencode/agents/${name}.md`, content: `${fm.join("\n")}\n${prompt}` }];
  },
  warnings({ name, resolved }) {
    if (!ours("opencode")(resolved)) return [];
    return [`Route ${name}: effort variant #${resolved.primary.effort} must exist for this provider (unverified).`];
  },
};
