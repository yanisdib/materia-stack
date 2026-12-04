#!/usr/bin/env node
// Harness hook entry: stdin JSON in, hook JSON out. Always exits 0 and fails open.
// Usage: hook.mjs [--harness <id>] [--event <name>]. Without --harness the harness is detected from the
// input. --event names the event for payloads that carry none (Copilot).
import fs from "node:fs";
import { loadContext, handle } from "./lib/run.mjs";
import { adapters, detect } from "./lib/harness/index.mjs";

async function main() {
  const env = process.env;
  if (env.MODEL_ROUTER === "off") return;
  const input = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!input || typeof input !== "object") return;
  const at = process.argv.indexOf("--harness");
  const id = at >= 0 ? process.argv[at + 1] : detect(input);
  const adapter = id ? adapters[id] : null;
  const ev = process.argv.indexOf("--event");
  const eventHint = ev >= 0 ? (process.argv[ev + 1] ?? null) : null;
  if (!adapter) return;
  const ctx = loadContext(env);
  if (!ctx) return;
  const out = handle({ adapter, input, env, eventHint, ...ctx });
  if (out) process.stdout.write(JSON.stringify(out));
}

try {
  await main();
} catch {
  // fail open
}
process.exit(0);
