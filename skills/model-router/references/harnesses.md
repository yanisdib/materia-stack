# Harnesses

## Contents

- 1. Profiles: schema, selection order, resolver ranking, doctor ids
- 2. Capability matrix
- 3. Files and keys per harness
- 4. Claude Code on Pro
- 5. Dispatch contract for OpenRouter routes
- 6. Effort vocabulary
- 7. Not verified

## 1. Profiles

A profile says which backends and models one user can reach. The resolver turns routes plus a profile into `resolved.json`.

Schema (`profiles/default.json` is the reference):

- `version`, `name`, `lead_harness`, `runtime_ids_verified` (boolean).
- `billing_order`: order of billing kinds, default `allowance, credits, metered`.
- `backends`: list of `{id, harness, billing, models}`. `harness` is one of claude-code, copilot, codex, opencode, antigravity, dispatch. `models` maps a catalog id to the runtime id the harness uses (Claude alias, Copilot id, OpenCode `provider/model`, Codex model string, Antigravity `flash` or `pro`, OpenRouter slug).
- `prefer_families`: optional list of families, for example `["anthropic","openai","google"]`.
- `route_prefs`: optional `{ <route>: { prefer_families: [...] } }`. The per-route list wins over the top-level one.
- `pins`: optional `{ <route>: { primary, fallbacks } }`, each entry `{model, effort, backend?}`. A pin replaces the ranking for that route. An invalid pin is an error (P02), never fixed silently. A fallback pin may use an effort below the route's allowed efforts only on a model without mandatory reasoning.

Selection order: `--profile <path>`, then env `MODEL_ROUTER_PROFILE`, then `profile.local.json` in the skill directory (gitignored), then `profiles/default.json`.

Billing kinds: `allowance` is a subscription quota, `credits` is prepaid credits, `metered` is pay per token.

Resolver ranking, per route:

1. Keep models of the route's class. Drop those that cannot do the route's web need or cannot take an allowed effort.
2. Sort by billing rank in `billing_order`.
3. Then by index in `prefer_families`. Unlisted families come after listed ones, in catalog order.
4. Then by blended price, `(3*in + out)/4`.
5. Then by backend order in the profile, then catalog key. A model on two backends counts once.
6. The first is the primary. Fallbacks are the next candidates of a different family, up to `max_fallbacks`.

A route with `independence: author_family_differs` (red-team) excludes the implementer's family. `resolved.json` also lists `by_author_family` chains.

Doctor ids: S01 schema, X01 and X02 resolution, P02 pins, R03 to R13 rules, A01 adapter warnings, A02 adapter errors, W02 and W03 wiring, W05 stale adapter files, G01 drift, E01 environment, P01 unverified runtime ids, O01 online check.

## 2. Capability matrix

| Adapter | Status | Model per agent | Effort per agent | Tool limits | Read-only | Web | Native fallback list |
|---|---|---|---|---|---|---|---|
| claude-code | stable | yes | yes | yes | yes | yes | no |
| copilot | stable (VS Code); CLI experimental; cloud agent unsupported | yes | yes | yes | yes | yes | yes |
| codex | experimental | yes | yes | no | no | yes | no |
| opencode | stable | yes | yes | yes | yes | yes | no |
| antigravity | stable | yes | no | yes | yes | no | no |
| dispatch | stable | no | no | no | no | unverified | yes |

Only routes whose primary harness is the adapter get files. Fallbacks on another harness are reached through your own harness.

## 3. Files and keys per harness

- claude-code: `agents/<name>.md`, frontmatter `name, description, model, effort, maxTurns, tools, omitClaudeMd`. Tools: read is `Read, Grep, Glob`; write is `Edit, Write`; shell is `Bash`; web is `WebSearch, WebFetch`. Red-team has no tools, which this format cannot express, so it renders `Read, Grep, Glob` and the prompt forbids using them.
- copilot: `.github/agents/<name>.agent.md`, frontmatter `name, description, model` (list: primary, then fallbacks on Copilot), `reasoning-effort`, `tools`, `agents: []`. Tools: `read, search`, `edit`, `execute`, `web`. Red-team renders `tools: []`.
- codex: `.codex/agents/<name>.toml`, keys `name, description, developer_instructions, model, model_reasoning_effort`. Tools cannot be limited and `sandbox_mode` cannot be set per role, so read-only and no-tools are instruction-level. Run the session with `sandbox_mode = read-only` for review work.
- opencode: `.opencode/agents/<name>.md`, frontmatter `description`, `mode: subagent`, `model: <runtime id>#<effort>`, `permissions` list of `{action, resource, effect}` over read, glob, grep, edit, shell, webfetch, websearch, subagent. Everything not needed is denied. Red-team denies all.
- antigravity: `.agents/agents/<name>.md`, frontmatter `name, description, model` (`flash` or `pro`), `tools` (`view_file, grep_search`, `replace_file_content`, `run_command`), `commandExecutionPolicy` (`off`, or `sandbox` when the route needs shell). Red-team renders `tools: []` and `off`. Web routes never resolve here.
- dispatch: no files. Read `resolved.json` and follow section 5.

Run `node scripts/router.mjs generate --profile <path>` to write files. `generate --check` lists drift. Harness-wide warnings print once per profile with the harness id as prefix.

## 4. Claude Code on Pro

Agents in `agents/` cover the routes whose primary is on Claude Code. In the default profile that is scout, web-extractor, web-researcher, web-analyst, implementer, reviewer and architect. Red-team runs by dispatch. Invoke an agent with the Agent tool and `subagent_type` set to its name. Installed as a plugin, the type may carry the plugin prefix (for example `materia-stack:scout`); use the name `/agents` lists.

- A per-invocation `model` (alias: haiku, sonnet, opus) or `effort` overrides the agent file. The lead passes both on every call, set from `resolved.json` or the escalation step. Claude Code does not clamp them, so the caps in `routes.json` are the lead's job and the doctor's.
- Built-in agents (`general-purpose`, `Explore`, `Plan`) and forks inherit the session model. Routed work never goes through them.
- The Agent tool tells the model to spawn only when asked. The skill's **Every request** section is that request.
- `scripts/hook.mjs` enforces routing deterministically. `.claude/settings.json` wires it for this repo and `hooks/hooks.json` for the plugin. Events:
  - `SessionStart` and `PostModelSwitch` record the session model. The hook reads the lead's model from the transcript tail first, then that record. An unknown model counts as `lead_policy.unknown_lead_class`.
  - `UserPromptSubmit` resets the read budget, turns on inline mode when the prompt holds `lead_policy.inline_marker`, and adds the route table as context.
  - `PreToolUse` on `Agent` sets `model` and `effort` from `resolved.json`, keeps an override only when the route or the escalation ladder allows it, and clamps it to the model's caps. It denies generic agents, forks and dispatch routes.
  - `PreToolUse` on the lead's tools, which never fires inside a sub-agent (`agent_id` set), acts on a tool in `lead_policy.tool_routes` when its route's class differs from the lead's: `lead_policy.tool_decisions` sets `ask` (Edit, Write, NotebookEdit, so the user confirms) or the default `deny` (WebSearch, WebFetch). Writes outside the project are allowed. Reads count against `lead_policy.read_budget`, then route to scout.
  - Every `PreToolUse` verdict appends metadata only (tool, route, decision, lead model) to `decisions.jsonl` in the state directory, to compare runs with `MODEL_ROUTER=off` and on. Prompts and tool input are never logged.
  - Any hook error fails open with no output. `MODEL_ROUTER=off` turns the hook off.
- Bash is not routed: the lead needs it for verify commands and `git diff`.
- Environment overrides silently defeat routing. Unset them: `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`, `CLAUDE_CODE_EFFORT_LEVEL`.
- The session effort does not apply to subagents on another model, so agent files pin `effort`.
- Install: `npx skills add` installs skills only. The agents come with the plugin (root `agents/` is the plugin default) or by copying `agents/`.
- Layout: `agents/` is canonical; `.claude/agents/` holds symlinks to it.
- Do not point Claude Code at OpenRouter as its endpoint: that replaces the Pro login.

## 5. Dispatch contract for OpenRouter routes

Your harness must do the following.

- POST to the chat completions API with `model` set to the primary slug and `models` set to the fallback slugs in order. This is server-side fallback, billed at the model actually used.
- Send `reasoning: {effort}` exactly as `resolved.json` says.
- Clamp a requested effort to the model's `supported_efforts` by taking the nearest lower supported one. Never send `none` to a model with `mandatory_reasoning`. Always send `none` explicitly to DeepSeek, which defaults to high.
- Set `provider: {data_collection: "deny"}` by default. Set `zdr: true` only per route, since it can shrink the provider set.
- Send no `tools` for red-team. Ask for JSON that follows the schema, validate it, and reject it otherwise.
- OpenRouter models cannot edit files. For editing routes (mode `patch-return`), ask for a unified diff or new-file contents, apply it yourself, enforce the route's `edit_limits` and the brief's allowlist, reject anything that touches `sensitive_paths`, run the verify command, and revert on failure.
- Size `max_tokens` so reasoning cannot exhaust it (reasoning tokens bill as output). Treat empty content with `finish_reason: "length"` as a failure and retry once with a larger `max_tokens`.
- Before sending repo content, refuse `sensitive_paths` and scan for secret-like strings. Report file:line, never the value.
- Estimate input tokens and fail instead of truncating.
- Pick the red-team model whose family differs from the author's.
- For scout output, drop any `path:line` that does not exist.
- Log metadata only: route, model used, effort, token counts, finish reason. Never log prompts or responses.

DeepSeek V4.1 Flash costs about the same as Haiku 5.5, so its benefit is saving Pro allowance, not dollars. The catalog pins the unsuffixed slug; a newer `-1017` snapshot exists at about 3x the input price. Gemini 4 Argon tops out at `high`: clamp xhigh or max to `high`.

## 6. Effort vocabulary

| Catalog | Claude Code `effort` | OpenRouter `reasoning.effort` |
|---|---|---|
| none | not available | none (non-mandatory models only) |
| low | low | low |
| medium | medium | medium |
| high | high | high |
| xhigh | xhigh | xhigh |
| max | max | max |

## 7. Not verified

- Copilot CLI support for the model list, `reasoning-effort` and `tools` fields, and the Copilot runtime model ids in the example profile.
- Codex project-level `[agents]` support, and read-only roles (`sandbox_mode` per role).
- OpenCode effort variants (`#<effort>`) for each provider.
- Antigravity per-agent effort and web tool names.
- Open-ended web search on dispatch.
- OpenRouter's "bring your own subscription" gateway mode with a subscription login. The terms were not checked; nothing here depends on it.
