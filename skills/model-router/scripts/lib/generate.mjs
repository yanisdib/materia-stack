// Generate adapter files from a resolved profile. Pure planning plus small I/O helpers.
import fs from "node:fs";
import path from "node:path";
import { ADAPTERS } from "./adapters/index.mjs";
import { adapters as hookAdapters } from "./harness/index.mjs";
import { SK_DIR, findRepoRoot, containedPath } from "./load.mjs";

// resolved.json sits in the skill dir, addressed relative to the repo root.
const repoOf = (skDir) => findRepoRoot(skDir) ?? path.resolve(skDir, "..", "..", "..");
export const resolvedRel = (skDir = SK_DIR) => path.join(path.relative(repoOf(skDir), skDir), "resolved.json");

export const resolvedText = (resolved) => `${JSON.stringify(resolved, null, 2)}\n`;

// Files for every adapter whose id matches a route's resolved primary harness.
// withResolved adds resolved.json (only for the default profile).
export function planFiles({ routes, profile, resolved, skDir = SK_DIR, withResolved = false }) {
  const files = [];
  for (const adapter of Object.values(ADAPTERS)) {
    for (const [name, route] of Object.entries(routes.routes)) {
      const res = resolved.routes[name];
      if (!res?.primary || res.primary.harness !== adapter.id) continue;
      // route.prompt must stay inside SK/prompts/.
      const prompt = route.prompt ? fs.readFileSync(containedPath(path.join(skDir, "prompts"), path.resolve(skDir, route.prompt)), "utf8") : null;
      files.push(...adapter.render({ route, name, resolved: res, prompt, profile }));
    }
  }
  if (withResolved) files.push({ path: resolvedRel(skDir), content: resolvedText(resolved) });
  return files;
}

// Posix path from a directory to a path inside or outside it, "./"-prefixed when it does not climb.
const relPosix = (from, to) => {
  const r = path.relative(path.resolve(from), path.resolve(to)).split(path.sep).join("/");
  return r.startsWith(".") ? r : `./${r}`;
};

// Hook wiring files, for every harness that has agent files and a hook adapter with wiring. The
// command is `node <skill dir relative to root>/scripts/hook.mjs --harness <id>`: harnesses run hooks
// from the project root (unverified). Claude Code has none: .claude/settings.json and hooks/hooks.json
// are maintained by hand and use $CLAUDE_PROJECT_DIR. A file with shared: true may hold the user's own
// hooks, so it is only replaced when model-router wrote it (see isOurs). Each file carries needs: the
// root-relative path it depends on, which the doctor checks.
export function planWiring({ routes, resolved, root, skDir = SK_DIR }) {
  const ids = new Set();
  for (const [name, route] of Object.entries(routes.routes)) {
    const p = resolved.routes[name]?.primary;
    if (p && route.prompt) ids.add(p.harness);
  }
  const skill = path.relative(path.resolve(root), path.resolve(skDir)).split(path.sep).join("/");
  const hook = `${skill}/scripts/hook.mjs`;
  // import path, from a directory under root to a file in the skill
  const importFrom = (dir, file) => relPosix(path.join(root, dir), path.join(skDir, file));
  return Object.entries(hookAdapters).filter(([id]) => ids.has(id)).flatMap(([, a]) => a.wiring?.({ hook, skill, importFrom }) ?? []);
}

// Strings under command-like keys, anywhere in a parsed hooks file.
const COMMAND_KEYS = new Set(["command", "bash", "powershell", "cmd"]);
function commandStrings(v, out = []) {
  if (Array.isArray(v)) for (const x of v) commandStrings(x, out);
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (COMMAND_KEYS.has(k) && typeof x === "string") out.push(x);
      else commandStrings(x, out);
    }
  }
  return out;
}

// A hooks file is ours when it parses and every command in it is a model-router hook command.
const OUR_COMMAND = /hook\.mjs"?\s+--harness\s/;
export function isOurs(text) {
  try {
    const cmds = commandStrings(JSON.parse(text));
    return cmds.length > 0 && cmds.every((c) => OUR_COMMAND.test(c));
  } catch {
    return false;
  }
}

// What a planned file should hold given what is on disk. A shared file of ours keeps the top-level
// keys it has that the plan does not set.
export function expectedContent(f, have) {
  if (!f.shared || have == null || !isOurs(have)) return f.content;
  try {
    const mine = JSON.parse(f.content);
    const extras = Object.fromEntries(Object.entries(JSON.parse(have)).filter(([k]) => !(k in mine)));
    return `${JSON.stringify({ ...mine, ...extras }, null, 2)}\n`;
  } catch {
    return f.content;
  }
}

const read = (f, root) => {
  try {
    return fs.readFileSync(containedPath(root, f.path), "utf8");
  } catch {
    return null;
  }
};

// Per planned file: "missing", "differs", "foreign" (a shared file holding hooks that are not ours, so
// never replaced) or "ok".
export function fileStatus(f, root) {
  const have = read(f, root);
  if (have === null) return "missing";
  if (have === expectedContent(f, have)) return "ok";
  return f.shared && !isOurs(have) ? "foreign" : "differs";
}

// Paths whose content on disk differs from the plan, as [{path, reason}]. Foreign shared files are
// not drift: they are reported by generate and the doctor instead.
export function driftOf(files, root) {
  const out = [];
  for (const f of files) {
    const st = fileStatus(f, root);
    if (st === "missing" || st === "differs") out.push({ path: f.path, reason: st });
  }
  return out;
}

// Writes the files except foreign shared ones. Returns those as [{path, command}].
export function writeFiles(files, root) {
  const skipped = [];
  for (const f of files) {
    const file = containedPath(root, f.path);
    if (fileStatus(f, root) === "foreign") {
      skipped.push({ path: f.path, command: f.command });
      continue;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, expectedContent(f, read(f, root)));
  }
  return skipped;
}

// generate: check=true writes nothing and returns the drift list.
export function generate({ routes, profile, resolved, root, skDir = SK_DIR, isDefault = false, check = false }) {
  const agentFiles = planFiles({ routes, profile, resolved, skDir, withResolved: isDefault });
  const files = [...agentFiles, ...planWiring({ routes, resolved, root, skDir })];
  for (const f of files) containedPath(root, f.path); // refuse before anything is written or read
  const stale = staleFiles(agentFiles, routes, root);
  if (check) {
    const skipped = files.filter((f) => fileStatus(f, root) === "foreign").map((f) => ({ path: f.path, command: f.command }));
    return { files, drift: driftOf(files, root), stale, skipped };
  }
  return { files, drift: [], stale, skipped: writeFiles(files, root) };
}

// W05: generated-adapter files in known adapter dirs that carry a known route name but are not in the
// current plan. Returns root-relative paths; nothing is deleted.
const ADAPTER_DIRS = [
  ["agents", /\.md$/],
  [".github/agents", /\.agent\.md$/],
  [".codex/agents", /\.toml$/],
  [".opencode/agents", /\.md$/],
  [".agents/agents", /\.md$/],
];
export function staleFiles(files, routes, root) {
  const planned = new Set(files.map((f) => f.path));
  const out = [];
  for (const [dir, ext] of ADAPTER_DIRS) {
    let names = [];
    try {
      names = fs.readdirSync(path.join(root, dir));
    } catch {
      continue;
    }
    for (const f of names.sort()) {
      const m = ext.exec(f);
      if (!m || !Object.hasOwn(routes.routes, f.slice(0, m.index))) continue;
      const rel = `${dir}/${f}`;
      if (!planned.has(rel)) out.push(rel);
    }
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
