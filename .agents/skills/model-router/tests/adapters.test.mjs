import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolve } from "../scripts/lib/resolve.mjs";
import { planFiles } from "../scripts/lib/generate.mjs";
import { doctor } from "../scripts/lib/rules.mjs";
import { ADAPTERS, CAPABILITIES } from "../scripts/lib/adapters/index.mjs";
import { multiline } from "../scripts/lib/adapters/codex.mjs";

const SK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(SK, p), "utf8"));
const catalog = readJson("catalog.json");
const routes = readJson("routes.json");
const example = (n) => readJson(`profiles/examples/${n}.json`);
const plan = (n) => {
  const profile = example(n);
  return planFiles({ routes, profile, resolved: resolve(catalog, routes, profile), skDir: SK });
};
const file = (files, p) => files.find((f) => f.path === p)?.content ?? assert.fail(`missing ${p}`);
const fmKeys = (text) => text.split("\n---\n")[0].split("\n").filter((l) => /^\S[^:]*:/.test(l)).map((l) => l.split(":")[0]);
const prompt = (name) => fs.readFileSync(path.join(SK, "prompts", `${name}.md`), "utf8");

test("adapters are registered with no placeholder capabilities", () => {
  for (const id of ["copilot", "codex", "opencode", "antigravity"]) assert.equal(CAPABILITIES[id], ADAPTERS[id].capabilities);
  assert.equal(CAPABILITIES.codex.tool_limits, false);
  assert.equal(CAPABILITIES.codex.read_only, false);
  assert.equal(CAPABILITIES.antigravity.web, false);
});

test("copilot: frontmatter order, tool mapping, body verbatim, copilot-only model list", () => {
  const files = plan("copilot-pro");
  const impl = file(files, ".github/agents/implementer.agent.md");
  assert.deepEqual(fmKeys(impl), ["name", "description", "model", "reasoning-effort", "tools", "agents"]);
  assert.match(impl, /\ntools: \[read, search, edit, execute\]\n/);
  assert.match(impl, /\nagents: \[\]\n/);
  assert.ok(impl.endsWith(`---\n${prompt("implementer")}`));
  assert.match(file(files, ".github/agents/reviewer.agent.md"), /\ntools: \[read, search\]\n/);
  assert.match(file(files, ".github/agents/web-extractor.agent.md"), /\ntools: \[web\]\n/);

  const profile = example("copilot-pro");
  profile.backends.push({ id: "or", harness: "dispatch", billing: "metered", models: { "deepseek-v4.1-flash": "deepseek/deepseek-v4.1-flash" } });
  const resolved = resolve(catalog, routes, profile);
  const res = resolved.routes.scout;
  const out = ADAPTERS.copilot.render({ route: routes.routes.scout, name: "scout", resolved: { ...res, fallbacks: [...res.fallbacks, { harness: "dispatch", runtime_id: "deepseek/deepseek-v4.1-flash" }] }, prompt: "x" })[0].content;
  const ids = out.match(/\nmodel: \[(.*)\]\n/)[1].split(", ");
  assert.equal(ids[0], res.primary.runtime_id);
  assert.ok(!ids.some((i) => i.includes("deepseek")));
  assert.deepEqual(ids, [...new Set([res.primary.runtime_id, ...res.fallbacks.filter((f) => f.harness === "copilot").map((f) => f.runtime_id)])]);
});

test("codex: TOML keys and escaping of backslashes and triple quotes", () => {
  const files = plan("chatgpt-codex");
  const toml = file(files, ".codex/agents/implementer.toml");
  assert.deepEqual(toml.split("\n").filter((l) => /^[a-z_]+ = /.test(l)).map((l) => l.split(" = ")[0]), ["name", "description", "developer_instructions", "model", "model_reasoning_effort"]);
  assert.match(toml, /developer_instructions = """\n/);
  assert.equal(multiline('a\\b """ c ""\n'), '"""\na\\\\b \\"\\"\\" c ""\n"""');
  assert.equal(multiline('end"'), '"""\nend\\""""');
  const resolved = resolve(catalog, routes, example("chatgpt-codex"));
  const out = ADAPTERS.codex.render({ route: routes.routes.implementer, name: "implementer", resolved: resolved.routes.implementer, prompt: 'x\\n """ y\n' })[0].content;
  assert.match(out, /developer_instructions = """\nx\\\\n \\"\\"\\" y\n"""\n/);
});

test("opencode: frontmatter, permissions for read-only vs implementer", () => {
  const files = plan("opencode-mixed");
  const impl = file(files, ".opencode/agents/implementer.md");
  assert.deepEqual(fmKeys(impl), ["description", "mode", "model", "permissions"]);
  assert.match(impl, /\nmode: subagent\n/);
  assert.match(impl, /\nmodel: "[^"]+#medium"\n/);
  const perms = (t) => [...t.matchAll(/- action: (\w+)\n    resource: "\*"\n    effect: (\w+)/g)].map((m) => `${m[1]}:${m[2]}`);
  assert.deepEqual(perms(impl), ["read:allow", "glob:allow", "grep:allow", "edit:allow", "shell:allow", "webfetch:deny", "websearch:deny", "subagent:deny"]);
  assert.deepEqual(perms(file(files, ".opencode/agents/reviewer.md")), ["read:allow", "glob:allow", "grep:allow", "edit:deny", "shell:deny", "webfetch:deny", "websearch:deny", "subagent:deny"]);
  assert.ok(impl.endsWith(`---\n${prompt("implementer")}`));
});

test("antigravity: frontmatter, tools, policy, runtime id validation", () => {
  const files = plan("antigravity-openrouter");
  assert.deepEqual(files.map((f) => f.path).sort(), [".agents/agents/architect.md", ".agents/agents/implementer.md", ".agents/agents/reviewer.md", ".agents/agents/scout.md"]);
  const impl = file(files, ".agents/agents/implementer.md");
  assert.deepEqual(fmKeys(impl), ["name", "description", "model", "tools", "commandExecutionPolicy"]);
  assert.match(impl, /\ntools: \[view_file, grep_search, replace_file_content, run_command\]\n/);
  assert.match(impl, /\ncommandExecutionPolicy: sandbox\n/);
  const rev = file(files, ".agents/agents/reviewer.md");
  assert.match(rev, /\ntools: \[view_file, grep_search\]\n/);
  assert.match(rev, /\ncommandExecutionPolicy: off\n/);
  assert.match(file(files, ".agents/agents/scout.md"), /\ncommandExecutionPolicy: off\n/);
  assert.match(impl, /\nmodel: (flash|pro)\n/);
  assert.ok(impl.endsWith(`---\n${prompt("implementer")}`));

  const resolved = resolve(catalog, routes, example("antigravity-openrouter")).routes.implementer;
  const bad = { ...resolved, primary: { ...resolved.primary, runtime_id: "gemini-4-argon" } };
  assert.equal(ADAPTERS.antigravity.validate({ name: "implementer", resolved: bad }).length, 1);
  assert.throws(() => ADAPTERS.antigravity.render({ route: routes.routes.implementer, name: "implementer", resolved: bad, prompt: "x" }), /flash, pro/);
});

test("doctor rejects an invalid antigravity runtime id (S01; A02 stays as the adapter-level backstop)", async () => {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR ?? "/tmp"), "router-prof-"));
  try {
    const profile = example("antigravity-openrouter");
    profile.backends[0].models["gemini-4-argon"] = "gemini-4-argon";
    const p = path.join(dir, "bad.json");
    fs.writeFileSync(p, JSON.stringify(profile));
    const r = await doctor({ profilePath: p });
    assert.ok(r.findings.some((f) => f.id === "S01" && f.level === "ERROR" && /antigravity runtime id/.test(f.message)), JSON.stringify(r.findings.map((f) => f.id)));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("doctor prints the expected A01 warnings on each example profile", async () => {
  const want = {
    "copilot-pro": [/Copilot CLI support .* unverified/, /cloud agent ignores the model/],
    "chatgpt-codex": [/project-level \[agents\] support in Codex is unverified/, /instruction-level only; run the session with sandbox_mode = read-only/],
    "opencode-mixed": [/effort variant #\w+ must exist for this provider \(unverified\)/],
    "antigravity-openrouter": [/effort not enforceable per agent/],
  };
  for (const [name, res] of Object.entries(want)) {
    const r = await doctor({ profilePath: path.join(SK, "profiles", "examples", `${name}.json`) });
    assert.equal(r.errors, 0, name);
    const a01 = r.findings.filter((f) => f.id === "A01").map((f) => f.message);
    for (const re of res) assert.ok(a01.some((m) => re.test(m)), `${name}: ${re}`);
  }
  const r = await doctor({ profilePath: path.join(SK, "profiles", "examples", "copilot-pro.json") });
  assert.ok(!r.findings.some((f) => /VS Code also reads/.test(f.message)));
});

test("copilot warns about .claude/agents only when the profile also has claude-code", () => {
  const w = (profile) => ADAPTERS.copilot.harnessWarnings({ profile });
  assert.equal(w(example("copilot-pro")).length, 2);
  assert.ok(w({ backends: [{ harness: "claude-code" }] }).some((m) => /VS Code also reads \.claude\/agents/.test(m)));
});

test("harness-wide warnings appear once per profile with the harness prefix", async () => {
  const count = async (name, re) => {
    const r = await doctor({ profilePath: path.join(SK, "profiles", "examples", `${name}.json`) });
    return r.findings.filter((f) => f.id === "A01" && re.test(f.message)).map((f) => f.message);
  };
  for (const [name, re] of [
    ["copilot-pro", /Copilot CLI support/],
    ["copilot-pro", /cloud agent ignores/],
    ["chatgpt-codex", /project-level \[agents\]/],
  ]) {
    const m = await count(name, re);
    assert.equal(m.length, 1, `${name} ${re}`);
    assert.match(m[0], /^(copilot|codex): /);
  }
  const route = (name, harness) => ({ resolved: { primary: { harness } }, route: routes.routes[name], name, profile: example("copilot-pro") });
  assert.deepEqual(ADAPTERS.copilot.warnings(route("scout", "copilot")), []);
  assert.ok(!ADAPTERS.codex.warnings(route("scout", "codex")).some((w) => /project-level/.test(w)));
});

// Profile whose every route lands on one harness, to render red-team there.
const redTeamOn = (harness, runtime) => {
  const profile = { version: 1, name: "t", lead_harness: harness, runtime_ids_verified: false, backends: [{ id: "b", harness, billing: "allowance", models: { "gpt-6.2-astra": runtime, "gemini-4-argon": runtime } }] };
  const resolved = resolve(catalog, routes, profile);
  return { profile, res: resolved.routes["red-team"], files: planFiles({ routes, profile, resolved, skDir: SK }) };
};

test("red-team renders with no tools on copilot, opencode and antigravity", () => {
  const body = prompt("red-team");
  const cp = file(redTeamOn("copilot", "x").files, ".github/agents/red-team.agent.md");
  assert.match(cp, /\ntools: \[\]\n/);
  assert.ok(cp.endsWith(`---\n${body}`));
  const oc = file(redTeamOn("opencode", "openai/x").files, ".opencode/agents/red-team.md");
  assert.equal((oc.match(/effect: deny/g) ?? []).length, 8);
  assert.ok(!/effect: allow/.test(oc));
  const ag = file(redTeamOn("antigravity", "pro").files, ".agents/agents/red-team.md");
  assert.match(ag, /\ntools: \[\]\n/);
  assert.match(ag, /\ncommandExecutionPolicy: off\n/);
});

test("red-team on claude-code renders the read set with a warning; on codex warns", () => {
  const cc = redTeamOn("claude-code", "x");
  assert.match(file(cc.files, "agents/red-team.md"), /\ntools: Read, Grep, Glob\n/);
  const route = routes.routes["red-team"];
  assert.ok(ADAPTERS["claude-code"].warnings({ route, name: "red-team", resolved: cc.res }).some((w) => /zero tools/.test(w)));
  const cx = redTeamOn("codex", "x");
  assert.ok(file(cx.files, ".codex/agents/red-team.toml").includes("model_reasoning_effort"));
  assert.ok(ADAPTERS.codex.warnings({ route, name: "red-team", resolved: cx.res }).some((w) => /cannot limit an agent to no tools/.test(w)));
});

test("red-team prompt is 120-180 words and names the schema", () => {
  const words = prompt("red-team").trim().split(/\s+/).length;
  assert.ok(words >= 120 && words <= 180, String(words));
  assert.match(prompt("red-team"), /red-team-findings\.schema\.json/);
  assert.equal(routes.routes["red-team"].prompt, "prompts/red-team.md");
});
