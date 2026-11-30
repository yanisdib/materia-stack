import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkSkill, parseFrontmatter, main } from "../scripts/check-skill.mjs";

const skillDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const rules = (res) => res.map((r) => `${r.level} ${r.rule}`);

const GOOD = {
  "SKILL.md": "---\nname: demo-skill\ndescription: Formats demo files. Use when the user mentions demo files.\n---\n\nRead [references/guide.md](references/guide.md). Run `scripts/run.sh`.\n",
  "references/guide.md": "# Guide\n\nShort.\n",
  "scripts/run.sh": "echo ok\n",
};

function fixture(files, dirName = "demo-skill") {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "check-skill-"));
  const dir = path.join(root, dirName);
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

const withSkill = (edit) => ({ ...GOOD, "SKILL.md": edit(GOOD["SKILL.md"]) });

test("this skill passes its own checker", () => {
  assert.deepEqual(checkSkill(skillDir), []);
});

test("a clean fixture has no findings", () => {
  assert.deepEqual(checkSkill(fixture(GOOD)), []);
});

const cases = {
  "ERROR F01": () => fixture({ "SKILL.md": "no frontmatter\n" }),
  "ERROR F02": () => fixture(withSkill((s) => s.replace("name: demo-skill", "name: Demo_Skill")), "Demo_Skill"),
  "ERROR F03": () => fixture(withSkill((s) => s.replace("name: demo-skill", "name: demo--skill")), "demo--skill"),
  "ERROR F04": () => fixture(withSkill((s) => s.replace("name: demo-skill", "name: claude-demo")), "claude-demo"),
  "ERROR F05": () => fixture(GOOD, "other-dir"),
  "WARN F06": () => fixture(withSkill((s) => s.replace("name: demo-skill", "name: utils")), "utils"),
  "ERROR F07": () => fixture(withSkill((s) => s.replace(/description: .*/, `description: ${"x".repeat(1025)} Use when x.`))),
  "WARN F08": () => fixture(withSkill((s) => s.replace(/description: .*/, "description: Formats demo files."))),
  "WARN F09": () => fixture(withSkill((s) => s.replace(/description: .*/, "description: I can help you format files. Use when formatting."))),
  "ERROR B01": () => fixture(withSkill((s) => s + "line\n".repeat(500))),
  "ERROR B02": () => fixture(withSkill((s) => s + "See [missing](references/missing.md).\n")),
  "WARN B03": () => fixture({ ...GOOD, "references/guide.md": "See [more](more.md).\n", "references/more.md": "x\n" }),
  "WARN B04": () => fixture({ ...GOOD, "references/guide.md": "# Guide\n" + "text\n".repeat(120) }),
  "WARN B05": () => fixture(withSkill((s) => s + "Open scripts\\run.sh first.\n")),
  "WARN B08": () => fixture({ ...GOOD, "notes.md": "orphan\n" }),
  "WARN C03": () => fixture(withSkill((s) => s + "Before August 2025, use the old API.\n")),
  "WARN P01": () => fixture(withSkill((s) => s + "Call AskUserQuestion to confirm.\n")),
};

for (const [expected, make] of Object.entries(cases)) {
  test(`detects ${expected}`, () => {
    assert.ok(rules(checkSkill(make())).includes(expected), rules(checkSkill(make())).join(", "));
  });
}

test("vendor names given as examples pass P01", () => {
  const dir = fixture(withSkill((s) => s + "Ask with your question tool, such as AskUserQuestion in Claude Code.\n"));
  assert.deepEqual(checkSkill(dir), []);
});

test("fenced code is not scanned for prose rules", () => {
  const dir = fixture(withSkill((s) => s + "```\nBefore August 2025 call AskUserQuestion\n```\n"));
  assert.deepEqual(checkSkill(dir), []);
});

test("folded block descriptions parse", () => {
  const fm = parseFrontmatter("---\nname: a\ndescription: >\n  Does x.\n  Use when y.\n---\n");
  assert.equal(fm.fields.description, "Does x. Use when y.");
});

test("main exits 1 on errors, 0 when clean, 2 without arguments", () => {
  const quiet = () => {};
  assert.equal(main([fixture(GOOD, "other-dir")], quiet), 1);
  assert.equal(main([fixture(GOOD)], quiet), 0);
  assert.equal(main([], quiet), 2);
});
