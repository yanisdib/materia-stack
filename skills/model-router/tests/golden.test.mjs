// Golden fixtures: generate output per example profile, byte-compared with tests/fixtures/<profile>/.
// Regenerate explicitly with: UPDATE_FIXTURES=1 node --test tests/golden.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolve } from "../scripts/lib/resolve.mjs";
import { generate } from "../scripts/lib/generate.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const PROFILES = ["copilot-pro", "chatgpt-codex", "antigravity-openrouter", "opencode-mixed"];

const listFiles = (dir, base = dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.isSymbolicLink()).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))])).sort();

for (const name of PROFILES) {
  test(`golden output for ${name}`, () => {
    const profile = readJson(`profiles/examples/${name}.json`);
    const resolved = resolve(catalog, routes, profile);
    assert.deepEqual(resolved.errors, []);
    const fixture = path.join(SK, "tests", "fixtures", name);
    const out = fs.mkdtempSync(path.join(os.tmpdir(), "router-golden-"));
    try {
      // The wiring commands hold the skill path relative to the root. A symlink at skills/model-router
      // keeps the fixtures independent of where this checkout lives.
      fs.mkdirSync(path.join(out, "skills"));
      const skill = path.join(out, "skills", "model-router");
      fs.symlinkSync(SK, skill);
      generate({ routes, profile, resolved, root: out, skDir: skill });
      if (process.env.UPDATE_FIXTURES === "1") {
        fs.rmSync(fixture, { recursive: true, force: true });
        fs.cpSync(out, fixture, { recursive: true });
        fs.rmSync(path.join(fixture, "skills"), { recursive: true, force: true }); // the symlink, not output
      }
      const got = listFiles(out);
      assert.ok(got.length > 0);
      assert.deepEqual(listFiles(fixture), got);
      for (const f of got) assert.equal(fs.readFileSync(path.join(out, f), "utf8"), fs.readFileSync(path.join(fixture, f), "utf8"), f);
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  });
}
