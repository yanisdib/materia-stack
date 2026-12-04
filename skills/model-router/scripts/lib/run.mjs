// Shared pipeline for every harness entry: the command hook (scripts/hook.mjs) and the OpenCode
// plugin (scripts/opencode-plugin.mjs). Load the data, build the event, run the policy, render.
import path from "node:path";
import { loadAll, selectProfilePath, isDefaultProfile, readJson, SK_DIR } from "./load.mjs";
import { guard } from "./rules.mjs";
import { decide, loadState, saveState, logDecision, stateKey } from "./hook.mjs";

// {resolved, routes, catalog, profile} for the selected profile, or null when it does not resolve.
export function loadContext(env) {
  const profilePath = selectProfilePath({ env });
  const data = loadAll({ profilePath });
  const resolved = isDefaultProfile(profilePath)
    ? readJson(path.join(SK_DIR, "resolved.json"))
    : guard({ catalog: data.catalog, routes: data.routes, profile: data.profile, skDir: SK_DIR }).resolved;
  return resolved ? { resolved, routes: data.routes, catalog: data.catalog, profile: data.profile } : null;
}

// First non-empty string.
const pick = (...v) => v.find((x) => typeof x === "string" && x) ?? null;

// One hook call: raw harness input in, harness output (or null) out. Persists state and logs the
// verdict. The lead model falls back in this order: the adapter's value from the payload, the model
// recorded at session start, env MODEL_ROUTER_LEAD_MODEL, the profile's lead_model, then unknown (which
// the policy treats as lead_policy.unknown_lead_class).
// eventHint (from --event) names the event for payloads that carry none.
export function handle({ adapter, input, env, resolved, routes, catalog, profile, eventHint = null }) {
  const ev = adapter.parse(input, env, null, { event: eventHint });
  ev.harness = adapter.id;
  const key = stateKey(ev);
  const state = loadState(env, key);
  const before = JSON.stringify(state);
  ev.leadModel = pick(ev.leadModel, state.model, env.MODEL_ROUTER_LEAD_MODEL, profile?.lead_model);
  const verdict = decide({ ev, env, resolved, routes, catalog, state, adapter });
  if (JSON.stringify(state) !== before) saveState(env, key, state);
  logDecision(env, ev, verdict);
  return verdict && !verdict.silent ? adapter.render(verdict, ev, input) : null;
}
