#!/usr/bin/env node
// Checks a skill directory against the Script rules in references/rules.md.
// Zero dependencies, Node >= 18. Usage: check-skill.mjs <skill-dir|SKILL.md> [...]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Limits from the best-practices page and the Agent Skills spec.
const NAME_MAX = 64;
const DESCRIPTION_MAX = 1024;
const BODY_MAX_LINES = 500; // "Keep the SKILL.md body under 500 lines"
const TOC_MIN_LINES = 100; // reference files longer than this need a table of contents
const TOC_WINDOW = 30; // how far into a file a table of contents may start
const RESERVED = ["anthropic", "claude"];
const VAGUE_NAMES = ["helper", "helpers", "utils", "util", "tools", "documents", "data", "files", "misc", "stuff"];
const VENDOR_TERMS = /\b(Claude Code|Claude|Codex|Gemini CLI|Cursor|AskUserQuestion|TodoWrite|Bash tool|Task tool)\b/;
const EXAMPLE_MARKERS = /\b(such as|e\.g\.|for example|like|in Claude Code|in Codex)\b/i;
const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const TIME_SENSITIVE = new RegExp(`\\b(before|after|until|since|as of|starting|from)\\s+(${MONTHS})?\\s*\\d{0,2},?\\s*(19|20)\\d{2}\\b`, "i");
const FIRST_SECOND_PERSON = /(^|[^\w'])(I|I'm|I'll|me|my|we|our|you|your|you'll)(?=[^\w']|$)/;
const XML_TAG = /<\/?[A-Za-z][\w-]*[^>]*>/;
const LINKABLE = /\.(md|py|js|mjs|cjs|ts|sh|json|ya?ml|txt|csv|html)$/i;

function collector() {
  const out = [];
  const add = (level) => (rule, file, line, message) => out.push({ level, rule, file, line, message });
  return { out, err: add("ERROR"), warn: add("WARN") };
}

// Minimal YAML subset: `key: value`, quoted values, and `>`/`|` block scalars.
export function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  if (end === -1) return null;
  const fields = {};
  for (let i = 1; i < end; i++) {
    const m = lines[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!m) continue;
    let [, key, value] = m;
    if (/^[>|][+-]?$/.test(value)) {
      const block = [];
      while (i + 1 < end && /^(\s+|$)/.test(lines[i + 1]) && lines[i + 1] !== "") block.push(lines[++i].trim());
      value = value.startsWith(">") ? block.join(" ") : block.join("\n");
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1);
    }
    fields[key] = value.trim();
  }
  return { fields, bodyStart: end + 1, lines };
}

// Yields [lineNumber, text] for lines outside fenced code blocks.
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

const stripInlineCode = (line) => line.replace(/`[^`]*`/g, "``");

// Relative file targets of markdown links and backticked paths on a line.
function references(line) {
  const refs = [];
  for (const m of line.matchAll(/\]\(([^)\s]+)\)/g)) refs.push({ target: m[1], kind: "link" });
  for (const m of line.matchAll(/`([^`\s]+)`/g)) if (LINKABLE.test(m[1]) && m[1].includes("/")) refs.push({ target: m[1], kind: "code" });
  return refs
    .map((r) => ({ ...r, target: r.target.split("#")[0] }))
    .filter((r) => r.target && !/^([a-z]+:|\/|<|~)/i.test(r.target) && !r.target.includes("<") && !r.target.includes("*"));
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else out.push(path.relative(base, full).split(path.sep).join("/"));
  }
  return out;
}

function hasToc(lines) {
  const head = lines.slice(0, TOC_WINDOW);
  return head.some((l) => /^#{1,6}\s*(table of )?contents\b/i.test(l)) || head.filter((l) => /\]\(#[^)]+\)/.test(l)).length >= 2;
}

export function checkSkill(target) {
  const { out, err, warn } = collector();
  const skillFile = fs.existsSync(target) && fs.statSync(target).isDirectory() ? path.join(target, "SKILL.md") : target;
  const skillDir = path.dirname(skillFile);
  const rel = (file) => path.relative(process.cwd(), file) || file;
  if (!fs.existsSync(skillFile)) {
    err("F01", rel(skillFile), 0, "SKILL.md not found");
    return out;
  }
  const sf = rel(skillFile);
  const text = fs.readFileSync(skillFile, "utf8");
  const fm = parseFrontmatter(text);
  if (!fm) {
    err("F01", sf, 1, "missing YAML frontmatter between --- lines");
    return out;
  }

  // Frontmatter
  const { name = "", description = "" } = fm.fields;
  if (!name) err("F02", sf, 2, "name is missing or empty");
  else {
    if (name.length > NAME_MAX) err("F02", sf, 2, `name is ${name.length} characters; max ${NAME_MAX}`);
    if (!/^[a-z0-9-]+$/.test(name)) err("F02", sf, 2, `name "${name}" must be lowercase letters, numbers and hyphens only`);
    if (/^-|-$|--/.test(name)) err("F03", sf, 2, `name "${name}" starts or ends with a hyphen or contains --`);
    for (const w of RESERVED) if (name.includes(w)) err("F04", sf, 2, `name contains the reserved word "${w}"`);
    const dirName = path.basename(path.resolve(skillDir));
    if (name !== dirName) err("F05", sf, 2, `name "${name}" does not match directory "${dirName}"`);
    if (name.split("-").every((part) => VAGUE_NAMES.includes(part))) warn("F06", sf, 2, `name "${name}" is vague; name the task`);
  }
  if (!description) err("F07", sf, 3, "description is missing or empty");
  else {
    if (description.length > DESCRIPTION_MAX) err("F07", sf, 3, `description is ${description.length} characters; max ${DESCRIPTION_MAX}`);
    if (XML_TAG.test(description)) err("F07", sf, 3, "description contains an XML tag");
    if (!/\buse (this |it )?(when|whenever|for|to|before|after)\b/i.test(description)) warn("F08", sf, 3, 'description has no trigger clause such as "Use when ..."');
    const person = description.match(FIRST_SECOND_PERSON);
    if (person) warn("F09", sf, 3, `description uses first or second person ("${person[2]}"); write it in third person or the imperative`);
  }
  if (XML_TAG.test(name)) err("F02", sf, 2, "name contains an XML tag");

  // Body
  const body = fm.lines.slice(fm.bodyStart);
  const bodyLines = body.length - (body.at(-1) === "" ? 1 : 0);
  if (bodyLines >= BODY_MAX_LINES) err("B01", sf, fm.bodyStart + 1, `body is ${bodyLines} lines; keep it under ${BODY_MAX_LINES}`);

  const files = listFiles(skillDir);
  const linkedFromSkill = new Set();
  const scan = (file, lines, offset, isSkill) => {
    const fileRel = rel(path.join(skillDir, file));
    for (const [n, raw] of proseLines(lines, offset)) {
      for (const { target, kind } of references(raw)) {
        // Links resolve from their file; backticked paths may also be relative to the skill root.
        const fromFile = path.normalize(path.join(path.dirname(path.join(skillDir, file)), target));
        const fromRoot = path.normalize(path.join(skillDir, target));
        const resolved = kind === "code" && !fs.existsSync(fromFile) ? fromRoot : fromFile;
        const inSkill = !path.relative(skillDir, resolved).startsWith("..");
        if (!fs.existsSync(resolved)) {
          if (kind === "link") err("B02", fileRel, n, `link target ${target} does not exist`);
          else if (inSkill && fs.existsSync(path.join(skillDir, target.split("/")[0]))) warn("B02", fileRel, n, `path ${target} does not exist`);
          continue;
        }
        if (!inSkill) continue;
        const key = path.relative(skillDir, resolved).split(path.sep).join("/");
        if (isSkill) linkedFromSkill.add(key);
        else if (/\.md$/i.test(key) && key !== file && key !== "SKILL.md") warn("B03", fileRel, n, `reference file links on to ${key}; link it from SKILL.md instead`);
      }
      const prose = stripInlineCode(raw);
      if (/[\w.-]+\\[\w.-]+\.[a-z]{1,4}\b/i.test(prose) || /\b(scripts|references?|assets|docs)\\/i.test(prose)) {
        warn("B05", fileRel, n, "backslash in a path; use forward slashes");
      }
      if (TIME_SENSITIVE.test(prose) && !/old patterns?/i.test(prose)) warn("C03", fileRel, n, "time-sensitive wording; describe the current method or move it under Old patterns");
      const vendor = prose.match(VENDOR_TERMS);
      if (vendor && !EXAMPLE_MARKERS.test(prose)) warn("P01", fileRel, n, `names "${vendor[1]}" outright; name the capability and give it as an example, unless the skill targets one harness`);
    }
  };
  scan("SKILL.md", body, fm.bodyStart, true);

  for (const file of files) {
    if (file === "SKILL.md") continue;
    if (/\.md$/i.test(file)) {
      const lines = fs.readFileSync(path.join(skillDir, file), "utf8").split(/\r?\n/);
      scan(file, lines, 0, false);
      if (lines.length > TOC_MIN_LINES && !hasToc(lines)) warn("B04", rel(path.join(skillDir, file)), 1, `${lines.length} lines with no table of contents at the top`);
    }
    const top = file.split("/")[0];
    const covered = [...linkedFromSkill].some((k) => k === file || file.startsWith(`${k}/`) || k === top);
    const mentioned = text.includes(file) || text.includes(`${top}/`);
    if (!covered && !mentioned && !/^(evals?|tests?)\//.test(file) && !/^(LICENSE|README)/i.test(file)) {
      warn("B08", rel(path.join(skillDir, file)), 0, "bundled file is never mentioned in SKILL.md");
    }
  }
  return out;
}

export function main(argv = process.argv.slice(2), log = console.log) {
  if (argv.length === 0) {
    log("usage: check-skill.mjs <skill-dir|SKILL.md> [...]");
    return 2;
  }
  let errors = 0;
  let warnings = 0;
  for (const target of argv) {
    for (const f of checkSkill(target)) {
      log(`${f.level} ${f.rule} ${f.file}:${f.line} ${f.message}`);
      if (f.level === "ERROR") errors++;
      else warnings++;
    }
  }
  log(`${errors} error(s), ${warnings} warning(s)`);
  return errors > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
