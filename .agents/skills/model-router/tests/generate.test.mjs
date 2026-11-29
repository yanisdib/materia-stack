import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "../scripts/lib/resolve.mjs";
import { planFiles, generate, resolvedRel } from "../scripts/lib/generate.mjs";
import { ADAPTERS } from "../scripts/lib/adapters/index.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = path.resolve(SK, "..", "..", "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const profile = readJson("profiles/default.json");
const resolved = resolve(catalog, routes, profile);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "router-gen-"));
const AGENTS = ["architect", "implementer", "reviewer", "scout", "web-analyst", "web-extractor", "web-researcher"];

const baseline = (name) => {
  try {
    return execFileSync("git", ["-C", REPO, "show", `f059041:agents/${name}.md`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
};

test("claude-code output is byte-equal to the baseline agents at f059041", (t) => {
  if (baseline("scout") === null) return t.skip("commit f059041 is not available");
  const files = planFiles({ routes, profile, resolved, skDir: SK });
  assert.deepEqual(files.map((f) => f.path).sort(), AGENTS.map((n) => `agents/${n}.md`));
  for (const f of files) assert.equal(f.content, baseline(path.basename(f.path, ".md")), f.path);
});

test("committed agents equal the generated files", () => {
  for (const f of planFiles({ routes, profile, resolved, skDir: SK, withResolved: true })) {
    assert.equal(fs.readFileSync(path.join(REPO, f.path), "utf8"), f.content, f.path);
  }
});

test("only routes whose primary harness matches get files; red-team gets none", () => {
  assert.equal(resolved.routes["red-team"].primary.harness, "dispatch");
  assert.ok(!planFiles({ routes, profile, resolved, skDir: SK }).some((f) => f.path.includes("red-team")));
  assert.deepEqual(ADAPTERS.dispatch.render({ resolved: resolved.routes.scout }), []);
  assert.deepEqual(ADAPTERS["claude-code"].render({ route: routes.routes.scout, name: "scout", resolved: resolved.routes["red-team"], prompt: "x" }), []);
  const ag = resolve(catalog, routes, readJson("profiles/examples/antigravity-openrouter.json"));
  const agFiles = planFiles({ routes, profile: {}, resolved: ag, skDir: SK });
  assert.ok(agFiles.length > 0 && agFiles.every((f) => f.path.startsWith(".agents/agents/")));
});

test("resolved.json is planned only for the default profile", () => {
  assert.ok(planFiles({ routes, profile, resolved, skDir: SK, withResolved: true }).some((f) => f.path === resolvedRel(SK)));
  assert.ok(!planFiles({ routes, profile, resolved, skDir: SK }).some((f) => f.path.endsWith("resolved.json")));
  assert.equal(resolvedRel(SK), path.join(".agents", "skills", "model-router", "resolved.json"));
});

test("generate writes into a root, and --check detects drift without writing", () => {
  const root = tmp();
  try {
    const args = { routes, profile, resolved, root, skDir: SK, isDefault: true };
    let r = generate({ ...args, check: true });
    assert.equal(r.drift.length, 8);
    assert.deepEqual(fs.readdirSync(root), []);

    generate(args);
    assert.deepEqual(generate({ ...args, check: true }).drift, []);

    const file = path.join(root, "agents", "implementer.md");
    const good = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, good.replace("maxTurns: 40", "maxTurns: 41"));
    r = generate({ ...args, check: true });
    assert.deepEqual(r.drift, [{ path: "agents/implementer.md", reason: "differs" }]);
    assert.match(fs.readFileSync(file, "utf8"), /maxTurns: 41/);

    fs.rmSync(file);
    assert.deepEqual(generate({ ...args, check: true }).drift, [{ path: "agents/implementer.md", reason: "missing" }]);
    generate(args);
    assert.equal(fs.readFileSync(file, "utf8"), good);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("CLI generate: writes, checks, and refuses unresolvable profiles", () => {
  const root = tmp();
  const cli = path.join(SK, "scripts", "router.mjs");
  const run = (...a) => spawnSync(process.execPath, [cli, "generate", "--root", root, ...a], { encoding: "utf8", env: { ...process.env, MODEL_ROUTER_PROFILE: "" } });
  try {
    assert.equal(run("--profile", path.join(SK, "profiles", "default.json")).status, 0);
    assert.equal(fs.readFileSync(path.join(root, "agents", "scout.md"), "utf8"), planFiles({ routes, profile, resolved, skDir: SK }).find((f) => f.path === "agents/scout.md").content);
    assert.equal(run("--check", "--profile", path.join(SK, "profiles", "default.json")).status, 0);
    fs.appendFileSync(path.join(root, "agents", "scout.md"), "drift\n");
    const bad = run("--check", "--profile", path.join(SK, "profiles", "default.json"));
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /DRIFT agents\/scout\.md/);
    const none = run("--profile", path.join(SK, "profiles", "examples", "antigravity-only.json"));
    assert.equal(none.status, 1);
    assert.match(none.stdout, /ERROR X0/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a non-default profile never writes resolved.json", () => {
  const root = tmp();
  const cli = path.join(SK, "scripts", "router.mjs");
  try {
    const r = spawnSync(process.execPath, [cli, "generate", "--root", root, "--profile", path.join(SK, "profiles", "examples", "copilot-pro.json")], { encoding: "utf8", env: { ...process.env, MODEL_ROUTER_PROFILE: "" } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(!fs.existsSync(path.join(root, resolvedRel(SK))));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
