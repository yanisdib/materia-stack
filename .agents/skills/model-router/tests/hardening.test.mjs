// Review-finding regressions: guardrails cannot be bypassed, generated files are valid and contained.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "../scripts/lib/resolve.mjs";
import { planFiles, generate, staleFiles } from "../scripts/lib/generate.mjs";
import { ADAPTERS } from "../scripts/lib/adapters/index.mjs";
import { yamlStr, yamlList } from "../scripts/lib/adapters/common.mjs";
import { multiline } from "../scripts/lib/adapters/codex.mjs";
import { runChecks, checkRules, checkStale, guard, doctor } from "../scripts/lib/rules.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const profile = readJson("profiles/default.json");
const example = (n) => readJson(`profiles/examples/${n}.json`);
const clone = (o) => JSON.parse(JSON.stringify(o));
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "router-hard-"));
const CLI = path.join(SK, "scripts", "router.mjs");
const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], { encoding: "utf8", env: { ...process.env, MODEL_ROUTER_PROFILE: "" } });

const run = (mutate, prof = profile) => {
  const w = { c: clone(catalog), r: clone(routes), p: clone(prof) };
  mutate?.(w);
  return runChecks({ catalog: w.c, routes: w.r, profile: w.p, skDir: SK, root: null, env: {} });
};
const errs = (out) => out.filter((f) => f.level === "ERROR");
const hasErr = (out, id, re) => out.some((f) => f.level === "ERROR" && f.id === id && (!re || re.test(f.message)));

// 1. by_author_family: pinned primary uses primary rules
test("F1 a lower-effort pinned fallback never becomes a by_author_family primary", () => {
  const c = clone(catalog);
  c.models["gemini-4-argon"].mandatory_reasoning = false; // lets a fallback pin sit below the allowed efforts
  const p = clone(profile);
  p.pins["red-team"] = { primary: { model: "gpt-6.2-astra", effort: "high" }, fallbacks: [{ model: "gemini-4-argon", effort: "medium" }] };
  const res = resolve(c, routes, p);
  assert.deepEqual(res.errors, []);
  assert.equal(res.routes["red-team"].fallbacks[0].effort, "medium");
  const open = res.routes["red-team"].by_author_family.openai;
  assert.notEqual(open.primary.model, "gemini-4-argon");
  assert.ok(routes.routes["red-team"].allowed_efforts.includes(open.primary.effort));
  assert.ok(open.fallbacks.some((f) => f.model === "gemini-4-argon" && f.effort === "medium"));
  for (const [fam, ch] of Object.entries(res.routes["red-team"].by_author_family)) {
    if (ch.primary) assert.ok(routes.routes["red-team"].allowed_efforts.includes(ch.primary.effort), fam);
  }
});

test("F1 rules walk every by_author_family chain (R03, R04, R07, R08)", () => {
  const resolved = resolve(catalog, routes, profile);
  const bad = clone(resolved);
  const chains = bad.routes["red-team"].by_author_family;
  chains.anthropic.primary.effort = "low"; // not allowed for the route
  chains.google.fallbacks[0] ??= clone(chains.google.primary);
  chains.google.primary.effort = "none"; // mandatory reasoning model
  chains.openai.primary.family = "openai"; // excluded family inside its own chain
  const out = checkRules({ catalog, routes, profile, resolved: bad, skDir: SK });
  assert.ok(out.some((f) => f.id === "R03" && /by_author_family anthropic primary/.test(f.message)));
  assert.ok(out.some((f) => f.id === "R04" && /by_author_family google primary/.test(f.message)));
  assert.ok(out.some((f) => f.id === "R08" && /by_author_family openai/.test(f.message)));
  const max = clone(resolved);
  max.routes["red-team"].by_author_family.anthropic.primary.effort = "max";
  max.routes.architect = { ...max.routes.architect, by_author_family: { anthropic: clone({ primary: max.routes.architect.primary, fallbacks: [] }) } };
  max.routes.architect.by_author_family.anthropic.primary.effort = "max";
  assert.ok(checkRules({ catalog, routes, profile, resolved: max, skDir: SK }).some((f) => f.id === "R07" && /by_author_family/.test(f.message)));
});

// 2. resolve and generate run schema and guardrails; no stack traces
test("F2 malformed profiles give S01 errors, never exceptions", () => {
  const mutations = [
    ({ p }) => { delete p.pins.scout.primary; },
    ({ p }) => { delete p.backends[0].models; },
    ({ p }) => { p.backends[0].models = []; },
    ({ p }) => { p.backends = "x"; },
    ({ p }) => { p.backends = [null, 3]; },
    ({ p }) => { p.pins = []; },
    ({ p }) => { p.pins.scout = null; },
    ({ p }) => { p.pins.scout.fallbacks = [{}]; },
    ({ p }) => { p.pins.scout.primary.backend = 5; },
    ({ p }) => { p.route_prefs = { scout: null }; },
    ({ p }) => { p.prefer_families = "x"; },
    ({ p }) => { p.lead_harness = 3; },
    ({ r }) => { r.routes.scout.needs = null; },
    ({ r }) => { r.escalation = null; },
    ({ r }) => { r.routes = []; },
    ({ c }) => { c.models = null; },
  ];
  for (const [i, m] of mutations.entries()) {
    const w = { c: clone(catalog), r: clone(routes), p: clone(profile) };
    m(w);
    let out;
    assert.doesNotThrow(() => { out = runChecks({ catalog: w.c, routes: w.r, profile: w.p, skDir: SK, root: null, env: {} }); }, `mutation ${i}`);
    assert.ok(hasErr(out, "S01"), `mutation ${i}`);
    assert.doesNotThrow(() => guard({ catalog: w.c, routes: w.r, profile: w.p, skDir: SK }), `guard ${i}`);
  }
});

test("F2 CLI resolve and generate exit 1 with ERROR lines on a malformed profile, without a stack trace", () => {
  const dir = tmp();
  try {
    const p = clone(profile);
    delete p.pins.scout.primary;
    delete p.backends[1].models;
    const file = path.join(dir, "bad.json");
    fs.writeFileSync(file, JSON.stringify(p));
    for (const cmd of ["resolve", "generate"]) {
      const r = cli(cmd, "--profile", file, "--root", dir);
      assert.equal(r.status, 1, cmd);
      assert.match(r.stdout, /ERROR S01/);
      assert.ok(!/TypeError|at .*\.mjs/.test(r.stdout + r.stderr), r.stderr);
    }
    assert.deepEqual(fs.readdirSync(dir), ["bad.json"]);
    fs.writeFileSync(file, "{");
    const broken = cli("generate", "--profile", file, "--root", dir);
    assert.equal(broken.status, 1);
    assert.match(broken.stdout, /ERROR I01/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("F2 guard reports rule errors and turns exceptions into ERROR findings", () => {
  const r = clone(routes);
  r.routes.reviewer.tools_override = ["Bash"];
  const g = guard({ catalog, routes: r, profile, skDir: SK });
  assert.ok(g.resolved);
  assert.ok(hasErr(g.findings, "R13"));

  const boom = clone(routes);
  let reads = 0;
  const paths = boom.sensitive_paths;
  Object.defineProperty(boom, "sensitive_paths", { get() { if (++reads > 1) throw new Error("boom"); return paths; } });
  let out;
  assert.doesNotThrow(() => { out = guard({ catalog, routes: boom, profile, skDir: SK }); });
  assert.ok(hasErr(out.findings, "I01", /boom/));
});

// 3. R13 tools_override
test("F3 R13: tools_override must be implied by needs, and read_only never gains write or shell", () => {
  assert.ok(hasErr(run(({ r }) => { r.routes["web-extractor"].tools_override = ["WebFetch", "Bash"]; }), "R13", /web-extractor.*Bash/));
  assert.ok(hasErr(run(({ r }) => { r.routes.reviewer.tools_override = ["Edit"]; }), "R13", /read_only/));
  assert.ok(hasErr(run(({ r }) => { r.routes.reviewer.tools_override = ["Read", "Write"]; }), "R13", /read_only/));
  assert.ok(!errs(run(({ r }) => { r.routes.reviewer.tools_override = ["Read"]; })).length);
  assert.ok(!errs(run()).some((f) => f.id === "R13"));
});

test("F3 adapters never render a tool the needs do not imply", () => {
  const route = { ...clone(routes.routes["web-extractor"]), tools_override: ["WebFetch", "Bash", "Write"] };
  const cc = ADAPTERS["claude-code"].render({ route, name: "web-extractor", resolved: { primary: { harness: "claude-code", runtime_id: "haiku", effort: "low" }, fallbacks: [] }, prompt: "x" })[0].content;
  assert.match(cc, /\ntools: WebFetch\n/);
  const ro = { ...clone(routes.routes.reviewer), tools_override: ["Read", "Edit", "Bash"] };
  assert.match(ADAPTERS["claude-code"].render({ route: ro, name: "reviewer", resolved: { primary: { harness: "claude-code", runtime_id: "sonnet", effort: "high" }, fallbacks: [] }, prompt: "x" })[0].content, /\ntools: Read\n/);
});

test("F3 copilot warns per route when a fetch-only override cannot be expressed", async () => {
  const r = await doctor({ profilePath: path.join(SK, "profiles", "examples", "copilot-pro.json") });
  const w = r.findings.filter((f) => f.id === "A01" && /web-extractor.*tools_override.*WebFetch/.test(f.message));
  assert.equal(w.length, 1);
  assert.equal(r.errors, 0);
  const res = { primary: { harness: "copilot" }, fallbacks: [] };
  assert.deepEqual(ADAPTERS.copilot.warnings({ route: routes.routes["web-analyst"], name: "web-analyst", resolved: res }), []);
});

// 4. quoting and validation of values that reach generated files
test("F4 route names and runtime ids are validated in the schema", () => {
  assert.ok(hasErr(run(({ r }) => { r.routes["bad: name"] = clone(r.routes.scout); }), "S01", /name must match/));
  assert.ok(hasErr(run(({ r }) => { r.routes["../evil"] = clone(r.routes.scout); }), "S01", /name must match/));
  assert.ok(hasErr(run(({ r }) => { r.routes.Upper = clone(r.routes.scout); }), "S01", /name must match/));
  for (const id of ["a b", "a\nb", "a\"b", "", "a,b", "a\tb", "a#b\n- x"]) {
    assert.ok(hasErr(run(({ p }) => { p.backends[0].models["haiku-5.5"] = id; }), "S01", /runtime id/), JSON.stringify(id));
  }
  assert.ok(!errs(run(({ p }) => { p.backends[0].models["haiku-5.5"] = "openrouter/a:b@c+d_e.f-g#h".replace("_", "-"); })).length);
  // every example profile id fits the pattern
  for (const f of fs.readdirSync(path.join(SK, "profiles", "examples"))) assert.deepEqual(errs(run(null, example(f.replace(/\.json$/, "")))).filter((x) => x.id === "S01"), [], f);
});

test("F4 yamlStr: safe values stay plain, everything risky is quoted", () => {
  for (const v of ["haiku", "claude-haiku-5.5", "openai/gpt-6.2-sol", "scout", "Maps repos, digests logs. Use it.", "a@b+c"]) assert.equal(yamlStr(v), v, v);
  for (const v of ["", "yes", "No", "ON", "off", "true", "False", "null", "NULL", "~", "123", "1.5", "1e3", "0x1F", "2026-11-29", "-a", "@a", " a", "a ", "a: b", "a #b", "a#b", "x\ny", "x\ty", "x\u0001y", "'q'", "\"q\"", "a|b", "[a]", "{a}", "*a", "&a", "!a", "%a", "`a", "a:b"]) {
    const q = yamlStr(v);
    assert.equal(q, JSON.stringify(v), v);
  }
  assert.equal(yamlStr("3 blind mice"), "3 blind mice");
  assert.equal(yamlStr("a, b", true), '"a, b"');
  assert.equal(yamlList(["a", "b,c", "[d]", "{e}", "x y"]), '[a, "b,c", "[d]", "{e}", x y]');
});

test("F4 adapters emit descriptions, names and ids through the scalar helper", () => {
  const route = { ...clone(routes.routes.scout), description: 'Evil: yes # "x"\ninjected: true' };
  const quoted = JSON.stringify(route.description);
  const mk = (harness, runtime_id, effort = "low") => ({ primary: { harness, runtime_id, effort, family: "x", model: "m" }, fallbacks: [] });
  const cases = [
    ["claude-code", "haiku", "agents/scout.md"],
    ["copilot", "m", ".github/agents/scout.agent.md"],
    ["opencode", "o/m", ".opencode/agents/scout.md"],
    ["antigravity", "flash", ".agents/agents/scout.md"],
  ];
  for (const [id, rt, file] of cases) {
    const [out] = ADAPTERS[id].render({ route, name: "scout", resolved: mk(id, rt), prompt: "body\n" });
    assert.equal(out.path, file);
    assert.ok(out.content.includes(`description: ${quoted}`), id);
    assert.equal(out.content.split("\n---\n")[0].split("\n").filter((l) => /^injected/.test(l)).length, 0, id);
  }
  const [cc] = ADAPTERS["claude-code"].render({ route: routes.routes.scout, name: "scout", resolved: mk("claude-code", "a: b\nmodel: opus", "hi gh"), prompt: "x" });
  assert.match(cc.content, /\nmodel: "a: b\\nmodel: opus"\n/);
  assert.match(cc.content, /\neffort: hi gh\n/);
  const [tm] = ADAPTERS.codex.render({ route, name: "scout", resolved: mk("codex", 'x"\ny'), prompt: "p" });
  assert.ok(tm.content.includes(`description = ${quoted}`));
  assert.ok(tm.content.includes('model = "x\\"\\ny"'));
});

// 5. antigravity backend models
test("F5 every model on an antigravity backend must be google and flash or pro", () => {
  const ag = example("antigravity-only");
  assert.ok(!errs(run(null, ag)).some((f) => f.id === "S01"));
  assert.ok(hasErr(run(({ p }) => { p.backends[0].models["gpt-6-luna"] = "flash"; }, ag), "S01", /gpt-6-luna.*family openai/));
  // a model that is never a primary is still checked
  assert.ok(hasErr(run(({ p }) => { p.backends[0].models["gemini-4-hydrogen"] = "ultra"; }, ag), "S01", /gemini-4-hydrogen.*flash, pro/));
  assert.ok(hasErr(run(({ p }) => { p.backends[0].models["gemini-3.8-flash"] = "gemini-3.8-flash"; }, ag), "S01", /flash, pro/));
});

// 6. containment and stale files
test("F6 output paths and prompts must stay inside root and prompts/", () => {
  const resolved = resolve(catalog, routes, profile);
  const root = tmp();
  try {
    const evil = clone(routes);
    evil.routes["../../evil"] = clone(evil.routes.scout);
    const res = clone(resolved);
    res.routes["../../evil"] = clone(resolved.routes.scout);
    assert.throws(() => generate({ routes: evil, profile, resolved: res, root, skDir: SK }), /outside/);
    assert.throws(() => generate({ routes: evil, profile, resolved: res, root, skDir: SK, check: true }), /outside/);
    assert.deepEqual(fs.readdirSync(root), []);

    for (const prompt of ["../routes.json", "prompts/../routes.json", "/etc/hosts"]) {
      const r = clone(routes);
      r.routes.scout.prompt = prompt;
      assert.throws(() => planFiles({ routes: r, profile, resolved, skDir: SK }), /outside/, prompt);
      assert.ok(hasErr(run(({ r: rr }) => { rr.routes.scout.prompt = prompt; }), "S01", /inside prompts/), prompt);
    }

    const outside = tmp();
    try {
      fs.symlinkSync(outside, path.join(root, "agents"));
      assert.throws(() => generate({ routes, profile, resolved, root, skDir: SK }), /outside/);
      assert.deepEqual(fs.readdirSync(outside), []);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("F6 CLI generate reports a containment failure as an ERROR line", () => {
  const root = tmp();
  const outside = tmp();
  try {
    fs.symlinkSync(outside, path.join(root, "agents"));
    const r = cli("generate", "--root", root, "--profile", path.join(SK, "profiles", "default.json"));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /ERROR G02/);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test("F6 W05 lists stale route files in adapter dirs and deletes nothing", () => {
  const resolved = resolve(catalog, routes, profile);
  const root = tmp();
  try {
    generate({ routes, profile, resolved, root, skDir: SK, isDefault: true });
    const stale = {
      "agents/red-team.md": "x",
      ".github/agents/scout.agent.md": "x",
      ".codex/agents/architect.toml": "x",
      ".opencode/agents/reviewer.md": "x",
      ".agents/agents/implementer.md": "x",
      "agents/unknown-thing.md": "x", // no route of that name: W04 territory, not W05
      ".github/agents/README.md": "x",
    };
    for (const [f, c] of Object.entries(stale)) {
      fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
      fs.writeFileSync(path.join(root, f), c);
    }
    const files = planFiles({ routes, profile, resolved, skDir: SK });
    assert.deepEqual(staleFiles(files, routes, root), [".agents/agents/implementer.md", ".codex/agents/architect.toml", ".github/agents/scout.agent.md", ".opencode/agents/reviewer.md", "agents/red-team.md"]);
    const out = checkStale({ routes, profile, resolved, root, skDir: SK });
    assert.equal(out.length, 5);
    assert.ok(out.every((f) => f.id === "W05" && f.level === "WARN"));
    const r = cli("generate", "--root", root, "--profile", path.join(SK, "profiles", "default.json"));
    assert.equal(r.status, 0);
    assert.match(r.stdout, /WARN W05: agents\/red-team\.md/);
    for (const f of Object.keys(stale)) assert.ok(fs.existsSync(path.join(root, f)), f);
    assert.deepEqual(staleFiles(files, routes, tmp()), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// 7 is covered by F4 yamlStr. 8. doctor robustness
test("F8 escalation routes must exist, mandatory routes must exist, edit_limits must be numbers", () => {
  assert.ok(hasErr(run(({ r }) => { r.escalation.route = "nope"; }), "S01", /escalation: route nope/));
  assert.ok(hasErr(run(({ r }) => { r.escalation.escalated_fallbacks_from = "nope"; }), "S01", /escalated_fallbacks_from nope/));
  for (const n of ["implementer", "scout", "red-team"]) {
    assert.ok(hasErr(run(({ r }) => { delete r.routes[n]; }), "S01", new RegExp(`mandatory route ${n}`)), n);
  }
  assert.ok(hasErr(run(({ r }) => { r.routes.scout.edit_limits.max_files = "3"; }), "S01", /max_files must be a number/));
  assert.ok(hasErr(run(({ r }) => { r.routes.scout.edit_limits.max_changed_lines = null; }), "S01", /max_changed_lines must be a number/));
  assert.ok(!errs(run()).length);
});

// 9. pinned chains
test("F9 pinned chains dedupe models and honor max_fallbacks", () => {
  const p = clone(profile);
  p.pins.architect = {
    primary: { model: "opus-5.5", effort: "high" },
    fallbacks: [{ model: "opus-5.5", effort: "high" }, { model: "gpt-6.2-astra", effort: "high" }, { model: "gpt-6.2-astra", effort: "xhigh" }, { model: "gemini-4-argon", effort: "high" }],
  };
  const res = resolve(catalog, routes, p);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.routes.architect.fallbacks.map((f) => f.model), ["gpt-6.2-astra", "gemini-4-argon"]);
  const r = clone(routes);
  r.routes.architect.max_fallbacks = 1;
  assert.deepEqual(resolve(catalog, r, p).routes.architect.fallbacks.map((f) => f.model), ["gpt-6.2-astra"]);
});

test("F9 a pinned chain without a second family is an X02 error naming the pin", () => {
  const p = clone(profile);
  p.pins.scout = { primary: { model: "haiku-5.5", effort: "low" }, fallbacks: [] };
  const res = resolve(catalog, routes, p);
  const x = res.errors.find((e) => e.code === "X02");
  assert.ok(x, JSON.stringify(res.errors));
  assert.match(x.message, /pin haiku-5\.5/);
  assert.ok(!/after web or effort checks/.test(x.message + x.hint));
  assert.ok(hasErr(run(({ p: pp }) => { pp.pins.scout = p.pins.scout; }), "X02", /pin haiku-5\.5/));
  // same-family pins do not count as a second family
  p.pins.scout.fallbacks = [{ model: "haiku-5.5", effort: "low" }];
  assert.ok(resolve(catalog, routes, p).errors.some((e) => e.code === "X02"));
  // cap truncation that removes the only cross-family fallback is an error too
  p.pins.scout.fallbacks = [{ model: "gpt-6-luna", effort: "low" }, { model: "deepseek-v4.1-flash", effort: "low" }];
  const r = clone(routes);
  r.routes.scout.max_fallbacks = 1;
  assert.deepEqual(resolve(catalog, r, p).errors, []);
});

// 10. TOML multiline round trip
function unescapeMultiline(src) {
  assert.ok(src.startsWith('"""\n') && src.endsWith('"""'), "delimiters");
  const body = src.slice(4, -3);
  const simple = { b: "\b", t: "\t", n: "\n", f: "\f", r: "\r", '"': '"', "\\": "\\" };
  let out = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "\\") {
      const c = body[++i];
      if (c === "u") { out += String.fromCharCode(parseInt(body.slice(i + 1, i + 5), 16)); i += 4; } else if (c in simple) out += simple[c];
      else assert.fail(`bad escape \\${c}`);
    } else {
      assert.ok(!body.startsWith('"""', i), `raw triple quote at ${i} in ${JSON.stringify(body)}`);
      assert.ok(!/[\u0000-\u0008\u000b-\u001f\u007f]/.test(body[i]), "raw control character");
      out += body[i];
    }
  }
  return out;
}

test("F10 codex multiline round-trips quotes, backslashes and control characters", () => {
  const cases = [
    "end \"", "end \"\"", "end \"\"\"", "end \"\"\"\"", "end \"\"\"\"\"\"", "\"", "\"\"\"", "", "plain\n",
    "a\\b \"\"\" c \"\"\n", "x\"\"\"y\"\"\"\"z", "\\", "end \\", "\\\"\"\"", "mid \"\" quote \" ok\n", "tab\tcr\r\nbell\u0007del\u007f", "\n\"\"\"\n",
  ];
  for (const text of cases) assert.equal(unescapeMultiline(multiline(text)), text, JSON.stringify(text));
  assert.equal(multiline('mid "" quote " ok'), '"""\nmid "" quote " ok"""'); // short runs stay raw
});

test("F10 every shipped prompt round-trips through the codex adapter", () => {
  for (const r of Object.values(routes.routes)) {
    const text = fs.readFileSync(path.join(SK, r.prompt), "utf8");
    assert.equal(unescapeMultiline(multiline(text)), text, r.prompt);
  }
});
