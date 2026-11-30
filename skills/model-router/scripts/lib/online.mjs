// O01: compare catalog facts with the live OpenRouter model list. Network only on request.
const DEFAULT_URL = "https://openrouter.ai/api/v1/models";
const INFO = "Copilot, Codex, Antigravity model lists not checked online (no public endpoint used)";

const f = (level, message) => ({ level, id: "O01", message });
const same = (a, b) => JSON.stringify([...(a ?? [])].sort()) === JSON.stringify([...(b ?? [])].sort());

// Pure comparison. modelsJson is the parsed API body: { data: [{ id, created, reasoning }] }.
export function checkOnline(catalog, modelsJson) {
  const out = [];
  const list = Array.isArray(modelsJson?.data) ? modelsJson.data : [];
  const byId = new Map(list.map((m) => [m.id, m]));
  const verified = Date.parse(catalog.verified) / 1000;
  const prefixes = new Set();
  for (const [key, m] of Object.entries(catalog.models)) {
    if (!m.openrouter_slug) continue;
    prefixes.add(m.openrouter_slug.split("/")[0]);
    const live = byId.get(m.openrouter_slug);
    if (!live) {
      out.push(f("ERROR", `${key}: slug ${m.openrouter_slug} not found`));
      continue;
    }
    const r = live.reasoning;
    if (!r) continue;
    if (r.supported_efforts && !same(r.supported_efforts, m.supported_efforts)) out.push(f("WARN", `${key}: supported_efforts differ from the live list`));
    if (typeof r.mandatory === "boolean" && r.mandatory !== m.mandatory_reasoning) out.push(f("WARN", `${key}: mandatory differs from the live list`));
    if (r.default_effort && r.default_effort !== m.default_effort) out.push(f("WARN", `${key}: default_effort differs from the live list`));
  }
  const known = new Set(Object.values(catalog.models).map((m) => m.openrouter_slug));
  for (const prefix of prefixes) {
    const fresh = list.filter((m) => m.id.startsWith(`${prefix}/`) && !known.has(m.id) && m.created > verified).map((m) => m.id);
    if (fresh.length) out.push(f("WARN", `newer ${prefix} models since ${catalog.verified} (may include unrelated models): ${fresh.slice(0, 5).join(", ")}`));
  }
  return out;
}

// Fetch then compare. A fetch failure is a WARN, never an error.
export async function runOnline(catalog, env = process.env) {
  const out = [];
  try {
    const res = await fetch(env.ROUTER_MODELS_URL || DEFAULT_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    out.push(...checkOnline(catalog, await res.json()));
  } catch (e) {
    out.push(f("WARN", `online check failed: ${e.message}`));
  }
  out.push({ level: "INFO", id: "O01", message: INFO });
  return out;
}
