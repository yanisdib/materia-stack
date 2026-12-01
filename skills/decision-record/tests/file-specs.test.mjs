import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { detectRemote, loadSpec, main, orderByDependency, parseArgs, renderBody } from "../scripts/file-specs.mjs";

const TEMPLATE = fs.readFileSync(new URL("../references/spec-template.md", import.meta.url), "utf8");
const GOOD = TEMPLATE.split("## Filled example")[1].match(/````markdown\n([\s\S]*?)\n````/)[1];
const spec = (id, { deps = [], title = `Spec ${id}`, extra = "" } = {}) =>
  GOOD.replace("spec: 014", `spec: ${id}`)
    .replace("title: Session store over Redis", `title: ${title}`)
    .replace("depends_on: []", `depends_on: [${deps.join(", ")}]`)
    .concat(extra);

const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "decision-record-test-"));

function write(root, name, text) {
  const dir = path.join(root, "specs", "draft");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return file;
}

test("parseArgs reads both flag spellings and collects the files", () => {
  const { files, opts } = parseArgs(["--tracker", "glab", "--repo=group/app", "--execute", "a.md", "b.md"]);
  assert.deepEqual(files, ["a.md", "b.md"]);
  assert.equal(opts.tracker, "glab");
  assert.equal(opts.repo, "group/app");
  assert.equal(opts.execute, true);
  assert.throws(() => parseArgs(["--wat"]), /unknown flag --wat/);
});

test("detectRemote maps a remote URL to a tracker and a slug", () => {
  assert.deepEqual(detectRemote("git@github.com:owner/repo.git"), { tracker: "gh", repo: "owner/repo", host: "github.com" });
  assert.deepEqual(detectRemote("https://gitlab.example.com/group/sub/app.git"), {
    tracker: "glab",
    repo: "group/sub/app",
    host: "gitlab.example.com",
  });
  assert.deepEqual(detectRemote(""), {});
});

test("loadSpec reads the fields the filing needs", () => {
  const root = tmpRoot();
  const file = write(root, "014-session-store.md", GOOD);
  const s = loadSpec(file);
  assert.equal(s.id, "014");
  assert.equal(s.title, "Session store over Redis");
  assert.equal(s.status, "draft");
  assert.deepEqual(s.labels, ["feature", "auth"]);
  assert.ok(!s.body.startsWith("---"), "the frontmatter is stripped from the body");
  assert.ok(s.body.startsWith("# 014 —"));
  fs.rmSync(root, { recursive: true, force: true });
});

test("orderByDependency puts parents first", () => {
  const specs = [
    { id: "003", dependsOn: ["001"] },
    { id: "001", dependsOn: [] },
    { id: "002", dependsOn: ["001"] },
  ];
  assert.deepEqual(orderByDependency(specs).map((s) => s.id), ["001", "002", "003"]);
});

test("orderByDependency refuses a cycle and an unfiled outside dependency", () => {
  const cycle = [
    { id: "001", dependsOn: ["002"] },
    { id: "002", dependsOn: ["001"] },
  ];
  assert.throws(() => orderByDependency(cycle), /dependency cycle/);
  const outside = [{ id: "002", dependsOn: ["001"] }];
  assert.throws(() => orderByDependency(outside), /depends on 001, which is neither filed nor among the specs given/);
  const filed = new Map([["001", { url: "https://x/issues/7", number: "7", ref: "#7" }]]);
  assert.deepEqual(orderByDependency(outside, filed).map((s) => s.id), ["002"]);
});

test("renderBody links the dependencies and the spec file, without the frontmatter", () => {
  const s = { id: "015", type: "feature", dependsOn: ["014"], body: "# 015 — Swap the middleware\n\nbody" };
  const refs = new Map([["014", { url: "https://x/issues/7", number: "7", ref: "#7" }]]);
  const out = renderBody(s, refs, "specs/filed/015-swap.md");
  assert.match(out, /\*\*Spec 015\*\* · type: feature · depends on #7 · source of truth: `specs\/filed\/015-swap\.md`/);
  assert.ok(!out.includes("---\nspec:"));
  assert.ok(out.includes("# 015 — Swap the middleware"));
  const noDeps = renderBody({ ...s, dependsOn: [] }, new Map(), "specs/filed/015-swap.md");
  assert.ok(!noDeps.includes("depends on"));
});

test("the plan orders the specs and files nothing", () => {
  const root = tmpRoot();
  write(root, "014-session-store.md", spec("014"));
  write(root, "015-middleware.md", spec("015", { deps: ["014"], title: "Swap the middleware" }));
  const lines = [];
  const code = main(["--tracker", "gh", "--repo", "owner/repo", "--root", root, path.join(root, "specs/draft/015-middleware.md"), path.join(root, "specs/draft/014-session-store.md")], (l) => lines.push(l));
  const out = lines.join("\n");
  assert.equal(code, 0);
  assert.match(out, /1\. 014 .*\n.*2\. 015 /);
  assert.match(out, /Plan only\. Nothing was filed\./);
  assert.ok(!fs.existsSync(path.join(root, "specs", "filed")), "no spec was moved");
  fs.rmSync(root, { recursive: true, force: true });
});

test("an open question blocks filing before anything leaves the machine", () => {
  const root = tmpRoot();
  const blocked = spec("014").replace("## Open questions\n\nNone.", "## Open questions\n\n- Which TTL? Product must answer.");
  write(root, "014-session-store.md", blocked);
  const lines = [];
  const code = main(["--tracker", "gh", "--root", root, "--execute", path.join(root, "specs/draft/014-session-store.md")], (l) => lines.push(l));
  assert.equal(code, 1);
  const out = lines.join("\n");
  assert.match(out, /BLOCKED .*SP05/);
  assert.match(out, /Nothing was filed/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a structural error blocks filing", () => {
  const root = tmpRoot();
  write(root, "014-session-store.md", spec("014").replace("## Boundaries", "## Guardrails"));
  const lines = [];
  const code = main(["--tracker", "gh", "--root", root, "--execute", path.join(root, "specs/draft/014-session-store.md")], (l) => lines.push(l));
  assert.equal(code, 1);
  assert.match(lines.join("\n"), /BLOCKED .*SP03/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("a spec that is already filed is skipped", () => {
  const root = tmpRoot();
  const filed = spec("014").replace("status: draft", "status: filed").replace("tracker:", "tracker: https://github.com/owner/repo/issues/7");
  const file = write(root, "014-session-store.md", filed);
  const lines = [];
  const code = main(["--tracker", "gh", "--root", root, "--execute", file], (l) => lines.push(l));
  assert.equal(code, 0);
  assert.match(lines.join("\n"), /SKIP 014 is already filed/);
  assert.match(lines.join("\n"), /nothing to file/);
  fs.rmSync(root, { recursive: true, force: true });
});

test("an unknown tracker stops before any command runs", () => {
  const lines = [];
  assert.equal(main(["--tracker", "jira", "x.md"], (l) => lines.push(l)), 2);
  assert.match(lines.join("\n"), /unknown tracker "jira"/);
});
