// Adapter registry and the single capability table.
// Add an adapter: create adapters/<id>.mjs with a default export, then add its id to IDS.
// The resolver reads only CAPABILITIES[harness].native and .web:
//   native: the harness can run an agent with edit and shell tools.
//   web: true, false, or "unverified".
const IDS = ["claude-code", "copilot", "codex", "opencode", "antigravity", "dispatch"];

export const ADAPTERS = {};
for (const id of IDS) {
  const adapter = (await import(`./${id}.mjs`)).default;
  if (adapter.id !== id) throw new Error(`adapter ${id} declares id ${adapter.id}`);
  ADAPTERS[id] = adapter;
}

export const CAPABILITIES = {
  ...Object.fromEntries(Object.values(ADAPTERS).map((a) => [a.id, a.capabilities])),
};

export const HARNESSES = Object.keys(CAPABILITIES);
