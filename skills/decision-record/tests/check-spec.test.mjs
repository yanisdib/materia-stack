import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkSpec, fences, parseFrontmatter, SECTIONS } from "../scripts/check-spec.mjs";

// The filled example in the template is the fixture: if it drifts, the tests fail.
const TEMPLATE = fs.readFileSync(new URL("../references/spec-template.md", import.meta.url), "utf8");
const GOOD = TEMPLATE.split("## Filled example")[1].match(/````markdown\n([\s\S]*?)\n````/)[1];
const opts = { exists: () => true, specNumbers: [] };
const run = (text, o = {}) => checkSpec(text, { ...opts, ...o });
const rules = (text, o) => run(text, o).map((f) => `${f.level} ${f.rule}`);

test("the template's filled example passes clean", () => {
  assert.deepEqual(run(GOOD), []);
});

test("the template documents every section the check requires", () => {
  for (const s of SECTIONS) assert.ok(TEMPLATE.includes(`\`## ${s}\``), `${s} is not in the section table`);
});

test("SP01 wants frontmatter with the four keys", () => {
  assert.deepEqual(rules("# no frontmatter\n"), ["ERROR SP01"]);
  assert.ok(rules(GOOD.replace(/^title: .*$/m, "")).includes("ERROR SP01"));
  assert.ok(rules(GOOD.replace(/^spec: 014$/m, "spec: 14")).includes("ERROR SP01"));
});

test("SP02 pairs status with tracker and checks the vocabularies", () => {
  assert.ok(rules(GOOD.replace(/^status: draft$/m, "status: filed")).includes("ERROR SP02"));
  assert.ok(rules(GOOD.replace(/^tracker:$/m, "tracker: https://example.com/issues/1")).includes("ERROR SP02"));
  assert.ok(rules(GOOD.replace(/^type: feature$/m, "type: epic")).includes("ERROR SP02"));
  const ok = GOOD.replace(/^status: draft$/m, "status: filed").replace(/^tracker:$/m, "tracker: https://example.com/issues/1");
  assert.deepEqual(run(ok), []);
});

test("SP03 catches a missing, duplicated, empty or reordered section", () => {
  assert.ok(rules(GOOD.replace("## Boundaries", "## Guardrails")).includes("ERROR SP03"));
  assert.ok(rules(GOOD.replace("## Sources\n", "## Sources\n\n## Sources\n")).some((r) => r === "ERROR SP03"));
  const swapped = GOOD.replace(/## Scope/, "## Interfaces-TMP").replace(/## Interfaces/, "## Scope").replace("## Interfaces-TMP", "## Interfaces");
  assert.ok(rules(swapped).includes("ERROR SP03"));
  assert.ok(rules(GOOD.replace(/## Open questions\n\nNone\./, "## Open questions\n")).includes("ERROR SP03"));
});

test("SP04 catches placeholders but leaves angle brackets inside code alone", () => {
  assert.ok(rules(GOOD.replace("## Context\n", "## Context\n\nTODO: write this.\n")).includes("ERROR SP04"));
  assert.ok(rules(GOOD.replace("Node 22", "Node <version>")).includes("ERROR SP04"));
  assert.deepEqual(run(GOOD.replace("Node 22", "Node `<version>` 22")), []);
});

test("SP04 exempts the open questions section, where naming the gap is the job", () => {
  const quoted = GOOD.replace(
    "## Open questions\n\nNone.",
    '## Open questions\n\n- Search engine: the plan says "Postgres tsvector or an external engine, TBD". The platform lead must answer; blocks ## Interfaces and AC1.',
  );
  assert.deepEqual(rules(quoted), ["WARN SP05"], "a TBD quoted in open questions is not a placeholder");
  assert.ok(rules(GOOD.replace("Node 22, TypeScript 5.6", "Node TBD, TypeScript 5.6")).includes("ERROR SP04"), "a TBD elsewhere still fails");
});

test("SP05 warns while an open question remains", () => {
  const open = GOOD.replace("## Open questions\n\nNone.", "## Open questions\n\n- Which TTL? Product must answer; blocks AC1.");
  assert.deepEqual(rules(open), ["WARN SP05"]);
});

test("SP06 wants a renderable diagram in each of the two sections", () => {
  assert.ok(rules(GOOD.replace(/```mermaid\nflowchart LR/, "```\nflowchart LR")).includes("ERROR SP06"));
  assert.ok(rules(GOOD.replace("flowchart LR", "C4Context")).includes("ERROR SP06"));
  assert.ok(rules(GOOD.replace('MW["auth middleware<br/>(unchanged, spec 015)"]', 'MW["auth middleware')).includes("ERROR SP06"));
  assert.ok(rules(GOOD.replace("sequenceDiagram", "flowchart TD")).includes("WARN SP06"));
});

test("SP07 wants three numbered, verifiable criteria", () => {
  const two = GOOD.replace(/^AC[3-7]\..*$/gm, "").replace(/\n{3,}/g, "\n\n");
  assert.ok(rules(two).includes("ERROR SP07"));
  assert.ok(rules(GOOD.replace("AC2.", "AC9.")).includes("ERROR SP07"));
  assert.ok(rules(GOOD.replace(/^AC2\..*$/m, "AC2. The lookup is fast and robust.")).includes("ERROR SP07"));
  assert.ok(rules(GOOD.replace(/^AC2\..*$/m, "AC2. WHEN get is called with an expired token, THE SYSTEM SHALL respond gracefully.")).includes("ERROR SP07"));
});

test("SP08 wants a fenced block where an implementer copies and runs", () => {
  const noCommands = GOOD.replace(/## Verification\n\n```sh[\s\S]*?```/, "## Verification\n\nRun the tests.");
  assert.ok(rules(noCommands).includes("ERROR SP08"));
});

test("SP09 warns on a path that does not exist unless the line says (new)", () => {
  const found = checkSpec(GOOD, { ...opts, exists: (p) => p !== "src/config/index.ts" });
  assert.deepEqual(found.map((f) => `${f.level} ${f.rule}`), ["WARN SP09"]);
  assert.match(found[0].message, /src\/config\/index\.ts/);
  const marked = GOOD.replace("4. `src/config/index.ts`:", "4. `src/config/index.ts` (new):");
  assert.deepEqual(checkSpec(marked, { ...opts, exists: (p) => p !== "src/config/index.ts" }), []);
});

test("SP10 refuses a body past the tracker's limit", () => {
  const huge = GOOD.replace("## Sources", `${"filler sentence about nothing. ".repeat(2200)}\n\n## Sources`);
  assert.ok(rules(huge).includes("ERROR SP10"));
});

test("SP11 checks the dependency numbers", () => {
  assert.ok(rules(GOOD.replace("depends_on: []", "depends_on: [013]"), { specNumbers: [] }).includes("WARN SP11"));
  assert.deepEqual(run(GOOD.replace("depends_on: []", "depends_on: [013]"), { specNumbers: ["013"] }), []);
  assert.ok(rules(GOOD.replace("depends_on: []", "depends_on: [014]"), { specNumbers: ["014"] }).includes("ERROR SP11"));
  assert.ok(rules(GOOD.replace("depends_on: []", "depends_on: [next]")).includes("WARN SP11"));
});

test("SP12 wants every decision to cite a source", () => {
  const noSource = GOOD.replace("| Sessions live in Redis with a 14-day TTL | docs/adr/0007-session-tokens.md |", "| Sessions live in Redis with a 14-day TTL |  |");
  assert.ok(rules(noSource).includes("ERROR SP12"));
  const noRows = GOOD.replace(/## Decisions carried\n\n[\s\S]*?\n\n## Scope/, "## Decisions carried\n\nNothing to carry.\n\n## Scope");
  assert.ok(rules(noRows).includes("ERROR SP12"));
  const noSources = GOOD.replace(/## Sources\n\n[\s\S]*$/, "## Sources\n\nSee the thread.\n");
  assert.ok(rules(noSources).includes("ERROR SP12"));
});

test("SP13 warns when the halves a reader scans for are missing", () => {
  assert.ok(rules(GOOD.replace("Out of scope:", "Excluded:")).includes("WARN SP13"));
  assert.ok(rules(GOOD.replace("- Ask first:", "- Maybe:")).includes("WARN SP13"));
});

test("a spike carries its own nine sections, and no criteria or diagrams", () => {
  const SPIKE = TEMPLATE.split("### A filled spike")[1].match(/````markdown\n([\s\S]*?)\n````/)[1];
  assert.deepEqual(run(SPIKE), [], "the filled spike passes clean");
  assert.ok(!SPIKE.includes("## Acceptance criteria"), "a spike has no acceptance criteria");
  assert.ok(!SPIKE.includes("```mermaid"), "a spike needs no diagram");
  // The same file typed as a feature fails: it is missing the sections that specify work.
  const asFeature = SPIKE.replace("type: spike", "type: feature");
  const found = rules(asFeature);
  assert.ok(found.filter((r) => r === "ERROR SP03").length >= 5, "the feature form wants its missing sections");
  // And a feature spec's sections are not accepted in a spike.
  assert.ok(rules(GOOD.replace("type: feature", "type: spike")).includes("ERROR SP03"));
});

test("SP14 catches a spec that defers the work it is meant to specify", () => {
  const hollow = GOOD.replace(
    /## Implementation steps\n\n[\s\S]*?\n\n## Verification/,
    "## Implementation steps\n\n1. Once the engine is decided, see open question 1.\n\n## Verification",
  );
  const found = rules(hollow);
  assert.ok(found.includes("WARN SP14"), `expected SP14, got ${found.join(", ")}`);
  const ifaces = GOOD.replace(/## Interfaces\n\n[\s\S]*?\n\n## Environment/, "## Interfaces\n\n```ts\n// pending the decision in open question 2\n```\n\n## Environment");
  assert.ok(rules(ifaces).includes("WARN SP14"));
  // A spike may defer: that is what it is for.
  const SPIKE = TEMPLATE.split("### A filled spike")[1].match(/````markdown\n([\s\S]*?)\n````/)[1];
  assert.ok(!rules(SPIKE).some((r) => r.endsWith("SP14")));
});

test("SP07's floor becomes a warning while a question is open, so no criterion is invented", () => {
  const two = GOOD.replace(/^AC[3-7]\..*$/gm, "").replace(/\n{3,}/g, "\n\n");
  assert.ok(rules(two).includes("ERROR SP07"), "a fileable spec still needs three");
  const open = two.replace("## Open questions\n\nNone.", "## Open questions\n\n- Expiry semantics: the ADR does not say. Platform lead must answer.");
  const found = rules(open);
  assert.ok(found.includes("WARN SP07"), `expected a warning, got ${found.join(", ")}`);
  assert.ok(!found.includes("ERROR SP07"));
});

test("SP09 accepts a path another spec in the batch creates", () => {
  // src/redis/client.ts is cited as existing, so a spec naming it warns when it is absent.
  const missing = (p) => p !== "src/redis/client.ts";
  assert.ok(
    checkSpec(GOOD, { ...opts, exists: missing }).some((f) => f.rule === "SP09"),
    "a path that is neither present nor declared new warns",
  );
  assert.deepEqual(
    checkSpec(GOOD, { ...opts, exists: missing, newPaths: ["src/redis/client.ts"] }),
    [],
    "a path an earlier spec in the batch creates does not warn",
  );
  // The marker takes a spec number, for a file created by a spec this one depends on.
  const inOther = GOOD.replace("Existing, used as-is from `src/redis/client.ts`:", "From `src/redis/client.ts` (new in 013):");
  assert.deepEqual(checkSpec(inOther, { ...opts, exists: missing }), [], "(new in 013) reads as new");
});

test("the frontmatter parser reads inline and block lists", () => {
  const f = parseFrontmatter(GOOD).fields;
  assert.deepEqual(f.labels, ["feature", "auth"]);
  assert.deepEqual(f.sources, ["docs/adr/0007-session-tokens.md", "docs/plans/auth-rewrite.md"]);
  assert.deepEqual(f.depends_on, []);
  assert.equal(f.tracker, "");
});

test("the fence reader keeps a nested fence inside its outer block", () => {
  const blocks = fences(["````markdown", "```mermaid", "flowchart LR", "```", "````", "text"]);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].lang, "markdown");
  assert.ok(blocks[0].body.includes("flowchart LR"));
});
