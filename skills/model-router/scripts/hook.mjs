#!/usr/bin/env node
// Claude Code hook entry: stdin JSON in, hook JSON out. Always exits 0 and fails open.
import fs from "node:fs";
import { loadAll, selectProfilePath, isDefaultProfile, readJson, SK_DIR } from "./lib/load.mjs";
import { guard } from "./lib/rules.mjs";
import { decide, loadState, saveState, modelFromTranscript, logDecision } from "./lib/hook.mjs";
import path from "node:path";

async function main() {
  const env = process.env;
  if (env.MODEL_ROUTER === "off") return;
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!input || typeof input !== "object") return;
  const profilePath = selectProfilePath({ env });
  const data = loadAll({ profilePath });
  const resolved = isDefaultProfile(profilePath)
    ? readJson(path.join(SK_DIR, "resolved.json"))
    : guard({ catalog: data.catalog, routes: data.routes, profile: data.profile, skDir: SK_DIR }).resolved;
  if (!resolved) return;
  const state = loadState(env, input.session_id);
  const before = JSON.stringify(state);
  const leadModel = modelFromTranscript(input.transcript_path) ?? state.model ?? null;
  const out = decide({ input, env, resolved, routes: data.routes, catalog: data.catalog, state, leadModel });
  if (JSON.stringify(state) !== before) saveState(env, input.session_id, state);
  logDecision(env, input, out, leadModel);
  if (out) process.stdout.write(JSON.stringify(out));
}

try {
  await main();
} catch {
  // fail open
}
process.exit(0);
