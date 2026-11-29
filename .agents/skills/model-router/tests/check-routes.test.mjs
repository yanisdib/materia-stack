import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkRegistry, checkWiring, checkEnv, checkOnline, main } from "../scripts/check-routes.mjs";

const skillDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(skillDir, "scripts", "check-routes.mjs");
const real = JSON.parse(fs.readFileSync(path.join(skillDir, "routes.json"), "utf8"));
const clone = () => structuredClone(real);
const rules = (res) => res.map((r) => r.rule);

test("real registry has zero errors", () => {
  assert.deepEqual(checkRegistry(real, { skillDir }).filter((r) => r.level === "ERROR"), []);
});

const mutations = {
  R01: (r) => { delete r.routes.scout.purpose; },
  "R01 unknown model": (r) => { r.routes.scout.primary.model = "nope"; },
  "R01 unknown effort": (r) => { r.routes.scout.primary.effort = "turbo"; },
  R02: (r) => { r.routes.reviewer.fallbacks = [{ model: "sonnet-5.5", effort: "high", allowed_efforts: ["high"] }]; },
  "R03 unsupported": (r) => { r.routes.architect.fallbacks[1].allowed_efforts = ["xhigh"]; },
  "R03 effort not allowed": (r) => { r.routes.scout.primary.effort = "medium"; r.routes.scout.primary.allowed_efforts = ["low"]; },
  "R03 fallback effort not allowed": (r) => { r.routes.reviewer.fallbacks[0].effort = "medium"; },
  R04: (r) => { r.routes.reviewer.fallbacks[0].allowed_efforts.push("none"); r.routes.reviewer.fallbacks[0].effort = "none"; },
  R05: (r) => { r.routes.implementer.primary.allowed_efforts.push("low"); },
  R06: (r) => { r.routes.implementer.primary.allowed_efforts.push("xhigh"); },
  "R06 ladder": (r) => { r.escalation.ladder[1].effort = "xhigh"; },
  R07: (r) => { r.routes.architect.primary.allowed_efforts.push("max"); },
  R08: (r) => { r.routes.reviewer.tools.push("Bash"); },
  "R08 red-team anthropic": (r) => { r.routes["red-team"].fallbacks[0].model = "opus-5.5"; },
  "R08 red-team schema": (r) => { r.routes["red-team"].output_schema = "references/missing.json"; },
  R09: (r) => { r.routes.scout.fallbacks[0].effort = "high"; },
  "R09 edit_limits": (r) => { delete r.routes.scout.edit_limits; },
  R10: (r) => { r.escalation.ladder.pop(); },
  "R10 opus early": (r) => { r.escalation.ladder.splice(0, 2); r.escalation.ladder.forEach((s, i) => { s.step = i + 1; }); },
  "R10 decrease": (r) => { r.escalation.ladder[1].effort = "low"; },
  R11: (r) => { r.sensitive_paths = []; },
  R12: (r) => { r.routes["web-extractor"].primary = { model: "gpt-6-luna", effort: "low", allowed_efforts: ["low"] }; r.routes["web-extractor"].fallbacks = [{ model: "haiku-5.5", effort: "low", allowed_efforts: ["low"] }]; },
};

for (const [name, mutate] of Object.entries(mutations)) {
  test(`mutation ${name}`, () => {
    const r = clone();
    mutate(r);
    const rule = name.split(" ")[0];
    assert.ok(rules(checkRegistry(r, { skillDir })).includes(rule), `expected ${rule}`);
  });
}

function buildRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "router-test-"));
  fs.mkdirSync(path.join(dir, "agents"));
  fs.mkdirSync(path.join(dir, ".claude", "agents"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".claude", "skills"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".agents", "skills", "model-router"), { recursive: true });
  fs.mkdirSync(path.join(dir, ".claude-plugin"));
  fs.writeFileSync(path.join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "x", version: "0.1.0" }));
  for (const r of Object.values(real.routes)) {
    if (!r.agent) continue;
    const lines = ["---", `name: ${r.agent}`, "description: test", `model: ${real.models[r.primary.model].alias}`, `effort: ${r.primary.effort}`, `maxTurns: ${r.max_turns}`, `tools: ${r.tools.join(", ")}`];
    if (r.omit_claude_md) lines.push("omitClaudeMd: true");
    fs.writeFileSync(path.join(dir, "agents", `${r.agent}.md`), [...lines, "---", "", "body", ""].join("\n"));
    fs.symlinkSync(`../../agents/${r.agent}.md`, path.join(dir, ".claude", "agents", `${r.agent}.md`));
  }
  fs.symlinkSync("../../.agents/skills/model-router", path.join(dir, ".claude", "skills", "model-router"));
  return dir;
}

test("wiring passes on a generated repo, then breaks per rule", () => {
  const dir = buildRepo();
  try {
    assert.deepEqual(checkWiring(real, dir), []);

    const scoutFile = path.join(dir, "agents", "scout.md");
    const good = fs.readFileSync(scoutFile, "utf8");
    fs.writeFileSync(scoutFile, good.replace("model: haiku", "model: opus"));
    assert.ok(rules(checkWiring(real, dir)).includes("W01"));
    fs.writeFileSync(scoutFile, good);

    fs.unlinkSync(path.join(dir, ".claude", "agents", "scout.md"));
    assert.ok(rules(checkWiring(real, dir)).includes("W02"));
    fs.symlinkSync("../../agents/scout.md", path.join(dir, ".claude", "agents", "scout.md"));
    assert.deepEqual(checkWiring(real, dir), []);

    fs.writeFileSync(path.join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "1.0.0", agents: ["./agents/none.md"] }));
    assert.ok(rules(checkWiring(real, dir)).includes("W03"));
    fs.writeFileSync(path.join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "latest" }));
    assert.ok(rules(checkWiring(real, dir)).includes("W03"));
    fs.writeFileSync(path.join(dir, ".claude-plugin", "plugin.json"), JSON.stringify({ version: "0.1.0" }));

    fs.writeFileSync(path.join(dir, "agents", "stray.md"), "---\nname: stray\n---\n");
    const stray = checkWiring(real, dir);
    assert.deepEqual(stray.map((r) => [r.rule, r.level]), [["W04", "WARN"]]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("E01 env warning", () => {
  assert.deepEqual(checkEnv({}), []);
  for (const v of ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_EFFORT_LEVEL"]) {
    const res = checkEnv({ [v]: "x" });
    assert.equal(res.length, 1);
    assert.equal(res[0].rule, "E01");
    assert.equal(res[0].level, "WARN");
  }
});

test("O01 online checks against a local server", async () => {
  const data = Object.values(real.models)
    .filter((m) => m.backend === "openrouter" && m.slug !== "google/gemini-4-argon")
    .map((m) => ({ id: m.slug, created: 0, reasoning: { supported_efforts: m.supported_efforts, mandatory: m.mandatory_reasoning, default_effort: m.default_effort } }));
  data.find((m) => m.id === "openai/gpt-6-luna").reasoning.supported_efforts = ["low"];
  data.push({ id: "openai/gpt-7-new", created: Date.parse("2026-12-01") / 1000 });
  const server = http.createServer((_, res) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ data })); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${server.address().port}/models`;
    const res = await fetch(url);
    const results = checkOnline(real, await res.json());
    assert.ok(results.some((r) => r.level === "ERROR" && r.rule === "O01" && r.message.includes("google/gemini-4-argon")));
    assert.ok(results.some((r) => r.level === "WARN" && r.message.includes("gpt-6-luna") && r.message.includes("supported_efforts")));
    assert.ok(results.some((r) => r.level === "WARN" && r.message.includes("may include unrelated models") && r.message.includes("openai/gpt-7-new")));

    // Same server through main() and ROUTER_MODELS_URL; exit 1 because of the missing slug.
    const lines = [];
    const orig = console.log;
    console.log = (l) => lines.push(l);
    let code;
    try { code = await main(["--online"], { ROUTER_MODELS_URL: url }); } finally { console.log = orig; }
    assert.equal(code, 1);
    assert.ok(lines.some((l) => l.startsWith("ERROR O01")));
  } finally {
    server.close();
  }
});

test("CLI exits 0 on the real registry and 1 on a broken one", () => {
  const clean = { ...process.env };
  for (const v of ["CLAUDE_CODE_SUBAGENT_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL_FORCE", "CLAUDE_CODE_EFFORT_LEVEL"]) delete clean[v];
  const ok = spawnSync(process.execPath, [script], { env: clean, encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /0 errors/);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "router-cli-"));
  try {
    const broken = clone();
    delete broken.routes;
    const file = path.join(dir, "routes.json");
    fs.writeFileSync(file, JSON.stringify(broken));
    const bad = spawnSync(process.execPath, [script, "--registry", file], { env: clean, encoding: "utf8" });
    assert.equal(bad.status, 1, bad.stdout + bad.stderr);
    assert.match(bad.stdout, /ERROR R01/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
