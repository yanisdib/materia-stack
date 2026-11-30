// Generate adapter files from a resolved profile. Pure planning plus small I/O helpers.
import fs from "node:fs";
import path from "node:path";
import { ADAPTERS } from "./adapters/index.mjs";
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

// Paths whose content on disk differs from the plan, as [{path, reason}].
export function driftOf(files, root) {
  const out = [];
  for (const f of files) {
    let have = null;
    try {
      have = fs.readFileSync(containedPath(root, f.path), "utf8");
    } catch {
      out.push({ path: f.path, reason: "missing" });
      continue;
    }
    if (have !== f.content) out.push({ path: f.path, reason: "differs" });
  }
  return out;
}

export function writeFiles(files, root) {
  for (const f of files) {
    const file = containedPath(root, f.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, f.content);
  }
}

// generate: check=true writes nothing and returns the drift list.
export function generate({ routes, profile, resolved, root, skDir = SK_DIR, isDefault = false, check = false }) {
  const files = planFiles({ routes, profile, resolved, skDir, withResolved: isDefault });
  for (const f of files) containedPath(root, f.path); // refuse before anything is written or read
  const stale = staleFiles(files, routes, root);
  if (check) return { files, drift: driftOf(files, root), stale };
  writeFiles(files, root);
  return { files, drift: [], stale };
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
