#!/usr/bin/env node
// Checks a research document against references/document-template.md.
// Zero dependencies, Node >= 18. Usage: check-research.mjs [file] (default: docs/research.md)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECTIONS = [
  "Summary",
  "Scope",
  "Findings",
  "Practitioner experience",
  "Contested and refuted claims",
  "Limits of the evidence",
  "Sources",
];
const CITED_SECTIONS = new Set(["Summary", "Findings", "Practitioner experience", "Contested and refuted claims"]);
const NEVER_EMPTY = new Set(["Summary", "Findings", "Sources"]);
const CLAIM_TYPES = {
  C: { section: "Findings", verdicts: ["confirmed", "supported"] },
  P: { section: "Practitioner experience", verdicts: ["backed", "consistent"] },
  X: { section: "Contested and refuted claims", verdicts: ["contested", "refuted", "contradicted"] },
};
// Minimum citations per verdict, by source tier. Mirrors the Verdicts table in references/evidence-grading.md.
const EVIDENCE = {
  confirmed: { ok: (t) => t.high >= 2, need: "two tier 1 or 2 sources" },
  supported: { ok: (t) => t.high >= 1 || t.tier3 >= 2, need: "one tier 1 or 2 source, or two tier 3 sources" },
  backed: { ok: (t) => t.tier4 >= 1 && t.research >= 1, need: "a tier 4 source and a tier 1 to 3 source" },
  consistent: { ok: (t) => t.tier4 >= 1, need: "a tier 4 source" },
  contradicted: { ok: (t) => t.tier4 >= 1, need: "a tier 4 source" },
  contested: { ok: (t) => t.all >= 2, need: "two sources" },
  refuted: { ok: (t) => t.high >= 1, need: "a tier 1 or 2 source" },
};
const CITATION = /\[S(\d+)\]/g;
const CLAIM = /^- \*\*([A-Za-z]+)(\d+)\.\s/;
const SOURCE = /^- \*\*\[S(\d+)\]\*\*/;
const BULLET = /^(\s*)([-*+]|\d+\.)\s/;
const TABLE_SEPARATOR = /^\|?\s*:?-{3,}/;
// A template placeholder such as <Topic> or <1>: text right after "<", so "p < 0.05 and n > 100" is not one.
// Markdown autolinks such as <https://...> are allowed.
const PLACEHOLDER = /<(?!https?:\/\/)[A-Za-z0-9][^<>\n]*>/;

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
const citations = (text) => [...text.matchAll(CITATION)].map((m) => Number(m[1]));

// Splits the document into sections and each section into blocks: a paragraph, a list item or a table row.
function parse(lines) {
  const sections = [];
  const preamble = [];
  let current = null;
  let block = null;
  let fence = null;
  let tableRow = 0;
  const end = () => {
    if (block && current) current.blocks.push(block);
    block = null;
  };
  for (const [i, raw] of lines.entries()) {
    const line = raw.trimEnd();
    const n = i + 1;
    const fenceMark = line.match(/^\s*(```+|~~~+)/);
    if (fenceMark || fence) {
      if (fenceMark && !fence) {
        end();
        fence = fenceMark[1];
      } else if (fenceMark && fenceMark[1].startsWith(fence[0]) && fenceMark[1].length >= fence.length) {
        fence = null;
      }
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading && heading[1].length === 2) {
      end();
      current = { name: heading[2].trim(), line: n, blocks: [] };
      sections.push(current);
      continue;
    }
    if (!current) {
      preamble.push({ line: n, text: line });
      continue;
    }
    if (heading || line.trim() === "") {
      end();
      tableRow = 0;
      continue;
    }
    if (line.trimStart().startsWith("|")) {
      end();
      tableRow += 1;
      // The first row is the header and the second the separator: neither holds a statement.
      if (tableRow > 1 && !TABLE_SEPARATOR.test(line.trim())) current.blocks.push({ line: n, text: line });
      continue;
    }
    const bullet = line.match(BULLET);
    if (bullet && bullet[1].length === 0) {
      end();
      block = { line: n, text: line };
    } else if (block) {
      block.text += `\n${line}`;
    } else {
      block = { line: n, text: line };
    }
  }
  end();
  return { sections, preamble };
}

export function checkResearch(text, file = "research.md") {
  const out = [];
  const err = (rule, line, message) => out.push({ level: "ERROR", rule, file, line, message });
  const warn = (rule, line, message) => out.push({ level: "WARN", rule, file, line, message });
  const lines = text.split(/\r?\n/);
  const { sections, preamble } = parse(lines);

  // D01 structure
  const title = preamble.find((p) => p.text.trim() !== "");
  if (!title || !/^# \S/.test(title.text)) err("D01", title ? title.line : 1, "The document must start with a '# <Topic>: research' title.");
  const researched = preamble.find((p) => p.text.startsWith("Researched:"));
  if (!researched) err("D01", 1, "Missing the 'Researched: YYYY-MM-DD.' line under the title.");
  else {
    const date = researched.text.match(/^Researched:\s*(\S+?)\.?(\s|$)/)?.[1] ?? "";
    if (!isDate(date)) err("D01", researched.line, `Researched date '${date}' is not a valid YYYY-MM-DD date.`);
  }
  const byName = new Map();
  for (const s of sections) {
    if (!SECTIONS.includes(s.name)) warn("D01", s.line, `Unexpected section '## ${s.name}'. The template's sections are: ${SECTIONS.join(", ")}.`);
    else if (byName.has(s.name)) err("D01", s.line, `Section '## ${s.name}' appears twice.`);
    else byName.set(s.name, s);
  }
  for (const name of SECTIONS) if (!byName.has(name)) err("D01", 1, `Missing section '## ${name}'.`);
  const order = sections.filter((s) => SECTIONS.includes(s.name)).map((s) => s.name);
  const expected = SECTIONS.filter((name) => order.includes(name));
  const misplaced = order.findIndex((name, i) => name !== expected[i]);
  if (misplaced !== -1) {
    const s = sections.filter((x) => SECTIONS.includes(x.name))[misplaced];
    err("D01", s.line, `Section '## ${s.name}' is out of order. Expected order: ${SECTIONS.join(", ")}.`);
  }
  for (const name of NEVER_EMPTY) {
    const s = byName.get(name);
    if (s && s.blocks.length === 0) err("D01", s.line, `Section '## ${name}' is empty.`);
  }

  // D05 sources
  const sources = new Map();
  const urls = new Map();
  const sourceSection = byName.get("Sources");
  for (const b of sourceSection ? sourceSection.blocks : []) {
    const m = b.text.match(SOURCE);
    if (!m) {
      err("D05", b.line, "Each line in Sources must be a source entry starting with '- **[S<n>]**'.");
      continue;
    }
    const id = Number(m[1]);
    if (sources.has(id)) err("D05", b.line, `Source S${id} is defined twice; the first is on line ${sources.get(id).line}.`);
    const tier = b.text.match(/\bTier:\s*(\S+?)\.?(\s|$)/)?.[1];
    const url = b.text.match(/\bURL:\s*<?(https?:\/\/[^\s>]+)/)?.[1];
    const accessed = b.text.match(/\bAccessed:\s*(\S+?)\.?(\s|$)/)?.[1];
    const missing = [];
    if (!/\bType:\s*\S/.test(b.text)) missing.push("'Type: <source type>'");
    if (!/^[1-4]$/.test(tier ?? "")) missing.push(`'Tier: <1 to 4>'${tier ? ` (found '${tier}')` : ""}`);
    if (!url) missing.push("'URL: <http or https link>'");
    if (!isDate(accessed ?? "")) missing.push(`'Accessed: <YYYY-MM-DD>'${accessed ? ` (found '${accessed}')` : ""}`);
    if (!/\bNote:\s*\S/.test(b.text)) missing.push("'Note: <what it adds>'");
    if (missing.length) err("D05", b.line, `Source S${id} is missing or has an invalid ${missing.join(", ")}.`);
    if (!sources.has(id)) sources.set(id, { line: b.line, tier: Number(tier) || 0 });
    if (url) {
      const key = url.replace(/\/+$/, "").toLowerCase();
      if (urls.has(key)) warn("D06", b.line, `Source S${id} has the same URL as S${urls.get(key)}. Merge them.`);
      else urls.set(key, id);
    }
  }

  // D02, D03, D04, D07 statements, claims and limits
  const cited = new Set();
  const claimIds = new Map();
  let findingClaims = 0;
  for (const s of sections) {
    if (s.name === "Sources") continue;
    for (const b of s.blocks) {
      const ids = citations(b.text);
      ids.forEach((id) => cited.add(id));
      for (const id of new Set(ids)) if (!sources.has(id)) err("D02", b.line, `Cites S${id}, which is not in Sources.`);
      const isNone = /^(- )?None\b/.test(b.text);
      if (CITED_SECTIONS.has(s.name) && !isNone && ids.length === 0) err("D02", b.line, `This statement in '${s.name}' cites no source. Add [S<n>] after it.`);
      if (isNone && NEVER_EMPTY.has(s.name)) err("D01", b.line, `Section '## ${s.name}' cannot be 'None'.`);
      if (s.name === "Limits of the evidence" && !isNone && !/\bSearched:\s*\S/.test(b.text)) err("D07", b.line, "Each limit must say what was searched, after 'Searched:'.");

      const claim = b.text.match(CLAIM);
      if (!claim) continue;
      const key = `${claim[1]}${claim[2]}`;
      const type = CLAIM_TYPES[claim[1]];
      if (!type) {
        err("D03", b.line, `Claim ${key} has an unknown prefix. Use C for findings, P for practitioner claims and X for contested or refuted ones.`);
        continue;
      }
      if (claimIds.has(key)) err("D03", b.line, `Claim ${key} is numbered twice; the first is on line ${claimIds.get(key)}.`);
      else claimIds.set(key, b.line);
      if (s.name !== type.section) err("D03", b.line, `Claim ${key} belongs in '## ${type.section}', not '## ${s.name}'.`);
      if (claim[1] === "C" && s.name === "Findings") findingClaims += 1;
      const verdict = b.text.match(/\bVerdict:\s*([A-Za-z]+)/)?.[1]?.toLowerCase();
      if (!verdict || !type.verdicts.includes(verdict)) {
        err("D03", b.line, `Claim ${key} needs 'Verdict: <${type.verdicts.join(" | ")}>.'${verdict ? ` Found '${verdict}'.` : ""}`);
        continue;
      }
      const tiers = [...new Set(ids)].map((id) => sources.get(id)?.tier ?? 0).filter(Boolean);
      const count = {
        all: tiers.length,
        high: tiers.filter((t) => t <= 2).length,
        tier3: tiers.filter((t) => t === 3).length,
        tier4: tiers.filter((t) => t === 4).length,
        research: tiers.filter((t) => t <= 3).length,
      };
      if (!EVIDENCE[verdict].ok(count)) err("D04", b.line, `Claim ${key} is '${verdict}' but cites ${count.all} valid source(s) with tiers [${tiers.join(", ")}]; it needs ${EVIDENCE[verdict].need}.`);
    }
  }
  const findings = byName.get("Findings");
  if (findings && findings.blocks.length > 0 && findingClaims === 0) err("D01", findings.line, "Findings holds no claim. Add at least one '- **C<n>. <claim>** Verdict: ...' entry.");

  // D06 unused sources
  for (const [id, s] of sources) if (!cited.has(id)) warn("D06", s.line, `Source S${id} is never cited. Cite it where it supports a statement, or remove it.`);

  // D08 placeholders
  let fence = null;
  for (const [i, line] of lines.entries()) {
    const mark = line.match(/^\s*(```+|~~~+)/);
    if (mark) {
      if (!fence) fence = mark[1];
      else if (mark[1].startsWith(fence[0]) && mark[1].length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    const m = line.replace(/`[^`]*`/g, "").match(PLACEHOLDER);
    if (m) err("D08", i + 1, `Placeholder '${m[0]}' is still in the document.`);
  }

  return out.sort((a, b) => a.line - b.line);
}

export function main(argv) {
  const file = argv[0] ?? path.join("docs", "research.md");
  if (argv.length > 1 || file === "-h" || file === "--help") {
    console.error("Usage: check-research.mjs [file]. Checks one research document; the default is docs/research.md.");
    return 2;
  }
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    console.error(`Cannot read '${file}': ${e.code === "ENOENT" ? "no such file. Write the document first, or pass its path" : e.message}.`);
    return 2;
  }
  const findings = checkResearch(text, file);
  for (const f of findings) console.log(`${f.level} ${f.rule} ${f.file}:${f.line} ${f.message}`);
  const errors = findings.filter((f) => f.level === "ERROR").length;
  console.log(errors ? `${errors} error(s). Fix them and run the check again.` : `OK: ${file} passes${findings.length ? ` with ${findings.length} warning(s)` : ""}.`);
  return errors ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.exitCode = main(process.argv.slice(2));
}
