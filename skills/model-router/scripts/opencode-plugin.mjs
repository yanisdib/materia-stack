// OpenCode plugin for model-router. OpenCode hooks are in-process callbacks, not commands, so this is
// the OpenCode entry: it feeds the callback payloads to the same policy as scripts/hook.mjs.
// `generate` writes .opencode/plugins/model-router/index.js, which imports this file.
//
// unverified (from https://opencode.ai/docs/build/plugins/server, read through a summary, no recorded
// payloads): hooks register with ctx.<domain>.hook(name, cb); the tool domain has "execute.before" with
// `tool` and `input`; the permission domain has "evaluate" with sessionID, agent, action, resources and
// writable `effect` and `message`; several hooks carry model {providerID, id, variant}, agent and
// sessionID. The import source of Plugin.define is unclear and the repo takes no dependencies, so this
// exports the plain {id, setup} object that Plugin.define would wrap.
//
// Blocking: the permission "evaluate" hook with effect "deny" is the documented path. Throwing in
// "execute.before" is an unverified fallback, registered only when the permission hook is unavailable
// (registering both would count each read twice).
import { loadContext, handle } from "./lib/run.mjs";
import * as adapter from "./lib/harness/opencode.mjs";

const obj = (v) => (v !== null && typeof v === "object" ? v : {});

// One callback. Hooks may pass (input, output) or one writable object; accept both.
function callback(hook, ctx) {
  return async (a, b) => {
    const target = b !== null && typeof b === "object" ? b : obj(a);
    let out = null;
    try {
      const env = process.env;
      const c = loadContext(env);
      if (c) {
        const dir = ctx?.directory ?? ctx?.worktree ?? ctx?.project?.directory ?? process.cwd();
        out = handle({ adapter, input: { directory: dir, ...obj(b), ...obj(a), hook }, env, ...c });
      }
    } catch {
      return; // fail open
    }
    if (!out) return;
    if (hook === "evaluate") {
      target.effect = out.effect;
      target.message = out.message;
    } else if (out.error) {
      throw new Error(out.error);
    }
  };
}

export const plugin = {
  id: "model-router",
  async setup(ctx) {
    if (typeof ctx?.permission?.hook === "function") ctx.permission.hook("evaluate", callback("evaluate", ctx));
    else if (typeof ctx?.tool?.hook === "function") ctx.tool.hook("execute.before", callback("execute.before", ctx));
  },
};

export default plugin;
