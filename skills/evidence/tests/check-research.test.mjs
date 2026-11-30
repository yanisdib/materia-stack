import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkResearch, main } from "../scripts/check-research.mjs";

const GOOD = `# Walking and mortality: research

Researched: 2026-11-30. Question: Does daily step count lower mortality in adults?

## Summary

- At least 7,000 steps a day goes with lower all-cause mortality in middle-aged adults. [S1][S2]

## Scope

Adults aged 18 and over, cohort studies and meta-analyses from 2015 onward.

## Findings

### Step count and mortality

- **C1. Adults who walk at least 7,000 steps a day have lower all-cause mortality than those who walk fewer.** Verdict: confirmed. A cohort and a meta-analysis agree. [S1][S2]

An observational result shows an association, not a cause. [S1]

| Steps a day | Relative risk |
|---|---|
| 7,000 or more | 0.3 to 0.5 [S1] |

## Practitioner experience

- **P1. A sports physician reports that patients keep targets near 7,000 steps.** Verdict: backed. One vetted practitioner. [S3][S1]

## Contested and refuted claims

- **X1. Benefits stop above 10,000 steps a day.** Verdict: contested. One cohort found a plateau and a meta-analysis did not. [S1][S2]

## Limits of the evidence

- No randomized trial tests step counts against mortality. Searched: PubMed and Cochrane for "step count randomized mortality", 2015 to 2026.

## Sources

- **[S1]** Paluch AE, et al., *Steps per Day and All-Cause Mortality*, JAMA Network Open, 2021. Type: cohort study. Tier: 2. URL: https://doi.org/10.1001/jamanetworkopen.2021.24516 Accessed: 2026-11-30. Note: the cohort.
- **[S2]** Example B, *A meta-analysis*, The Lancet Public Health, 2022. Type: meta-analysis. Tier: 1. URL: https://example.org/meta Accessed: 2026-11-30. Note: the synthesis.
- **[S3]** Example C, *Talk on step targets*, Sports Medicine Conference, 2024. Type: talk. Tier: 4. URL: https://example.org/talk Accessed: 2026-11-30. Note: physician; role confirmed on hospital page.
`;

const rules = (text) => checkResearch(text).map((f) => `${f.level} ${f.rule}`);

test("the good fixture passes", () => {
  assert.deepEqual(checkResearch(GOOD), []);
});

test("the template's filled example has the claim and source formats the check reads", () => {
  const template = fs.readFileSync(new URL("../references/document-template.md", import.meta.url), "utf8");
  const example = template.split("## Filled example")[1].match(/```markdown\n([\s\S]*?)```/)[1];
  const doc = GOOD.replace(/- \*\*C1\.[^\n]*/, example.split("\n\n")[0])
    .replace(/- \*\*P1\.[^\n]*/, example.split("\n\n")[1].replace("[S9][S6]", "[S3][S1]"))
    .replace(/- \*\*\[S1\]\*\*[^\n]*/, example.split("\n\n")[2].trim().replace("[S6]", "[S1]"));
  assert.deepEqual(rules(doc.replaceAll("[S6]", "[S1]")), []);
});

const cases = {
  "missing section": [(d) => d.replace(/## Limits of the evidence[\s\S]*?(?=## Sources)/, ""), "ERROR D01"],
  "sections out of order": [(d) => d.replace("## Summary", "## Scope_tmp").replace("## Scope\n", "## Summary\n").replace("## Scope_tmp", "## Scope"), "ERROR D01"],
  "bad researched date": [(d) => d.replace("Researched: 2026-11-30", "Researched: 2026-13-40"), "ERROR D01"],
  "uncited statement": [(d) => d.replace("not a cause. [S1]", "not a cause."), "ERROR D02"],
  "uncited table row": [(d) => d.replace("0.3 to 0.5 [S1]", "0.3 to 0.5"), "ERROR D02"],
  "unknown source": [(d) => d.replace("not a cause. [S1]", "not a cause. [S9]"), "ERROR D02"],
  "wrong verdict for section": [(d) => d.replace("Verdict: confirmed", "Verdict: consistent"), "ERROR D03"],
  "duplicate claim id": [(d) => d.replace("**P1.", "**C1."), "ERROR D03"],
  "confirmed on one source": [(d) => d.replace("agree. [S1][S2]", "agree. [S1]"), "ERROR D04"],
  "practitioner without tier 4": [(d) => d.replace("practitioner. [S3][S1]", "practitioner. [S1]"), "ERROR D04"],
  "source without tier": [(d) => d.replace("Tier: 4.", "Tier: high."), "ERROR D05"],
  "source without url": [(d) => d.replace("URL: https://example.org/talk", "URL: none"), "ERROR D05"],
  "unused source": [(d) => d + "- **[S4]** Example D, *Unused*, Outlet, 2020. Type: report. Tier: 3. URL: https://example.org/d Accessed: 2026-11-30. Note: unused.\n", "WARN D06"],
  "limit without search": [(d) => d.replace(/ Searched: [^\n]*/, ""), "ERROR D07"],
  "placeholder left": [(d) => d.replace("Question: Does", "Question: <question> Does"), "ERROR D08"],
  "template url placeholder left": [(d) => d.replace("URL: https://example.org/talk", "URL: <DOI link or URL>"), "ERROR D08"],
};

test("comparison signs in statistics are not placeholders", () => {
  const doc = GOOD.replace("not a cause. [S1]", "not a cause, with p < 0.05 and n > 100. [S1]");
  assert.deepEqual(rules(doc), []);
});

test("the unfilled template fails the check", () => {
  const template = fs.readFileSync(new URL("../references/document-template.md", import.meta.url), "utf8");
  const blank = template.split("## Template")[1].match(/```markdown\n([\s\S]*?)```/)[1];
  assert.ok(rules(blank).includes("ERROR D08"));
});

for (const [name, [edit, expected]] of Object.entries(cases)) {
  test(`${name} reports ${expected}`, () => {
    assert.ok(rules(edit(GOOD)).includes(expected), rules(edit(GOOD)).join("\n"));
  });
}

test("a None line is allowed in practitioner experience but not in findings", () => {
  const doc = GOOD.replace(/- \*\*P1\.[^\n]*/, "None found after the searches listed in Scope.");
  assert.ok(!rules(doc).some((r) => r.startsWith("ERROR")), rules(doc).join("\n"));
  assert.ok(rules(GOOD.replace(/- \*\*C1\.[^\n]*/, "None.")).includes("ERROR D01"));
});

test("main exits 2 on a missing file, 1 on errors and 0 when clean", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-research-"));
  const good = path.join(dir, "good.md");
  const bad = path.join(dir, "bad.md");
  fs.writeFileSync(good, GOOD);
  fs.writeFileSync(bad, GOOD.replace("Tier: 4.", ""));
  const log = console.log;
  const error = console.error;
  console.log = console.error = () => {};
  try {
    assert.equal(main([path.join(dir, "missing.md")]), 2);
    assert.equal(main([bad]), 1);
    assert.equal(main([good]), 0);
  } finally {
    console.log = log;
    console.error = error;
  }
});
