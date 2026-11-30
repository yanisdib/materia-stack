// Pure resolver: resolve(catalog, routes, profile) -> resolved object. No I/O.
import { CAPABILITIES } from "./capabilities.mjs";

const MISSING_HINT = "Add a backend (e.g. OpenRouter or Copilot) that offers";

const blended = (m) => (3 * m.usd_per_m.in + m.usd_per_m.out) / 4;
const uniq = (a) => [...new Set(a)];

// Effort helpers. Efforts are ordered by catalog.effort_order.
export function effortRank(catalog, effort) {
  return catalog.effort_order.indexOf(effort);
}

// Efforts a route may use on a model: allowed list, minus none on mandatory
// reasoning, minus anything above the write effort cap on write or shell routes.
function usableEfforts(catalog, route, model) {
  let list = route.allowed_efforts;
  if (model.mandatory_reasoning) list = list.filter((e) => e !== "none");
  const cap = model.caps?.write_effort_cap;
  if (cap && (route.needs?.write || route.needs?.shell)) {
    list = list.filter((e) => effortRank(catalog, e) <= effortRank(catalog, cap));
  }
  return list;
}

// Nearest lower supported usable effort, else nearest higher, else null.
export function clampEffort(catalog, route, model) {
  const order = catalog.effort_order;
  const ok = new Set(usableEfforts(catalog, route, model).filter((e) => model.supported_efforts.includes(e)));
  const at = order.indexOf(route.effort);
  if (ok.has(route.effort)) return route.effort;
  for (let i = at - 1; i >= 0; i--) if (ok.has(order[i])) return order[i];
  for (let i = at + 1; i < order.length; i++) if (ok.has(order[i])) return order[i];
  return null;
}

function modeFor(route, cap) {
  const n = route.needs ?? {};
  if (!n.read && !n.write && !n.shell && !n.web) return "text";
  if ((n.write || n.shell) && !cap.native) return "patch-return";
  return "native";
}

function entry(catalogKey, model, backend, effort, route) {
  const cap = CAPABILITIES[backend.harness];
  return {
    model: catalogKey,
    family: model.family,
    backend: backend.id,
    harness: backend.harness,
    runtime_id: backend.models[catalogKey],
    effort,
    mode: modeFor(route, cap),
  };
}

function webCheck(route, backend) {
  if (!route.needs?.web) return "ok";
  const web = CAPABILITIES[backend.harness].web;
  return web === true ? "ok" : web === false ? "drop" : "warn";
}

const webWarning = (r, e) =>
  `Web access on ${e.backend} (${e.harness}) is unverified for route ${r}: the harness must supply search results or fetched pages.`;

// Family preference list: per-route route_prefs win over the top-level list.
export const preferFor = (profile, name) => profile.route_prefs?.[name]?.prefer_families ?? profile.prefer_families ?? [];

// Steps 1-4: ordered, deduplicated candidates. name selects route_prefs.
export function candidates(catalog, routes, profile, route, excludeFamily, name) {
  const billing = profile.billing_order ?? routes.billing_order_default;
  const keys = Object.keys(catalog.models);
  const rank = (b) => {
    const i = billing.indexOf(b.billing);
    return i < 0 ? billing.length : i;
  };
  const prefs = preferFor(profile, name);
  const families = uniq(keys.map((k) => catalog.models[k].family));
  // Listed families first in list order, then unlisted ones in catalog order. No prefs: no effect.
  const pref = (f) => {
    if (!prefs.length) return 0;
    const i = prefs.indexOf(f);
    return i >= 0 ? i : prefs.length + families.indexOf(f);
  };
  const list = [];
  const dropped = [];
  profile.backends.forEach((backend, bi) => {
    for (const key of Object.keys(backend.models)) {
      const model = catalog.models[key];
      if (!model || model.class !== route.class) continue;
      if (excludeFamily && model.family === excludeFamily) continue;
      if (webCheck(route, backend) === "drop") {
        dropped.push({ key, why: "web" });
        continue;
      }
      const effort = clampEffort(catalog, route, model);
      if (!effort) {
        dropped.push({ key, why: "effort" });
        continue;
      }
      list.push({ key, model, backend, bi, effort, price: blended(model), rank: rank(backend), pref: pref(model.family), ki: keys.indexOf(key) });
    }
  });
  list.sort((a, b) => a.rank - b.rank || a.pref - b.pref || a.price - b.price || a.bi - b.bi || a.ki - b.ki);
  const seen = new Set();
  const out = list.filter((c) => (seen.has(c.key) ? false : seen.add(c.key)));
  return { list: out, dropped };
}

// Step 5: primary then cross-family fallbacks.
function chain(list, route) {
  if (!list.length) return { primary: null, fallbacks: [] };
  const [primary, ...rest] = list;
  const max = route.max_fallbacks ?? 2;
  const fallbacks = rest.filter((c) => c.model.family !== primary.model.family).slice(0, max);
  return { primary, fallbacks };
}

const toEntry = (c, route) => entry(c.key, c.model, c.backend, c.effort, route);

// Step 6: validate one pin. Returns {cand} or {error}.
function checkPin(catalog, profile, route, pin, role, excludeFamily) {
  const model = catalog.models[pin.model];
  if (!model) return { error: `Pin ${role} names unknown model ${pin.model}.` };
  const backend = pin.backend
    ? profile.backends.find((b) => b.id === pin.backend)
    : profile.backends.find((b) => pin.model in b.models);
  if (!backend || !(pin.model in backend.models)) {
    return { error: `Pin ${role} ${pin.model} is not available on ${pin.backend ?? "any backend"} in this profile.` };
  }
  if (model.class !== route.class) return { error: `Pin ${role} ${pin.model} has class ${model.class}, route needs ${route.class}.` };
  if (excludeFamily && model.family === excludeFamily) return { error: `Pin ${role} ${pin.model} is of the author family ${excludeFamily}.` };
  if (webCheck(route, backend) === "drop") return { error: `Pin ${role} ${pin.model} on ${backend.id} cannot reach the web.` };
  const e = pin.effort;
  if (!model.supported_efforts.includes(e)) return { error: `Pin ${role} ${pin.model} does not support effort ${e}.` };
  if (e === "none" && model.mandatory_reasoning) return { error: `Pin ${role} ${pin.model} has mandatory reasoning, so effort none is invalid.` };
  const cap = model.caps?.write_effort_cap;
  if (cap && (route.needs.write || route.needs.shell) && effortRank(catalog, e) > effortRank(catalog, cap)) {
    return { error: `Pin ${role} ${pin.model} exceeds its write effort cap ${cap}.` };
  }
  if (!route.allowed_efforts.includes(e)) {
    const lowest = Math.min(...route.allowed_efforts.map((x) => effortRank(catalog, x)));
    const lowerFallback = role !== "primary" && effortRank(catalog, e) < lowest && !model.mandatory_reasoning;
    if (!lowerFallback) return { error: `Pin ${role} ${pin.model} effort ${e} is outside allowed efforts ${route.allowed_efforts.join(", ")}.` };
  }
  return { cand: { key: pin.model, model, backend, effort: e } };
}

function pinnedChain(catalog, profile, route, pins, excludeFamily) {
  const errors = [];
  const check = (p, role) => {
    const r = checkPin(catalog, profile, route, p, role, excludeFamily);
    if (r.error) errors.push(r.error);
    return r.cand;
  };
  const primary = check(pins.primary, "primary");
  // Same rules as ranked chains: no repeated model, at most max_fallbacks fallbacks.
  const seen = new Set([primary?.key]);
  const fallbacks = (pins.fallbacks ?? [])
    .map((p, i) => check(p, `fallback ${i + 1}`))
    .filter((c) => c && !seen.has(c.key) && seen.add(c.key))
    .slice(0, route.max_fallbacks ?? 2);
  return { primary: errors.length ? null : primary, fallbacks, errors };
}

function build(catalog, routes, profile, name, route, excludeFamily) {
  const warnings = [];
  const errors = [];
  let primary, fallbacks;
  const pins = profile.pins?.[name];
  if (pins) {
    const p = pinnedChain(catalog, profile, route, pins, excludeFamily);
    errors.push(...p.errors.map((message) => ({ route: name, code: "P02", message, hint: "Fix or remove the pin in the profile." })));
    ({ primary, fallbacks } = p);
  } else {
    ({ primary, fallbacks } = chain(candidates(catalog, routes, profile, route, excludeFamily, name).list, route));
  }
  const out = {
    primary: primary ? toEntry(primary, route) : null,
    fallbacks: fallbacks.map((c) => toEntry(c, route)),
  };
  for (const e of [out.primary, ...out.fallbacks]) {
    if (e && webCheck(route, profile.backends.find((b) => b.id === e.backend)) === "warn") warnings.push(webWarning(name, e));
  }
  return { ...out, warnings, errors };
}

// Step 7 helper: chains that exclude one family. Pinned entries first, then natural candidates.
function byFamily(catalog, routes, profile, name, route, family) {
  const natural = candidates(catalog, routes, profile, route, family, name).list;
  const pins = profile.pins?.[name];
  let list = natural;
  if (pins) {
    const seen = new Set();
    const pinned = [[pins.primary, "primary"], ...(pins.fallbacks ?? []).map((p, i) => [p, `fallback ${i + 1}`])]
      .map(([p, role]) => checkPin(catalog, profile, route, p, role, family).cand)
      .filter((c) => c && !seen.has(c.key) && seen.add(c.key));
    list = [...pinned, ...natural.filter((c) => !seen.has(c.key))];
  }
  // Whichever entry becomes primary must pass the primary rules (a pinned fallback may carry a lower effort).
  const asPin = (c) => ({ model: c.key, effort: c.effort, backend: c.backend.id });
  const at = list.findIndex((c) => !checkPin(catalog, profile, route, asPin(c), "primary", family).error);
  list = at < 0 ? [] : [list[at], ...list.filter((_, i) => i !== at)];
  const c = chain(list, route);
  return {
    primary: c.primary ? toEntry(c.primary, route) : null,
    fallbacks: c.fallbacks.map((x) => toEntry(x, route)),
  };
}

function missing(catalog, profile, route, name, hasPrimary) {
  const fam = uniq(
    profile.backends.flatMap((b) => Object.keys(b.models)).map((k) => catalog.models[k]).filter((m) => m && m.class === route.class).map((m) => m.family),
  );
  if (!hasPrimary) {
    const web = route.needs?.web ? " with web access" : "";
    return { code: "X01", message: `Route ${name} has no primary model.`, hint: `No ${route.class}-class model${web} in this profile. ${MISSING_HINT} ${route.class}-class models.` };
  }
  return {
    code: "X02",
    message: `Route ${name} has no cross-family ${route.class}-class fallback.`,
    hint: `Profile has only ${fam.join(", ") || "no"} ${route.class}-class models. ${MISSING_HINT} a second ${route.class}-class family.`,
  };
}

function resolveEscalation(catalog, routes, profile, resolvedRoutes) {
  const esc = routes.escalation;
  const base = routes.routes[esc.route];
  const baseRes = resolvedRoutes[esc.route];
  const from = resolvedRoutes[esc.escalated_fallbacks_from];
  return esc.ladder.map((s) => {
    if (s.action) return { step: s.step, action: s.action };
    const route = { ...base, class: s.class, effort: s.effort, allowed_efforts: uniq([s.effort, ...base.allowed_efforts]) };
    const out = { step: s.step, class: s.class, effort: s.effort };
    if (s.note) out.note = s.note;
    let primary, fallbacks;
    if (s.class === base.class && s.effort === base.effort && baseRes?.primary) {
      ({ primary, fallbacks } = baseRes);
    } else {
      const c = chain(candidates(catalog, routes, profile, route, null, esc.route).list, route);
      primary = c.primary && toEntry(c.primary, route);
      fallbacks = c.fallbacks.map((x) => toEntry(x, route));
      if (s.class === routes.routes[esc.escalated_fallbacks_from]?.class && from) {
        fallbacks = from.fallbacks
          .map((f) => {
            const model = catalog.models[f.model];
            const backend = profile.backends.find((b) => b.id === f.backend);
            const effort = clampEffort(catalog, route, model);
            return effort ? entry(f.model, model, backend, effort, route) : null;
          })
          .filter(Boolean);
      }
    }
    return { ...out, primary: primary ?? null, fallbacks };
  });
}

export function resolve(catalog, routes, profile) {
  const errors = [];
  for (const b of profile.backends) {
    if (!CAPABILITIES[b.harness]) errors.push({ route: null, code: "S01", message: `Backend ${b.id} has unknown harness ${b.harness}.`, hint: `Use one of ${Object.keys(CAPABILITIES).join(", ")}.` });
    for (const k of Object.keys(b.models)) {
      if (!catalog.models[k]) errors.push({ route: null, code: "S01", message: `Backend ${b.id} lists unknown model ${k}.`, hint: "Use a model id from catalog.json." });
    }
  }
  if (errors.length) return { version: 1, profile: profile.name, routes: {}, escalation: [], errors };

  const names = Object.keys(routes.routes);
  // The implementer decides the author family, so resolve it first.
  const order = ["implementer", ...names.filter((n) => n !== "implementer")].filter((n) => names.includes(n));
  const done = {};
  let author = null;
  for (const name of order) {
    const route = routes.routes[name];
    const indep = route.independence === "author_family_differs";
    const exclude = indep ? author : null;
    const r = build(catalog, routes, profile, name, route, exclude);
    errors.push(...r.errors);
    const warnings = [...r.warnings];
    if (!r.primary) {
      if (!r.errors.length) errors.push({ route: name, ...missing(catalog, profile, route, name, false) });
    } else if (!indep && (route.max_fallbacks ?? 2) > 0) {
      const hasFamily = candidates(catalog, routes, profile, { ...route, needs: { ...route.needs, web: false } }, null, name).list.some((c) => c.model.family !== r.primary.family);
      if (!r.fallbacks.some((f) => f.family !== r.primary.family)) {
        const m = missing(catalog, profile, route, name, true);
        if (profile.pins?.[name]) {
          // A pin replaces the ranking, so the pins themselves must hold a second family.
          errors.push({
            route: name,
            code: "X02",
            message: `Route ${name} pin ${r.primary.model} has no cross-family ${route.class}-class fallback in its pinned chain.`,
            hint: `Add a fallback pin of another family to pins.${name}, or remove the pin.`,
          });
        } else if (hasFamily) warnings.push(`No cross-family fallback after web or effort checks. ${m.hint}`);
        else errors.push({ route: name, ...m });
      }
    } else if (indep && !r.fallbacks.length) {
      warnings.push("No independent fallback in this profile. Add a backend with another family.");
    }
    if (name === "implementer") author = r.primary?.family ?? null;
    const res = { class: route.class, primary: r.primary, fallbacks: r.fallbacks };
    if (indep) {
      const families = uniq(profile.backends.flatMap((b) => Object.keys(b.models)).map((k) => catalog.models[k].family));
      res.by_author_family = Object.fromEntries(families.map((f) => [f, byFamily(catalog, routes, profile, name, route, f)]));
    }
    res.warnings = uniq(warnings);
    done[name] = res;
  }
  const ordered = Object.fromEntries(names.map((n) => [n, done[n]]));
  return { version: 1, profile: profile.name, routes: ordered, escalation: resolveEscalation(catalog, routes, profile, ordered), errors };
}
