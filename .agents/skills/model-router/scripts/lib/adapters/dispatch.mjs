// Dispatch adapter: no files. The harness reads resolved.json and follows the
// dispatch contract in references/harnesses.md (OpenRouter-style API calls).
export default {
  id: "dispatch",
  status: "stable",
  capabilities: {
    model_per_agent: false,
    effort_per_agent: false,
    tool_limits: false,
    read_only: false,
    web: "unverified",
    subagents: false,
    native_fallback_list: true,
    native: false,
  },
  render() {
    return [];
  },
  warnings({ name, resolved }) {
    const p = resolved?.primary;
    if (p?.harness !== "dispatch" || p.mode !== "patch-return") return [];
    return [`Route ${name} runs first on dispatch in patch-return mode: the harness must apply returned diffs and enforce edit limits.`];
  },
};
