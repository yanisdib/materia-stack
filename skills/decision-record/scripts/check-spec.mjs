#!/usr/bin/env node
// Checks spec files against the structure in references/spec-template.md.
// Zero dependencies, Node >= 18. Usage: check-spec.mjs <spec.md> [...]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The fourteen sections of a spec that specifies work, in the order an implementer reads them.
export const SECTIONS = [
  "Context",
  "Decisions carried",
  "Scope",
  "Feature map",
  "Behavior",
  "Interfaces",
  "Environment",
  "Invariants and constraints",
  "Acceptance criteria",
  "Implementation steps",
  "Verification",
  "Boundaries",
  "Open questions",
  "Sources",
];

// A spike answers a question instead of specifying work, so it carries nine sections and no
// interfaces, diagrams or acceptance criteria: there is nothing settled yet to specify.
export const SPIKE_SECTIONS = [
  "Context",
  "Decisions carried",
  "Scope",
  "Question",
  "How to answer it",
  "Done when",
  "Boundaries",
  "Open questions",
  "Sources",
];

const STATUSES = ["draft", "filed"];
const TYPES = ["feature", "fix", "chore", "spike"];
const MIN_CRITERIA = 3; // a happy path, a failure and an edge case at the very least
const BODY_MAX = 60000; // GitHub rejects an issue body over 65,536 characters; this leaves headroom
// Diagram kinds that render on both GitHub and GitLab. Experimental kinds are left out on purpose.
const DIAGRAMS = ["flowchart", "graph", "sequenceDiagram", "stateDiagram-v2", "erDiagram", "classDiagram", "gantt", "pie"];
const PLACEHOLDER = /(\bTODO\b|\bTBD\b|\bFIXME\b|\bXXX\b|NEEDS CLARIFICATION|\?{3}|<[A-Za-z][A-Za-z0-9 _.|/-]*>)/;
// Words that make a criterion unverifiable: no command settles them.
const VAGUE = /\b(fast|slow|robust|properly|correctly|as expected|user-friendly|intuitive|seamless|scalable|efficient|performant|gracefully|reasonable|appropriate|nicely|clean|modern)\b/i;
const EARS = /\b(WHEN|WHILE|WHERE|IF)\b[\s\S]*\bSHALL\b|\bTHE SYSTEM SHALL\b/;
// A section that defers its content to a question that is still open: the spec looks complete and is hollow.
const DEFERRED = /\b(open question|OQ\s*\d|see question|undecided|not yet decided|to be decided|once .{0,30}is decided|depends on the answer|pending the (answer|decision))\b/i;
const GWT = /\bGiven\b[\s\S]*\bWhen\b[\s\S]*\bThen\b/;
// A repository path: a known top folder or any dotted file name, with a slash in it.
const REPO_PATH = /(?:^|[\s`"'(,:=])((?:\.?[\w@.-]+\/)+[\w@.-]+\.[A-Za-z0-9]{1,6})(?=$|[\s`"'),:;])/g;
const URLISH = /^(https?:|\/\/|[a-z]+:\/\/)/i;
// "(new)", and "(new in 001)" for a file an earlier spec in the same batch creates.
const NEW_MARKER = /\(new\b[^)]*\)/i;

function collector() {
  const out = [];
  const add = (level) => (rule, line, message) => out.push({ level, rule, line, message });
  return { out, err: add("ERROR"), warn: add("WARN") };
}

// Minimal YAML subset: `key: value`, inline [a, b] lists, and `- item` block lists.
export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end === -1) return null;
  const fields = {};
  let key = null;
  for (let i = 1; i < end; i++) {
    const item = lines[i].match(/^\s+-\s*(.*)$/);
    if (item && key) {
      if (!Array.isArray(fields[key])) fields[key] = [];
      fields[key].push(item[1].trim().replace(/^["']|["']$/g, ""));
      continue;
    }
    const m = lines[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!m) continue;
    key = m[1];
    let value = m[2].trim();
    if (/^\[.*\]$/.test(value)) {
      value = value
        .slice(1, -1)
        .split(",")
        .map((v) => v.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean);
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1);
    }
    fields[key] = value;
  }
  return { fields, bodyStart: end + 1, lines };
}

// Splits the body into { heading, start, end, lines }, start being the heading's line number.
function sections(bodyLines, offset) {
  const found = [];
  for (const [i, line] of bodyLines.entries()) {
    const m = line.match(/^##\s+(.+?)\s*$/);
    if (m) found.push({ heading: m[1], index: i, start: i + 1 + offset });
  }
  return found.map((s, n) => {
    const stop = n + 1 < found.length ? found[n + 1].index : bodyLines.length;
    return { ...s, lines: bodyLines.slice(s.index + 1, stop), end: stop + offset };
  });
}

const stripInlineCode = (line) => line.replace(/`[^`]*`/g, "``");

// Yields [lineNumber, text] for lines outside fenced blocks; fences() yields the blocks.
function* proseLines(lines, offset = 0) {
  let fence = null;
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^\s*(```+|~~~+)/);
    if (m) {
      if (!fence) fence = m[1];
      else if (m[1].startsWith(fence[0]) && m[1].length >= fence.length) fence = null;
      continue;
    }
    if (!fence) yield [i + 1 + offset, line];
  }
}

export function fences(lines) {
  const out = [];
  let open = null;
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^\s*(```+|~~~+)\s*([A-Za-z0-9_-]*)/);
    if (m) {
      if (!open) {
        open = { lang: m[2] || "", start: i, fence: m[1], body: [] };
        continue;
      }
      // Only a fence of the same character and at least the same length closes the block.
      if (m[1].startsWith(open.fence[0]) && m[1].length >= open.fence.length) {
        out.push(open);
        open = null;
        continue;
      }
    }
    if (open) open.body.push(line);
  }
  if (open) out.push(open);
  return out;
}

const text = (lines) => lines.join("\n");

function criteria(lines) {
  const out = [];
  for (const line of lines) {
    const m = line.match(/^\s*(?:[-*]\s*)?AC(\d+)\.\s*(.*)$/);
    if (m) out.push({ n: Number(m[1]), body: m[2] });
    else if (out.length && line.trim() && !/^\s*(```|~~~)/.test(line)) out.at(-1).body += ` ${line.trim()}`;
  }
  return out;
}

export function checkSpec(source, opts = {}) {
  const { out, err, warn } = collector();
  const exists = opts.exists ?? ((p) => fs.existsSync(path.join(opts.root ?? ".", p)));
  const specNumbers = opts.specNumbers ?? null;
  const fm = parseFrontmatter(source);
  if (!fm) {
    err("SP01", 1, "missing YAML frontmatter between --- lines");
    return out;
  }
  const f = fm.fields;
  const body = fm.lines.slice(fm.bodyStart);

  // SP01 / SP02: frontmatter
  for (const key of ["spec", "title", "status", "type"]) {
    if (!f[key]) err("SP01", 2, `frontmatter is missing ${key}`);
  }
  if (f.spec && !/^\d{3}$/.test(String(f.spec))) err("SP01", 2, `spec "${f.spec}" must be three digits`);
  if (f.status && !STATUSES.includes(f.status)) err("SP02", 2, `status "${f.status}" must be one of ${STATUSES.join(", ")}`);
  if (f.type && !TYPES.includes(f.type)) err("SP02", 2, `type "${f.type}" must be one of ${TYPES.join(", ")}`);
  const tracker = typeof f.tracker === "string" ? f.tracker : "";
  if (f.status === "filed" && !tracker) err("SP02", 2, "status is filed but there is no tracker URL");
  if (tracker && f.status !== "filed") err("SP02", 2, `tracker is set but status is "${f.status}"; set status: filed`);
  if (tracker && !URLISH.test(tracker)) err("SP02", 2, `tracker "${tracker}" is not a URL`);

  // SP03: the sections, once each, in order. A spike carries its own, shorter set.
  const isSpike = f.type === "spike";
  const required = isSpike ? SPIKE_SECTIONS : SECTIONS;
  const found = sections(body, fm.bodyStart);
  const headings = found.map((s) => s.heading);
  const byHeading = new Map(found.map((s) => [s.heading, s]));
  for (const want of required) {
    const n = headings.filter((h) => h === want).length;
    if (n === 0) err("SP03", fm.bodyStart + 1, `missing section "## ${want}"`);
    else if (n > 1) err("SP03", byHeading.get(want).start, `section "## ${want}" appears ${n} times`);
  }
  const order = headings.filter((h) => required.includes(h));
  const wanted = required.filter((s) => order.includes(s));
  for (const [i, h] of order.entries()) {
    if (h !== wanted[i]) {
      err("SP03", byHeading.get(h).start, `section "## ${h}" is out of order; expected "## ${wanted[i]}"`);
      break;
    }
  }
  for (const s of found) {
    if (required.includes(s.heading) && !text(s.lines).trim()) err("SP03", s.start, `section "## ${s.heading}" is empty`);
  }

  // SP04: placeholders left behind. "## Open questions" is exempt: naming the gap is its job,
  // and the input's own wording ("TBD", "needs a call") is what belongs there.
  const openQ = byHeading.get("Open questions");
  const exempt = openQ ? [openQ.start, openQ.end] : null;
  for (const [n, line] of proseLines(body, fm.bodyStart)) {
    if (exempt && n > exempt[0] && n <= exempt[1]) continue;
    const m = stripInlineCode(line).match(PLACEHOLDER);
    if (m) err("SP04", n, `placeholder "${m[1].trim()}" left in the spec; resolve it or move it to "## Open questions"`);
  }

  // SP05: open questions block filing
  const open = byHeading.get("Open questions");
  let questionsOpen = false;
  if (open) {
    const t = text(open.lines).trim();
    questionsOpen = Boolean(t) && !/^none\.?$/i.test(t);
    if (questionsOpen) warn("SP05", open.start, "open questions remain; filing is blocked until they are answered");
  }

  // SP06: the two diagrams
  const diagramIn = (name, prefer) => {
    const s = byHeading.get(name);
    if (!s) return;
    const blocks = fences(s.lines).filter((b) => b.lang === "mermaid");
    if (blocks.length === 0) {
      err("SP06", s.start, `"## ${name}" has no \`\`\`mermaid block`);
      return;
    }
    for (const b of blocks) {
      const first = b.body.find((l) => l.trim());
      const kind = (first ?? "").trim().split(/[\s;]/)[0];
      if (!DIAGRAMS.includes(kind)) {
        err("SP06", s.start + b.start + 1, `diagram kind "${kind}" is not one both trackers render; use one of ${DIAGRAMS.join(", ")}`);
      }
      const opens = text(b.body).split("[").length - 1;
      const closes = text(b.body).split("]").length - 1;
      if (opens !== closes) err("SP06", s.start + b.start + 1, "unbalanced [ ] in the diagram; it will render as raw text");
    }
    const kinds = blocks.map((b) => (b.body.find((l) => l.trim()) ?? "").trim().split(/[\s;]/)[0]);
    if (prefer && !kinds.includes(prefer)) warn("SP06", s.start, `"## ${name}" has no ${prefer}; ${kinds.join(", ")} answers a different question`);
  };
  if (!isSpike) {
    diagramIn("Feature map", "flowchart");
    diagramIn("Behavior", "sequenceDiagram");
  }

  // SP07: acceptance criteria. While a question is open the floor is a warning, not an error:
  // the spec cannot be filed anyway, and an error here would push the author to invent a criterion.
  const ac = isSpike ? null : byHeading.get("Acceptance criteria");
  if (ac) {
    const list = criteria(ac.lines);
    const floor = questionsOpen ? warn : err;
    if (list.length < MIN_CRITERIA) {
      floor("SP07", ac.start, `${list.length} acceptance criteria; a spec being filed needs at least ${MIN_CRITERIA}, covering a failure and an edge case. Never invent one: an unsettled behavior is an open question.`);
    }
    list.forEach((c, i) => {
      if (c.n !== i + 1) err("SP07", ac.start, `acceptance criteria are numbered ${list.map((x) => x.n).join(", ")}; number them AC1 upward with no gaps`);
    });
    for (const c of list) {
      if (!EARS.test(c.body) && !GWT.test(c.body)) {
        err("SP07", ac.start, `AC${c.n} is in neither EARS nor Given/When/Then form; rewrite it so one reading gives one pass or fail`);
      }
      const v = c.body.match(VAGUE);
      if (v) err("SP07", ac.start, `AC${c.n} says "${v[1]}"; replace it with the number or the observable behavior`);
    }
  }

  // SP08: the blocks an implementer copies from and runs
  for (const [name, what] of isSpike ? [] : [["Interfaces", "the exact shapes"], ["Verification", "the commands that prove the work"]]) {
    const s = byHeading.get(name);
    if (s && fences(s.lines).length === 0) err("SP08", s.start, `"## ${name}" has no fenced block; it must hold ${what}`);
  }

  // SP09: every path the spec names is real
  const pathsOn = (line) =>
    [...line.matchAll(REPO_PATH)]
      .map((m) => m[1])
      .filter((p) => !p.includes("<") && !p.includes("*") && !URLISH.test(p) && !p.startsWith(".."));
  // A path marked (new) or (new in <nnn>), here or in any spec passed in the same run, is a file the
  // work creates, so it is not expected to exist yet.
  const declaredNew = new Set([...(opts.newPaths ?? []), ...body.filter((l) => NEW_MARKER.test(l)).flatMap(pathsOn)]);
  const seen = new Set();
  for (const [n, line] of body.entries()) {
    for (const p of pathsOn(line)) {
      if (seen.has(p) || declaredNew.has(p)) continue;
      seen.add(p);
      if (!exists(p)) warn("SP09", n + 1 + fm.bodyStart, `path ${p} does not exist; fix it, or mark it (new), or (new in <nnn>) when another spec creates it`);
    }
  }

  // SP10: density, and the tracker's body limit
  if (source.length >= BODY_MAX) err("SP10", 1, `spec is ${source.length} characters; keep it under ${BODY_MAX} and split the unit instead`);

  // SP11: dependencies resolve
  const deps = Array.isArray(f.depends_on) ? f.depends_on : f.depends_on ? [f.depends_on] : [];
  for (const d of deps) {
    const id = String(d).trim();
    if (!/^\d{3}$/.test(id)) warn("SP11", 2, `depends_on "${id}" is not a three-digit spec number`);
    else if (specNumbers && !specNumbers.includes(id)) warn("SP11", 2, `depends_on ${id} matches no spec file under specs/`);
    else if (id === String(f.spec)) err("SP11", 2, "a spec cannot depend on itself");
  }

  // SP12: decisions are carried, not invented
  const dec = byHeading.get("Decisions carried");
  if (dec) {
    const rows = dec.lines.filter((l) => /^\s*\|/.test(l) && !/^\s*\|[\s|:-]+\|?\s*$/.test(l));
    const data = rows.slice(1);
    if (rows.length === 0) err("SP12", dec.start, '"## Decisions carried" must be a table of decision, source, and rejected alternative');
    else if (data.length === 0) {
      // A spike may legitimately have nothing settled yet; a spec that specifies work may not.
      (isSpike ? warn : err)("SP12", dec.start, '"## Decisions carried" has no rows; a spec with no decision to carry is not a spec');
    }
    for (const row of data) {
      const cells = row.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.length < 3) err("SP12", dec.start, `decision row "${cells[0] ?? row.trim()}" needs three cells: decision, source, rejected alternative`);
      else if (!cells[1]) err("SP12", dec.start, `decision "${cells[0]}" cites no source; a spec decides nothing on its own`);
    }
  }
  const src = byHeading.get("Sources");
  if (src && !src.lines.some((l) => /^\s*[-*]\s+\S/.test(l))) err("SP12", src.start, '"## Sources" must list the inputs, one per line');

  // SP14: a hollow spec. Interfaces and Implementation steps are what an implementer works from;
  // a spec that defers them to an open question looks complete and specifies nothing.
  if (!isSpike) {
    for (const name of ["Interfaces", "Implementation steps"]) {
      const s2 = byHeading.get(name);
      if (!s2) continue;
      const m = text(s2.lines).match(DEFERRED);
      if (m) {
        warn(
          "SP14",
          s2.start,
          `"## ${name}" defers to something undecided ("${m[0]}"); a ${f.type ?? "feature"} spec cannot specify work that is not settled. Make it a spike (type: spike), or answer the question first. Filing is blocked either way.`,
        );
      }
    }
  }

  // SP13: the halves a reader scans for
  const scope = byHeading.get("Scope");
  if (scope) {
    const t = text(scope.lines);
    for (const half of ["In scope", "Out of scope"]) {
      if (!new RegExp(half.replace(" ", "\\s+"), "i").test(t)) warn("SP13", scope.start, `"## Scope" has no "${half}" list`);
    }
  }
  const bounds = byHeading.get("Boundaries");
  if (bounds) {
    const t = text(bounds.lines);
    for (const key of ["Always", "Ask first", "Never"]) {
      if (!new RegExp(`${key.replace(" ", "\\s+")}`, "i").test(t)) warn("SP13", bounds.start, `"## Boundaries" has no "${key}" line`);
    }
  }
  return out;
}

// Spec numbers present under specs/, for the dependency check.
export function specNumbersIn(dir) {
  const out = [];
  for (const sub of [".", "draft", "filed"]) {
    const d = path.join(dir, sub);
    if (!fs.existsSync(d)) continue;
    for (const name of fs.readdirSync(d)) {
      const m = name.match(/^(\d{3})-.*\.md$/);
      if (m) out.push(m[1]);
    }
  }
  return out;
}

export function main(argv = process.argv.slice(2), log = console.log) {
  const files = argv.filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    log("usage: check-spec.mjs <spec.md> [...]");
    return 2;
  }
  const rootArg = argv.find((a) => a.startsWith("--root="));
  const root = rootArg ? rootArg.slice("--root=".length) : process.cwd();
  const specsDir = path.join(root, "specs");
  const specNumbers = fs.existsSync(specsDir) ? specNumbersIn(specsDir) : null;
  let errors = 0;
  let warnings = 0;
  const sources = new Map();
  for (const file of files) {
    if (fs.existsSync(file)) sources.set(file, fs.readFileSync(file, "utf8"));
  }
  // Pass one: every path any spec in this batch declares (new) is a file the work creates.
  const newPaths = new Set();
  for (const source of sources.values()) {
    const fm = parseFrontmatter(source);
    if (!fm) continue;
    for (const line of fm.lines.slice(fm.bodyStart)) {
      if (!NEW_MARKER.test(line)) continue;
      for (const m of line.matchAll(REPO_PATH)) newPaths.add(m[1]);
    }
  }
  for (const file of files) {
    if (!sources.has(file)) {
      log(`ERROR SP00 ${file}:0 file not found`);
      errors++;
      continue;
    }
    const source = sources.get(file);
    for (const f of checkSpec(source, { root, specNumbers, newPaths })) {
      log(`${f.level} ${f.rule} ${file}:${f.line} ${f.message}`);
      if (f.level === "ERROR") errors++;
      else warnings++;
    }
  }
  log(`${errors} error(s), ${warnings} warning(s) in ${files.length} spec(s)`);
  return errors > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
