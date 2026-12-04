import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "../scripts/lib/resolve.mjs";
import { generate } from "../scripts/lib/generate.mjs";
import { ADAPTERS, CAPABILITIES } from "../scripts/lib/adapters/index.mjs";
import { runChecks, checkRules, checkWiring, checkEnv, doctor } from "../scripts/lib/rules.mjs";
import { checkOnline, runOnline } from "../scripts/lib/online.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const profile = readJson("profiles/default.json");
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// Run all offline checks on mutated clones of the real data. root null skips wiring and drift.
const run = (mutate, prof = profile) => {
  const w = { c: clone(catalog), r: clone(routes), p: clone(prof) };
  mutate?.(w);
  return runChecks({ catalog: w.c, routes: w.r, profile: w.p, skDir: SK, root: null, env: {} });
};
const ids = (fs_) => fs_.map((f) => f.id);
const errorIds = (fs_) => fs_.filter((f) => f.level === "ERROR").map((f) => f.id);

test("default profile has zero errors and only A01 warnings", () => {
  const out = run();
  assert.deepEqual(errorIds(out), []);
  assert.deepEqual([...new Set(out.filter((f) => f.level === "WARN").map((f) => f.id))], ["A01"]);
});

// One mutation per rule id. Each must make the named id appear.
const MUTATIONS = {
  S01: ({ r }) => { delete r.routes.scout.purpose; },
  "S01 profile harness": ({ p }) => { p.backends[0].harness = "nope"; },
  "S01 catalog class": ({ c }) => { c.models["haiku-5.5"].class = "tiny"; },
  "S01 unknown family": ({ p }) => { p.prefer_families = ["nope"]; },
  "S01 route_prefs family": ({ p }) => { p.route_prefs = { scout: { prefer_families: ["nope"] } }; },
  "S01 prompt file": ({ r }) => { r.routes.scout.prompt = "prompts/missing.md"; },
  X01: ({ p }) => {
    p.pins = {};
    delete p.backends[0].models["haiku-5.5"];
    delete p.backends[1].models["deepseek-v4.1-flash"];
    delete p.backends[1].models["gpt-6-luna"];
  },
  X02: ({ p }) => { p.pins = {}; p.backends = [p.backends[0]]; },
  P02: ({ p }) => { p.pins.implementer = { primary: { model: "sonnet-5.5", effort: "low" }, fallbacks: [] }; },
  "R03 route": ({ r }) => { r.routes.scout.effort = "medium"; r.routes.scout.allowed_efforts = ["low"]; },
  "R03 pin": ({ p }) => { p.pins["red-team"].fallbacks[0].effort = "xhigh"; },
  R04: ({ c }) => { c.models["deepseek-v4.1-flash"].mandatory_reasoning = true; },
  R05: ({ r }) => { r.routes.implementer.allowed_efforts.push("low"); },
  R06: ({ r }) => { r.routes.implementer.allowed_efforts.push("xhigh"); },
  "R06 ladder": ({ r }) => { r.escalation.ladder[1].effort = "xhigh"; },
  "R06 cap": ({ c, p }) => {
    c.models["sonnet-5.5"].caps.write_effort_cap = "medium";
    p.pins.implementer = { primary: { model: "sonnet-5.5", effort: "high" }, fallbacks: [] };
  },
  R07: ({ r }) => { r.routes.architect.allowed_efforts.push("max"); },
  "R07 ladder": ({ r }) => { r.escalation.ladder[3].effort = "max"; },
  R08: ({ r }) => { r.routes.reviewer.needs.shell = true; },
  "R08 red-team independence": ({ r }) => { delete r.routes["red-team"].independence; },
  "R08 red-team needs": ({ r }) => { r.routes["red-team"].needs.web = true; },
  "R08 red-team schema": ({ r }) => { r.routes["red-team"].output_schema = "references/missing.json"; },
  R09: ({ r }) => { delete r.routes.scout.edit_limits; },
  "R09 limits": ({ r }) => { r.routes.scout.edit_limits.max_files = 5; },
  "R09 shell": ({ r }) => { r.routes.scout.needs.shell = true; },
  R10: ({ r }) => { r.escalation.ladder.pop(); },
  "R10 flagship early": ({ r }) => { r.escalation.ladder.splice(0, 2); r.escalation.ladder.forEach((s, i) => { s.step = i + 1; }); },
  "R10 decrease": ({ r }) => { r.escalation.ladder[1].effort = "low"; },
  R11: ({ r }) => { r.sensitive_paths = []; },
  R12: ({ p }) => {
    p.pins["web-extractor"] = { primary: { model: "gpt-6-luna", effort: "low" }, fallbacks: [{ model: "haiku-5.5", effort: "low" }] };
  },
  P01: ({ p }) => { p.runtime_ids_verified = false; },
};

for (const [name, mutate] of Object.entries(MUTATIONS)) {
  test(`mutation ${name}`, () => {
    const id = name.split(" ")[0];
    assert.ok(ids(run(mutate)).includes(id), `expected ${id}`);
  });
}

test("rule levels: R12 and P01 warn, the rest of the mutations error", () => {
  assert.equal(run(MUTATIONS.R12).find((f) => f.id === "R12").level, "WARN");
  assert.equal(run(MUTATIONS.P01).find((f) => f.id === "P01").level, "WARN");
  assert.ok(errorIds(run(MUTATIONS.R05)).includes("R05"));
});

test("R12 exempts routes with independence", () => {
  // The default profile pins red-team to a metered model and must not trigger R12.
  assert.ok(!ids(run()).includes("R12"));
});

test("S01 stops the run before resolution", () => {
  const out = run(({ p }) => { delete p.backends; });
  assert.ok(out.length > 0 && out.every((f) => f.id === "S01"));
});

test("R03, R04 and R08 also read the resolved output", () => {
  const resolved = resolve(catalog, routes, profile);
  const bad = clone(resolved);
  bad.routes.reviewer.fallbacks[0].effort = "none";
  bad.routes["red-team"].primary.family = "anthropic";
  const out = checkRules({ catalog, routes, profile, resolved: bad, skDir: SK });
  assert.ok(ids(out).includes("R03"));
  assert.ok(ids(out).includes("R04"));
  assert.ok(out.some((f) => f.id === "R08" && /author family/.test(f.message)));
});

test("X02 warns when a route keeps one family only after web checks", () => {
  const p = readJson("profiles/examples/antigravity-openrouter.json");
  const out = run(null, p);
  assert.deepEqual(errorIds(out), []);
  assert.ok(out.some((f) => f.id === "X02" && f.level === "WARN" && /web-analyst/.test(f.message)));
});

test("resolver warnings are unique per route", () => {
  for (const f of ["antigravity-openrouter", "chatgpt-codex", "opencode-mixed"]) {
    const out = resolve(catalog, routes, readJson(`profiles/examples/${f}.json`));
    for (const [name, r] of Object.entries(out.routes)) assert.equal(new Set(r.warnings).size, r.warnings.length, `${f} ${name}`);
  }
  const ag = resolve(catalog, routes, readJson("profiles/examples/antigravity-openrouter.json"));
  assert.equal(ag.routes["web-extractor"].warnings.filter((w) => /Web access/.test(w)).length, 1);
});

test("A01 comes from adapters and the capability table is single-sourced", () => {
  assert.ok(ids(run()).includes("A01"));
  const only = run(({ p }) => { p.pins = {}; p.backends = [p.backends[1]]; });
  assert.ok(only.some((f) => f.id === "A01" && /patch-return/.test(f.message)));
  const resolved = resolve(catalog, routes, profile);
  const bad = clone(resolved.routes.scout);
  bad.primary.effort = "none";
  assert.equal(ADAPTERS["claude-code"].warnings({ name: "scout", resolved: bad }).length, 1);
  assert.deepEqual(Object.keys(CAPABILITIES).sort(), ["antigravity", "claude-code", "codex", "copilot", "dispatch", "opencode"]);
  assert.equal(CAPABILITIES.dispatch.web, "unverified");
  assert.equal(CAPABILITIES["claude-code"], ADAPTERS["claude-code"].capabilities);
});

test("E01 env warning", () => {
  assert.deepEqual(checkEnv({}), []);
  for (const v of ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_EFFORT_LEVEL"]) {
    const out = checkEnv({ [v]: "x" });
    assert.equal(out.length, 1);
    assert.deepEqual([out[0].id, out[0].level], ["E01", "WARN"]);
  }
  const w = { c: catalog, r: routes, p: profile };
  const out = runChecks({ catalog: w.c, routes: w.r, profile: w.p, skDir: SK, root: null, env: { CLAUDE_CODE_EFFORT_LEVEL: "max" } });
  assert.ok(ids(out).includes("E01"));
});

// Wiring in a real temp repo with real symlinks.
function buildRepo() {
  const root = tmp("router-wiring-");
  const resolved = resolve(catalog, routes, profile);
  generate({ routes, profile, resolved, root, skDir: SK, isDefault: true });
  fs.mkdirSync(path.join(root, ".claude", "agents"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude", "skills"), { recursive: true });
  fs.mkdirSync(path.join(root, ".claude-plugin"));
  fs.writeFileSync(path.join(root, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "x", version: "0.1.0" }));
  for (const f of fs.readdirSync(path.join(root, "agents"))) fs.symlinkSync(`../../agents/${f}`, path.join(root, ".claude", "agents", f));
  fs.symlinkSync("../../skills/model-router", path.join(root, ".claude", "skills", "model-router"));
  return { root, resolved };
}

test("W02, W03 and W04 in a temp repo, and a clean repo passes every check", () => {
  const { root, resolved } = buildRepo();
  const wiring = () => checkWiring({ routes, resolved, root });
  const all = () => runChecks({ catalog, routes, profile, skDir: SK, root, env: {} }).filter((f) => f.level === "ERROR");
  try {
    assert.deepEqual(wiring(), []);
    assert.deepEqual(all(), []);

    const link = path.join(root, ".claude", "agents", "scout.md");
    fs.unlinkSync(link);
    assert.deepEqual(wiring().map((f) => f.id), ["W02"]);
    fs.writeFileSync(link, "copy");
    assert.match(wiring()[0].message, /not a symlink/);
    fs.unlinkSync(link);
    fs.symlinkSync("../../agents/reviewer.md", link);
    assert.match(wiring()[0].message, /does not resolve/);
    fs.unlinkSync(link);
    fs.symlinkSync("../../agents/nope.md", link);
    assert.match(wiring()[0].message, /missing or dangling/);
    fs.unlinkSync(link);
    fs.symlinkSync("../../agents/scout.md", link);
    assert.deepEqual(wiring(), []);

    const skill = path.join(root, ".claude", "skills", "model-router");
    fs.unlinkSync(skill);
    assert.ok(wiring().some((f) => f.id === "W02" && /model-router/.test(f.message)));
    fs.symlinkSync("../../skills/model-router", skill);

    const manifest = path.join(root, ".claude-plugin", "plugin.json");
    fs.writeFileSync(manifest, JSON.stringify({ version: "latest" }));
    assert.deepEqual(wiring().map((f) => f.id), ["W03"]);
    fs.writeFileSync(manifest, JSON.stringify({ version: "1.0.0", agents: ["./agents/none.md"] }));
    assert.deepEqual(wiring().map((f) => f.id), ["W03"]);
    fs.writeFileSync(manifest, "{");
    assert.deepEqual(wiring().map((f) => f.id), ["W03"]);
    fs.writeFileSync(manifest, JSON.stringify({ version: "0.1.0" }));

    const codex = path.join(root, ".codex-plugin", "plugin.json");
    const copilot = path.join(root, ".github", "plugin", "plugin.json");
    const agy = path.join(root, ".antigravity-plugin", "plugin.json");
    for (const f of [codex, copilot, agy]) fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.mkdirSync(path.join(root, "hooks"));
    fs.writeFileSync(path.join(root, "hooks", "codex.json"), "{}");
    fs.writeFileSync(path.join(root, "hooks", "copilot.json"), "{}");
    fs.writeFileSync(codex, JSON.stringify({ version: "0.1.0", extensions: { "com.openai": { hooks: "./hooks/codex.json" } } }));
    fs.writeFileSync(copilot, JSON.stringify({ version: "0.1.0", hooks: "./hooks/copilot.json" }));
    fs.writeFileSync(agy, JSON.stringify({ version: "0.1.0" }));
    assert.deepEqual(wiring(), []);
    fs.writeFileSync(agy, JSON.stringify({ version: "0.2.0" }));
    assert.match(wiring()[0].message, /differs from/);
    fs.writeFileSync(agy, JSON.stringify({ version: "0.1.0" }));
    fs.writeFileSync(copilot, JSON.stringify({ version: "0.1.0", hooks: "./hooks/none.json" }));
    assert.match(wiring()[0].message, /hooks path/);
    fs.writeFileSync(copilot, JSON.stringify({ version: "0.1.0", hooks: "./hooks/copilot.json" }));
    fs.writeFileSync(codex, JSON.stringify({ version: "0.1.0", extensions: { "com.openai": { hooks: "./hooks/none.json" } } }));
    assert.deepEqual(wiring().map((f) => f.id), ["W03"]);
    fs.writeFileSync(codex, "{");
    assert.deepEqual(wiring().map((f) => f.id), ["W03"]);
    for (const f of [codex, copilot, agy]) fs.rmSync(f);

    fs.writeFileSync(path.join(root, "agents", "stray.md"), "---\nname: stray\n---\n");
    assert.deepEqual(wiring().map((f) => [f.id, f.level]), [["W04", "WARN"]]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("G01 reports drift in a temp repo", () => {
  const { root } = buildRepo();
  const g01 = () => runChecks({ catalog, routes, profile, skDir: SK, root, env: {} }).filter((f) => f.id === "G01");
  try {
    assert.deepEqual(g01(), []);
    const file = path.join(root, "agents", "scout.md");
    const good = fs.readFileSync(file, "utf8");
    fs.writeFileSync(file, good.replace("model: haiku", "model: opus"));
    assert.equal(g01().length, 1);
    assert.match(g01()[0].message, /agents\/scout\.md/);
    fs.writeFileSync(file, good);
    fs.rmSync(path.join(root, "skills", "model-router", "resolved.json"));
    assert.match(g01()[0].message, /resolved\.json is missing/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// O01 against a local server.
function fixture() {
  const data = Object.values(catalog.models)
    .filter((m) => m.openrouter_slug)
    .map((m) => ({ id: m.openrouter_slug, created: 0, reasoning: { supported_efforts: m.supported_efforts, mandatory: m.mandatory_reasoning, default_effort: m.default_effort } }));
  const by = (slug) => data.find((m) => m.id === slug);
  by("google/gemini-4-argon").id = "google/gemini-4-argon-v2";
  by("openai/gpt-6-luna").reasoning.supported_efforts = ["low"];
  by("openai/gpt-6.2-sol").reasoning.default_effort = "high";
  by("openai/gpt-6.2-astra").reasoning.mandatory = false;
  data.push({ id: "openai/gpt-7-new", created: Date.parse("2026-12-01") / 1000 });
  return { data };
}

const serve = async (body) => {
  const server = http.createServer((_, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(body)); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, url: `http://127.0.0.1:${server.address().port}/models` };
};

test("O01 compares slugs, efforts, default effort and mandatory against a local server", async () => {
  const { server, url } = await serve(fixture());
  try {
    const res = await fetch(url);
    const out = checkOnline(catalog, await res.json());
    assert.ok(out.some((f) => f.level === "ERROR" && f.id === "O01" && f.message.includes("google/gemini-4-argon")));
    assert.ok(out.some((f) => f.level === "WARN" && f.message.includes("gpt-6-luna") && f.message.includes("supported_efforts")));
    assert.ok(out.some((f) => f.level === "WARN" && f.message.includes("gpt-6.2-sol") && f.message.includes("default_effort")));
    assert.ok(out.some((f) => f.level === "WARN" && f.message.includes("gpt-6.2-astra") && f.message.includes("mandatory")));
    assert.ok(out.some((f) => f.level === "WARN" && f.message.includes("may include unrelated models") && f.message.includes("openai/gpt-7-new")));
    assert.ok(!out.some((f) => f.message.includes("haiku-5.5")));

    const full = await doctor({ online: true, env: { ROUTER_MODELS_URL: url } });
    assert.ok(full.errors >= 1);
    assert.ok(full.findings.some((f) => f.level === "INFO" && /Copilot, Codex, Antigravity model lists not checked online/.test(f.message)));
  } finally {
    server.close();
  }
});

test("O01 fetch failure is a warning, not an error", async () => {
  const { server, url } = await serve({});
  await new Promise((r) => server.close(r));
  const out = await runOnline(catalog, { ROUTER_MODELS_URL: url });
  assert.deepEqual(out.map((f) => f.level), ["WARN", "INFO"]);
  assert.match(out[0].message, /online check failed/);
});

test("CLI doctor exits 0 on the default profile and 1 on antigravity-only", () => {
  const env = { ...process.env };
  for (const v of ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_EFFORT_LEVEL", "MODEL_ROUTER_PROFILE"]) delete env[v];
  const cli = path.join(SK, "scripts", "router.mjs");
  const ok = spawnSync(process.execPath, [cli, "doctor", "--profile", path.join(SK, "profiles", "default.json")], { env, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /0 errors/);
  const bad = spawnSync(process.execPath, [cli, "doctor", "--profile", path.join(SK, "profiles", "examples", "antigravity-only.json")], { env, encoding: "utf8" });
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /ERROR X02/);
  assert.match(bad.stdout, /Add a backend/);
});
