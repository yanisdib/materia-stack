#!/usr/bin/env node
// Files specs as GitHub issues or GitLab work items, in dependency order.
// Plans by default; --execute files. Zero dependencies, Node >= 18.
// Usage: file-specs.mjs [--tracker gh|glab] [--repo <slug>] [--root <dir>] [--execute] <spec.md> [...]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkSpec, parseFrontmatter, specNumbersIn } from "./check-spec.mjs";

const INSTALL = {
  gh: "brew install gh (macOS) | sudo apt install gh (Debian) | winget install --id GitHub.cli (Windows), then gh auth login",
  glab: "brew install glab, or a release binary from gitlab.com/gitlab-org/cli/-/releases, then glab auth login",
};
const BODY_MAX = 60000; // GitHub rejects a body over 65,536 characters; check-spec holds specs under this

const run = (cmd, args, opts = {}) =>
  execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });

function tryRun(cmd, args) {
  try {
    return { ok: true, out: run(cmd, args) };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() || String(e.message) };
  }
}

export function parseArgs(argv) {
  const files = [];
  const opts = { execute: false, root: process.cwd() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--execute") opts.execute = true;
    else if (a === "--tracker") opts.tracker = argv[++i];
    else if (a === "--repo") opts.repo = argv[++i];
    else if (a === "--root") opts.root = argv[++i];
    else if (a.startsWith("--tracker=")) opts.tracker = a.split("=")[1];
    else if (a.startsWith("--repo=")) opts.repo = a.split("=")[1];
    else if (a.startsWith("--root=")) opts.root = a.split("=")[1];
    else if (a.startsWith("--")) throw new Error(`unknown flag ${a}; see the usage line at the top of this script`);
    else files.push(a);
  }
  return { files, opts };
}

// Reads the remote to guess the tracker and the project slug, so neither has to be typed.
export function detectRemote(url) {
  if (!url) return {};
  const m = url.trim().match(/^(?:git@|https?:\/\/)([^:/]+)[:/](.+?)(?:\.git)?$/);
  if (!m) return {};
  const [, host, slug] = m;
  return { tracker: host === "github.com" ? "gh" : "glab", repo: slug, host };
}

export function loadSpec(file) {
  const source = fs.readFileSync(file, "utf8");
  const fm = parseFrontmatter(source);
  if (!fm) throw new Error(`${file}: no YAML frontmatter; it is not a spec`);
  const f = fm.fields;
  const list = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  return {
    file,
    source,
    id: String(f.spec ?? "").trim(),
    title: typeof f.title === "string" ? f.title : "",
    status: f.status,
    type: f.type,
    tracker: typeof f.tracker === "string" ? f.tracker.trim() : "",
    dependsOn: list(f.depends_on).map((d) => String(d).trim()),
    labels: list(f.labels),
    body: fm.lines.slice(fm.bodyStart).join("\n").trim(),
  };
}

// Parents before children. Throws on a cycle or a dependency that is neither filed nor in this batch.
export function orderByDependency(specs, filed = new Map()) {
  const byId = new Map(specs.map((s) => [s.id, s]));
  const done = new Set();
  const out = [];
  const visiting = new Set();
  const visit = (s, trail) => {
    if (done.has(s.id)) return;
    if (visiting.has(s.id)) throw new Error(`dependency cycle: ${[...trail, s.id].join(" -> ")}`);
    visiting.add(s.id);
    for (const d of s.dependsOn) {
      if (filed.has(d)) continue;
      const dep = byId.get(d);
      if (!dep) throw new Error(`spec ${s.id} depends on ${d}, which is neither filed nor among the specs given; file ${d} first`);
      visit(dep, [...trail, s.id]);
    }
    visiting.delete(s.id);
    done.add(s.id);
    out.push(s);
  };
  for (const s of [...specs].sort((a, b) => a.id.localeCompare(b.id))) visit(s, []);
  return out;
}

// The issue body: the spec without its frontmatter, under a header that links the file and the dependencies.
export function renderBody(spec, refs, filePath) {
  const deps = spec.dependsOn.map((d) => refs.get(d)?.ref ?? `spec ${d}`);
  const header = [
    `> **Spec ${spec.id}** · type: ${spec.type}`,
    deps.length ? ` · depends on ${deps.join(", ")}` : "",
    ` · source of truth: \`${filePath}\``,
  ].join("");
  return `${header}\n\n${spec.body}\n`;
}

function preflight(tracker) {
  if (!tryRun(tracker, ["--version"]).ok) throw new Error(`${tracker} is not installed. Install it: ${INSTALL[tracker]}`);
  const auth = tryRun(tracker, ["auth", "status"]);
  if (!auth.ok) throw new Error(`${tracker} is installed but not authenticated:\n${auth.out}\nSign in: ${tracker} auth login`);
  return auth.out;
}

function ensureLabels(tracker, labels, repo, log) {
  for (const name of labels) {
    const args =
      tracker === "gh"
        ? ["label", "create", name, "--force", ...(repo ? ["--repo", repo] : [])]
        : ["label", "create", "--name", name, ...(repo ? ["--repo", repo] : [])];
    const r = tryRun(tracker, args);
    if (!r.ok && !/already exist|has already been taken/i.test(r.out)) {
      log(`WARN label "${name}" could not be created: ${r.out.split("\n")[0]}`);
      log(`WARN filing may fail on that label; create it in the project, or drop it from the spec`);
    }
  }
}

function createIssue(tracker, spec, bodyFile, repo, refs) {
  const repoArgs = repo ? ["--repo", repo] : [];
  const labels = spec.labels.filter(Boolean);
  const args =
    tracker === "gh"
      ? [
          "issue",
          "create",
          "--title",
          spec.title,
          "--body-file",
          bodyFile,
          ...labels.flatMap((l) => ["--label", l]),
          ...blockedBy(spec, refs, "gh"),
          ...repoArgs,
        ]
      : [
          "issue",
          "create",
          "--title",
          spec.title,
          "--description-file",
          bodyFile,
          ...(labels.length ? ["--label", labels.join(",")] : []),
          ...blockedBy(spec, refs, "glab"),
          "--yes",
          "--no-editor",
          ...repoArgs,
        ];
  const out = run(tracker, args);
  const url = (out.match(/https?:\/\/\S+/) ?? [])[0];
  if (!url) throw new Error(`${tracker} issue create printed no URL:\n${out.trim()}\nThe issue may or may not exist; check the project before re-running.`);
  const number = (url.match(/\/(\d+)(?:[?#].*)?$/) ?? [])[1] ?? "";
  return { url: url.replace(/[).,]+$/, ""), number };
}

// Dependency links the client can set while creating. Anything else goes in the body header.
function blockedBy(spec, refs, tracker) {
  const numbers = spec.dependsOn.map((d) => refs.get(d)?.number).filter(Boolean);
  if (numbers.length === 0) return [];
  if (tracker === "gh") return ["--blocked-by", numbers.join(",")];
  return ["--linked-issues", numbers.join(",")];
}

// Marks the spec filed and moves it out of draft/, so a re-run never files it twice.
function markFiled(spec, url, root) {
  let text = spec.source.replace(/^(---[\s\S]*?)^status:.*$/m, (m, head) => `${head}status: filed`);
  text = /^tracker:.*$/m.test(text) ? text.replace(/^tracker:.*$/m, `tracker: ${url}`) : text.replace(/^status: filed$/m, `status: filed\ntracker: ${url}`);
  const dir = path.join(root, "specs", "filed");
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, path.basename(spec.file));
  fs.writeFileSync(dest, text);
  if (path.resolve(dest) !== path.resolve(spec.file)) fs.rmSync(spec.file);
  return path.relative(root, dest).split(path.sep).join("/");
}

export function main(argv = process.argv.slice(2), log = console.log) {
  let files, opts;
  try {
    ({ files, opts } = parseArgs(argv));
  } catch (e) {
    log(`ERROR ${e.message}`);
    return 2;
  }
  if (files.length === 0) {
    log("usage: file-specs.mjs [--tracker gh|glab] [--repo <slug>] [--root <dir>] [--execute] <spec.md> [...]");
    return 2;
  }

  const root = path.resolve(opts.root);
  const remote = detectRemote(tryRun("git", ["-C", root, "remote", "get-url", "origin"]).out);
  const tracker = opts.tracker ?? remote.tracker;
  const repo = opts.repo ?? remote.repo;
  if (!tracker) {
    log("ERROR no tracker: the git remote is neither GitHub nor GitLab. Pass --tracker gh|glab, or keep the specs as drafts.");
    return 2;
  }
  if (!["gh", "glab"].includes(tracker)) {
    log(`ERROR unknown tracker "${tracker}"; use gh for GitHub or glab for GitLab`);
    return 2;
  }

  // Load, and set aside what is already filed.
  const specs = [];
  const filed = new Map();
  for (const file of files) {
    let spec;
    try {
      spec = loadSpec(file);
    } catch (e) {
      log(`ERROR ${e.message}`);
      return 1;
    }
    if (spec.status === "filed" && spec.tracker) {
      const number = (spec.tracker.match(/\/(\d+)(?:[?#].*)?$/) ?? [])[1] ?? "";
      filed.set(spec.id, { url: spec.tracker, number, ref: number ? `#${number}` : spec.tracker });
      log(`SKIP ${spec.id} is already filed: ${spec.tracker}`);
      continue;
    }
    specs.push(spec);
  }
  if (specs.length === 0) {
    log("nothing to file");
    return 0;
  }

  // Validate before anything leaves the machine.
  const specNumbers = specNumbersIn(path.join(root, "specs"));
  let blocked = 0;
  for (const spec of specs) {
    for (const f of checkSpec(spec.source, { root, specNumbers })) {
      // SP05 (a question is still open) and SP14 (the spec defers the work) are warnings in the
      // check but hard gates here: neither spec is implementable yet.
      if (f.level === "ERROR" || f.rule === "SP05" || f.rule === "SP14") {
        log(`BLOCKED ${spec.file}:${f.line} ${f.rule} ${f.message}`);
        blocked++;
      }
    }
    if (spec.source.length >= BODY_MAX) {
      log(`BLOCKED ${spec.file} body is ${spec.source.length} characters; split the unit`);
      blocked++;
    }
    if (!spec.title) {
      log(`BLOCKED ${spec.file} has no title`);
      blocked++;
    }
  }
  if (blocked) {
    log(`\n${blocked} blocking finding(s). Nothing was filed. Fix them, re-run node scripts/check-spec.mjs, then file.`);
    return 1;
  }

  let ordered;
  try {
    ordered = orderByDependency(specs, filed);
  } catch (e) {
    log(`ERROR ${e.message}`);
    return 1;
  }

  // Plan.
  log(`tracker: ${tracker}${repo ? ` · project: ${repo}` : ""}${remote.host ? ` · remote: ${remote.host}` : ""}`);
  log(`order:`);
  for (const [i, s] of ordered.entries()) {
    const deps = s.dependsOn.length ? ` after ${s.dependsOn.join(", ")}` : "";
    log(`  ${i + 1}. ${s.id} ${s.title}${deps} · labels: ${s.labels.join(", ") || "none"} · ${s.source.length} chars`);
  }
  const labels = [...new Set(ordered.flatMap((s) => s.labels).filter(Boolean))];
  if (labels.length) log(`labels to ensure: ${labels.join(", ")}`);
  if (!opts.execute) {
    log(`\nPlan only. Nothing was filed. Re-run with --execute to file these ${ordered.length} spec(s).`);
    return 0;
  }

  // Execute.
  try {
    preflight(tracker);
  } catch (e) {
    log(`ERROR ${e.message}`);
    return 1;
  }
  ensureLabels(tracker, labels, repo, log);

  const refs = new Map(filed);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "decision-record-"));
  const done = [];
  try {
    for (const spec of ordered) {
      const destGuess = `specs/filed/${path.basename(spec.file)}`;
      const bodyFile = path.join(tmp, `${spec.id}.md`);
      fs.writeFileSync(bodyFile, renderBody(spec, refs, destGuess));
      let created;
      try {
        created = createIssue(tracker, spec, bodyFile, repo, refs);
      } catch (e) {
        const detail = `${e.stdout ?? ""}${e.stderr ?? ""}`.trim() || e.message;
        log(`ERROR filing spec ${spec.id} failed: ${detail}`);
        log(`Filed so far: ${done.map((d) => `${d.id} ${d.url}`).join(", ") || "none"}`);
        log(`Those issues stay. Fix the cause and re-run; filed specs are skipped.`);
        return 1;
      }
      refs.set(spec.id, { ...created, ref: created.number ? `#${created.number}` : created.url });
      const dest = markFiled(spec, created.url, root);
      done.push({ id: spec.id, url: created.url, dest });
      log(`FILED ${spec.id} ${created.url} · spec moved to ${dest}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  log(`\n${done.length} spec(s) filed. Unsettable links, if any, are named above; add them in the tracker.`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
