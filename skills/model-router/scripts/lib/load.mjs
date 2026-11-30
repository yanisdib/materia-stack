// Load data files and pick the profile. Zero dependencies.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

export const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

// Order: --profile flag, env MODEL_ROUTER_PROFILE, SK/profile.local.json, SK/profiles/default.json.
export function selectProfilePath({ flag, env = process.env, skDir = SK_DIR } = {}) {
  if (flag) return path.resolve(flag);
  if (env.MODEL_ROUTER_PROFILE) return path.resolve(env.MODEL_ROUTER_PROFILE);
  const local = path.join(skDir, "profile.local.json");
  if (fs.existsSync(local)) return local;
  return path.join(skDir, "profiles", "default.json");
}

export function loadAll({ profilePath, skDir = SK_DIR } = {}) {
  const file = profilePath ?? selectProfilePath({ skDir });
  return {
    catalog: readJson(path.join(skDir, "catalog.json")),
    routes: readJson(path.join(skDir, "routes.json")),
    profile: readJson(file),
    profilePath: file,
  };
}

// Repo root: the nearest ancestor holding .claude-plugin/plugin.json, or null.
export function findRepoRoot(from = SK_DIR) {
  for (let d = from; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, ".claude-plugin", "plugin.json"))) return d;
    if (path.dirname(d) === d) return null;
  }
}

export const isDefaultProfile = (profilePath, skDir = SK_DIR) =>
  path.resolve(profilePath) === path.join(skDir, "profiles", "default.json");

// Resolve rel (or an absolute path) against base and assert the result stays inside base, symlinks
// included: the deepest existing ancestor is resolved with realpath. Throws otherwise.
export function containedPath(base, rel) {
  const abs = path.resolve(base, rel);
  let top = abs;
  const tail = [];
  while (!fs.existsSync(top) && path.dirname(top) !== top) {
    tail.unshift(path.basename(top));
    top = path.dirname(top);
  }
  const real = path.join(fs.realpathSync(top), ...tail);
  const realBase = fs.existsSync(base) ? fs.realpathSync(base) : path.resolve(base);
  const r = path.relative(realBase, real);
  if (r === "" || r === ".." || r.startsWith(`..${path.sep}`) || path.isAbsolute(r)) {
    throw new Error(`${JSON.stringify(String(rel))} resolves outside ${base}`);
  }
  return abs;
}
