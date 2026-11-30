import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolve, clampEffort } from "../scripts/lib/resolve.mjs";
import { selectProfilePath } from "../scripts/lib/load.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const profile = readJson("profiles/default.json");
const clone = (o) => JSON.parse(JSON.stringify(o));

const short = (e) => `${e.model}@${e.effort}${e.mode === "patch-return" ? " patch-return" : ""}`;
const line = (r) => [short(r.primary), ...r.fallbacks.map(short)];

// Section 6 table. Dispatch fallbacks of write routes are patch-return by rule.
const TABLE = {
  scout: ["haiku-5.5@low", "deepseek-v4.1-flash@none patch-return"],
  "web-extractor": ["haiku-5.5@low", "gpt-6-luna@low"],
  "web-researcher": ["haiku-5.5@medium", "gpt-6-luna@medium"],
  "web-analyst": ["sonnet-5.5@medium", "gpt-6.2-sol@medium"],
  implementer: ["sonnet-5.5@medium", "gpt-6.2-sol@medium patch-return"],
  reviewer: ["sonnet-5.5@high", "gpt-6.2-sol@high"],
  architect: ["opus-5.5@high", "gpt-6.2-astra@high", "gemini-4-argon@high"],
  "red-team": ["gpt-6.2-astra@high", "gemini-4-argon@high"],
};

test("default profile equals the section 6 table", () => {
  const out = resolve(catalog, routes, profile);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(Object.keys(out.routes), Object.keys(TABLE));
  for (const [name, expected] of Object.entries(TABLE)) assert.deepEqual(line(out.routes[name]), expected, name);
  assert.equal(out.routes["red-team"].primary.mode, "text");
  assert.equal(out.routes.architect.primary.runtime_id, "opus");
});

test("committed resolved.json matches the default profile", () => {
  const text = fs.readFileSync(path.join(SK, "resolved.json"), "utf8");
  assert.equal(text, JSON.stringify(resolve(catalog, routes, profile), null, 2) + "\n");
});

test("example profiles resolve as documented", () => {
  const dir = path.join(SK, "profiles/examples");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  assert.deepEqual(files, ["antigravity-only.json", "antigravity-openrouter.json", "chatgpt-codex.json", "copilot-pro.json", "opencode-mixed.json"]);
  for (const f of files) {
    const p = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    assert.equal(p.runtime_ids_verified, false, f);
    const out = resolve(catalog, routes, p);
    if (f === "antigravity-only.json") {
      const x02 = out.errors.filter((e) => e.code === "X02");
      assert.ok(x02.length > 0);
      for (const e of x02) assert.match(e.hint, /Add a backend \(e\.g\. OpenRouter or Copilot\)/);
    } else {
      assert.deepEqual(out.errors, [], f);
    }
  }
  const ag = resolve(catalog, routes, JSON.parse(fs.readFileSync(path.join(dir, "antigravity-openrouter.json"), "utf8")));
  for (const r of ["web-extractor", "web-researcher", "web-analyst"]) {
    for (const e of [ag.routes[r].primary, ...ag.routes[r].fallbacks]) assert.equal(e.backend, "openrouter", r);
  }
});

// Small synthetic world for unit tests.
const mk = (over = {}) => ({
  family: "a", class: "mid", usd_per_m: { in: 1, out: 1 }, context: 1, supported_efforts: ["low", "medium", "high"], mandatory_reasoning: false, ...over,
});
const world = (models, backends, routeOver = {}, extra = {}) => {
  const cat = { version: 1, effort_order: catalog.effort_order, models };
  const route = { class: "mid", effort: "medium", allowed_efforts: ["low", "medium", "high"], needs: { read: true, write: false, shell: false, web: false }, ...routeOver };
  const rts = { version: 2, billing_order_default: ["allowance", "credits", "metered"], routes: { r: route }, escalation: { route: "r", ladder: [{ step: 1, action: "stop_and_report" }], escalated_fallbacks_from: "r" } };
  const prof = { version: 1, name: "t", backends, ...extra };
  return { cat, rts, prof, route };
};
const be = (id, billing, models, harness = "claude-code") => ({ id, harness, billing, models: Object.fromEntries(models.map((m) => [m, m])) });

test("effort clamps to the nearest lower, then higher, supported allowed effort", () => {
  const route = { effort: "medium", allowed_efforts: ["low", "medium", "high"], needs: {} };
  assert.equal(clampEffort(catalog, route, mk({ supported_efforts: ["low", "high"] })), "low");
  assert.equal(clampEffort(catalog, route, mk({ supported_efforts: ["high"] })), "high");
  assert.equal(clampEffort(catalog, route, mk({ supported_efforts: ["max"] })), null);
  assert.equal(clampEffort(catalog, { ...route, effort: "high", allowed_efforts: ["medium", "high"] }, mk({ supported_efforts: ["low", "medium"] })), "medium");
});

test("never none on a mandatory reasoning model", () => {
  const route = { effort: "none", allowed_efforts: ["none", "low"], needs: {} };
  assert.equal(clampEffort(catalog, route, mk({ mandatory_reasoning: true, supported_efforts: ["none", "low"] })), "low");
  assert.equal(clampEffort(catalog, route, mk({ mandatory_reasoning: true, supported_efforts: ["none"] })), null);
  assert.equal(clampEffort(catalog, route, mk({ supported_efforts: ["none", "low"] })), "none");
});

test("write effort cap is honored on write routes", () => {
  const route = { effort: "high", allowed_efforts: ["medium", "high"], needs: { write: true } };
  const model = mk({ supported_efforts: ["medium", "high"], caps: { write_effort_cap: "medium" } });
  assert.equal(clampEffort(catalog, route, model), "medium");
});

test("sort puts billing before price", () => {
  const { cat, rts, prof } = world(
    { cheap: mk({ family: "a", usd_per_m: { in: 0.1, out: 0.1 } }), dear: mk({ family: "b", usd_per_m: { in: 9, out: 9 } }), mid: mk({ family: "c", usd_per_m: { in: 3, out: 3 } }) },
    [be("m", "metered", ["cheap"], "dispatch"), be("al", "allowance", ["dear"]), be("cr", "credits", ["mid"])],
  );
  const r = resolve(cat, rts, prof).routes.r;
  assert.deepEqual([r.primary.model, ...r.fallbacks.map((f) => f.model)], ["dear", "mid", "cheap"]);
});

test("price breaks billing ties, then backend order, then catalog order", () => {
  const { cat, rts, prof } = world(
    { x: mk({ family: "a", usd_per_m: { in: 2, out: 2 } }), y: mk({ family: "b", usd_per_m: { in: 2, out: 2 } }), z: mk({ family: "c", usd_per_m: { in: 1, out: 1 } }) },
    [be("one", "allowance", ["y", "x"]), be("two", "allowance", ["z"])],
  );
  const r = resolve(cat, rts, prof).routes.r;
  assert.deepEqual([r.primary.model, ...r.fallbacks.map((f) => f.model)], ["z", "x", "y"]);
});

test("same model on two backends keeps the first only", () => {
  const { cat, rts, prof } = world(
    { x: mk({ family: "a" }), y: mk({ family: "b" }) },
    [be("one", "metered", ["x"], "dispatch"), be("two", "allowance", ["x", "y"])],
  );
  const r = resolve(cat, rts, prof).routes.r;
  assert.equal(r.primary.backend, "two");
  assert.deepEqual(r.fallbacks.map((f) => f.model), ["y"]);
});

test("fallbacks are cross-family and capped by max_fallbacks", () => {
  const models = { a1: mk({ family: "a" }), a2: mk({ family: "a" }), b1: mk({ family: "b" }), c1: mk({ family: "c" }), d1: mk({ family: "d" }) };
  const { cat, rts, prof } = world(models, [be("one", "allowance", Object.keys(models))]);
  const r = resolve(cat, rts, prof).routes.r;
  assert.equal(r.primary.model, "a1");
  assert.deepEqual(r.fallbacks.map((f) => f.model), ["b1", "c1"]);
  rts.routes.r.max_fallbacks = 1;
  assert.equal(resolve(cat, rts, prof).routes.r.fallbacks.length, 1);
});

test("a class with one family gives X02, an empty class gives X01", () => {
  const w1 = world({ x: mk() }, [be("one", "allowance", ["x"])]);
  assert.equal(resolve(w1.cat, w1.rts, w1.prof).errors[0].code, "X02");
  const w2 = world({ x: mk({ class: "fast" }) }, [be("one", "allowance", ["x"])]);
  assert.equal(resolve(w2.cat, w2.rts, w2.prof).errors[0].code, "X01");
});

test("invalid pins are errors, not silently fixed", () => {
  const bad = (pins) => {
    const p = clone(profile);
    p.pins = pins;
    return resolve(catalog, routes, p).errors.filter((e) => e.code === "P02");
  };
  // Unsupported effort, mandatory none, outside allowed, wrong class, unknown model, unlisted model.
  assert.equal(bad({ implementer: { primary: { model: "sonnet-5.5", effort: "none" }, fallbacks: [] } }).length, 1);
  assert.equal(bad({ implementer: { primary: { model: "sonnet-5.5", effort: "low" }, fallbacks: [] } }).length, 1);
  assert.equal(bad({ implementer: { primary: { model: "opus-5.5", effort: "high" }, fallbacks: [] } }).length, 1);
  assert.equal(bad({ implementer: { primary: { model: "nope", effort: "high" }, fallbacks: [] } }).length, 1);
  assert.equal(bad({ implementer: { primary: { model: "gemini-4-hydrogen", effort: "high" }, fallbacks: [] } }).length, 1);
  assert.equal(bad({ implementer: { primary: { model: "sonnet-5.5", effort: "medium" }, fallbacks: [{ model: "gpt-6.2-sol", effort: "none" }] } }).length, 1);
  // Lower non-mandatory fallback effort is the one allowed exception.
  assert.equal(bad({ scout: { primary: { model: "haiku-5.5", effort: "low" }, fallbacks: [{ model: "deepseek-v4.1-flash", effort: "none" }] } }).length, 0);
  // A primary pin may not use an effort below allowed efforts.
  assert.equal(bad({ scout: { primary: { model: "haiku-5.5", effort: "none" }, fallbacks: [] } }).length, 1);
  const p = clone(profile);
  p.pins = { implementer: { primary: { model: "opus-5.5", effort: "high" }, fallbacks: [] } };
  assert.equal(resolve(catalog, routes, p).routes.implementer.primary, null);
});

test("independence excludes the author family and emits by_author_family", () => {
  const p = clone(profile);
  p.pins = {};
  const out = resolve(catalog, routes, p);
  const rt = out.routes["red-team"];
  // Author is anthropic (sonnet). Cheapest flagship of another family wins without pins.
  assert.equal(rt.primary.model, "gemini-4-argon");
  assert.ok(![rt.primary, ...rt.fallbacks].some((e) => e.family === "anthropic"));
  assert.deepEqual(Object.keys(rt.by_author_family).sort(), ["anthropic", "deepseek", "google", "openai"]);
  for (const [fam, c] of Object.entries(rt.by_author_family)) {
    for (const e of [c.primary, ...c.fallbacks].filter(Boolean)) assert.notEqual(e.family, fam);
  }
  assert.equal(rt.by_author_family.openai.primary.model, "opus-5.5");
  assert.equal(rt.by_author_family.anthropic.primary.model, "gemini-4-argon");
  assert.equal(out.routes.scout.by_author_family, undefined);
  // A pin in the author family is an error.
  const q = clone(profile);
  q.pins = { "red-team": { primary: { model: "opus-5.5", effort: "high" }, fallbacks: [] } };
  assert.equal(resolve(catalog, routes, q).errors.filter((e) => e.code === "P02").length, 1);
});

test("web routes drop antigravity and warn on dispatch", () => {
  const out = resolve(catalog, routes, profile);
  assert.ok(out.routes["web-analyst"].warnings.some((w) => /unverified/.test(w)));
  assert.deepEqual(out.routes.reviewer.warnings, []);
});

test("resolution is deterministic", () => {
  const a = JSON.stringify(resolve(catalog, routes, profile));
  const b = JSON.stringify(resolve(clone(catalog), clone(routes), clone(profile)));
  assert.equal(a, b);
});

test("profile selection order", () => {
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? "/tmp"), "router-"));
  fs.mkdirSync(path.join(tmp, "profiles"));
  const def = path.join(tmp, "profiles", "default.json");
  fs.writeFileSync(def, "{}");
  assert.equal(selectProfilePath({ env: {}, skDir: tmp }), def);
  const local = path.join(tmp, "profile.local.json");
  fs.writeFileSync(local, "{}");
  assert.equal(selectProfilePath({ env: {}, skDir: tmp }), local);
  assert.equal(selectProfilePath({ env: { MODEL_ROUTER_PROFILE: "/x/env.json" }, skDir: tmp }), "/x/env.json");
  assert.equal(selectProfilePath({ flag: "/x/flag.json", env: { MODEL_ROUTER_PROFILE: "/x/env.json" }, skDir: tmp }), "/x/flag.json");
  fs.rmSync(tmp, { recursive: true });
});

test("prefer_families orders after billing and before price; per-route wins", () => {
  const p = clone(readJson("profiles/examples/copilot-pro.json"));
  const names = (o, r) => [o.routes[r].primary.model, ...o.routes[r].fallbacks.map((f) => f.model)];
  p.prefer_families = ["anthropic", "openai", "google"];
  let out = resolve(catalog, routes, p);
  assert.deepEqual(names(out, "implementer"), ["sonnet-5.5", "gpt-6.2-sol", "gemini-4-hydrogen"]);
  assert.equal(out.routes.reviewer.primary.model, "sonnet-5.5");
  assert.equal(out.routes["web-analyst"].primary.model, "sonnet-5.5");
  assert.equal(out.routes.architect.primary.model, "opus-5.5");
  p.route_prefs = { implementer: { prefer_families: ["google"] } };
  out = resolve(catalog, routes, p);
  assert.equal(out.routes.implementer.primary.model, "gemini-4-hydrogen");
  assert.equal(out.routes.reviewer.primary.model, "sonnet-5.5");
  p.route_prefs = { implementer: { prefer_families: ["openai"] } };
  assert.equal(resolve(catalog, routes, p).routes.implementer.primary.model, "gpt-6.2-sol");
});

test("empty prefer_families leaves the default profile unchanged", () => {
  assert.equal(JSON.stringify(resolve(catalog, routes, { ...profile, prefer_families: [] })), JSON.stringify(resolve(catalog, routes, profile)));
});
