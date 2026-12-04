# Harnesses

## Contents

- 1. Profiles: schema, selection order, resolver ranking, doctor ids
- 2. Capability matrix
- 3. Files and keys per harness
- 4. Hook, and Claude Code on Pro
- 5. Dispatch contract for OpenRouter routes
- 6. Effort vocabulary
- 7. Not verified

## 1. Profiles

A profile says which backends and models one user can reach. The resolver turns routes plus a profile into `resolved.json`.

Schema (`profiles/default.json` is the reference):

- `version`, `name`, `lead_harness`, `runtime_ids_verified` (boolean).
- `lead_model`: optional string, the lead's model id for harnesses whose hook payload carries no model (Copilot). The hook uses it after the payload, the session record and env `MODEL_ROUTER_LEAD_MODEL`; without any of them the lead counts as `lead_policy.unknown_lead_class`.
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

Doctor ids: S01 schema, X01 and X02 resolution, P02 pins, R03 to R13 rules, A01 adapter warnings, A02 adapter errors, W02 and W03 wiring, W05 stale adapter files, W06 hook wiring of the non-Claude harnesses (missing, drifted, foreign, or its script path absent), G01 drift, E01 environment, P01 unverified runtime ids, O01 online check.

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

Hook support per harness (section 4 explains the columns; every cell except Claude Code is unverified, see section 7):

| Harness | Deny | Ask | Rewrite args | Lead model source | Sub-agent signal (`subagentSignal`) | Sets agent model |
|---|---|---|---|---|---|---|
| claude-code | yes | yes | yes | transcript tail, then session record | flag: `agent_id` in the payload | yes (Agent tool args) |
| codex | yes | no (`ask_fallback`) | yes | payload `model` | lifecycle: SubagentStart and SubagentStop | no (agent files) |
| copilot | yes (cloud agent: ask is deny) | yes | yes | env or profile `lead_model` | lifecycle: subagentStart and subagentStop | no (agent files) |
| antigravity | yes | yes | yes (`overwrite`) | payload `modelName` | model: differs from the session model | no (agent files) |
| opencode | yes (permission hook) | yes | no | payload `model` | flag: agent name | no (agent files) |

Tools that reach the hook: Codex has no web search (hosted) and no read tool; Antigravity and OpenCode have no per-prompt event, so the read budget is off for them; Copilot has no web search tool.

## 3. Files and keys per harness

- claude-code: `agents/<name>.md`, frontmatter `name, description, model, effort, maxTurns, tools, omitClaudeMd`. Tools: read is `Read, Grep, Glob`; write is `Edit, Write`; shell is `Bash`; web is `WebSearch, WebFetch`. Red-team has no tools, which this format cannot express, so it renders `Read, Grep, Glob` and the prompt forbids using them.
- copilot: `.github/agents/<name>.agent.md`, frontmatter `name, description, model` (list: primary, then fallbacks on Copilot), `reasoning-effort`, `tools`, `agents: []`. Tools: `read, search`, `edit`, `execute`, `web`. Red-team renders `tools: []`.
- codex: `.codex/agents/<name>.toml`, keys `name, description, developer_instructions, model, model_reasoning_effort`. Tools cannot be limited and `sandbox_mode` cannot be set per role, so read-only and no-tools are instruction-level. Run the session with `sandbox_mode = read-only` for review work.
- opencode: `.opencode/agents/<name>.md`, frontmatter `description`, `mode: subagent`, `model: <runtime id>#<effort>`, `permissions` list of `{action, resource, effect}` over read, glob, grep, edit, shell, webfetch, websearch, subagent. Everything not needed is denied. Red-team denies all.
- antigravity: `.agents/agents/<name>.md`, frontmatter `name, description, model` (`flash` or `pro`), `tools` (`view_file, grep_search`, `replace_file_content`, `run_command`), `commandExecutionPolicy` (`off`, or `sandbox` when the route needs shell). Red-team renders `tools: []` and `off`. Web routes never resolve here.
- dispatch: no files. Read `resolved.json` and follow section 5.

Hook wiring, written next to the agent files of each harness that has any. The command is `node <skill dir>/scripts/hook.mjs --harness <id>`, with the skill dir relative to the root `generate` writes into (`--root`, by default the repo root), so it reads `skills/model-router/scripts/hook.mjs` in a normal checkout. These harnesses run hooks from the project root (unverified), so the relative path only works there; `doctor` W06 checks that the script exists relative to the root. Claude Code uses `$CLAUDE_PROJECT_DIR` in its hand-maintained files.

- claude-code: none generated. `.claude/settings.json` and `hooks/hooks.json` are maintained by hand and carry `--harness claude-code`.
- codex: `.codex/hooks.json` (events SessionStart, UserPromptSubmit, PreToolUse, SubagentStart, SubagentStop).
- copilot: `.github/hooks/model-router.json` (`version: 1`, events sessionStart, userPromptSubmitted, preToolUse, subagentStart, subagentStop). Its payload carries no event name, so each command ends with `--event <name>`.
- antigravity: `.agents/hooks.json` (events SessionStart, PreToolUse).
- opencode: `.opencode/plugins/model-router/index.js`, which imports `scripts/opencode-plugin.mjs` by relative path.

`.codex/hooks.json` and `.agents/hooks.json` may hold your own hooks. Generate writes them only when absent or when every command in them is a model-router hook command (the top-level keys of such a file that generate does not set are kept); otherwise it prints `W06` with the command to add by hand and leaves the file alone.

Run `node scripts/router.mjs generate --profile <path>` to write files. `generate --check` lists drift. Harness-wide warnings print once per profile with the harness id as prefix.

## 4. Hook, and Claude Code on Pro

### The hook, for every harness

`scripts/hook.mjs --harness <id>` reads one hook payload on stdin and prints the harness's hook output. A neutral core (`scripts/lib/hook.mjs`) holds the policy; one adapter per harness (`scripts/lib/harness/<id>.mjs`) turns the payload into a canonical event and the verdict back into that harness's output. Without `--harness`, the harness is detected from the payload (a fallback for shared plugin hook files). OpenCode runs the same core in-process through `scripts/opencode-plugin.mjs`.

`lead_policy` in `routes.json` uses canonical tool names: `agent`, `edit`, `read`, `shell`, `web_search`, `web_fetch`. Each adapter maps its harness's tool names to them. `tool_routes` and `tool_decisions` use them, `read_tool` names the tool that counts against the read budget, and `generic_agents` lists the built-in agent names the hook denies; each adapter adds its own.

Adapter capabilities (`caps`) make the policy degrade by itself:

- `ask: false`: an `ask` verdict becomes `lead_policy.ask_fallback` (`allow` by default, or `deny`). With `allow` the hook prints nothing, so the harness's own permission flow decides; the decision log keeps `intent: "ask"`. The Edit rule is deliberately soft.
- `setsAgentModel: false`: the call cannot set a sub-agent's model or effort, so a route agent is allowed unchanged (its agent file pins both) and generic agents are still denied. The escalation ladder then works by choosing a route, not by overriding `model` and `effort`.
- `rewriteArgs: false`: no argument rewrite.
- `preToolTools`: the canonical tools that reach the hook. The prompt context only names the rules that can fire.
- `promptEvent: false`: no per-prompt event, so the read budget could never reset and is off, and `#inline` can never be set: deny reasons end with "Or set MODEL_ROUTER=off." instead.
- `subagentSignal`: how the hook knows a pre-tool call comes from a sub-agent, so the lead rules skip it. `flag`: the payload says (Claude Code `agent_id`; OpenCode's agent name, where a route name is a sub-agent and any other name is the lead). `lifecycle`: start and stop events keep `state.subagents` (clamped at 0, reset by a user prompt or session start, in case a stop event is missed); above 0 means sub-agent. `model`: a payload model that differs from the recorded session model is a sub-agent when an agent tool call was seen in the last 30 minutes, otherwise the lead switched models and the record follows it. `none` or undecidable (no model in the payload, no agent name): the lead rules are skipped entirely and the hook fails open; agent-call rules still apply. Trade-off: with `lifecycle`, a lead tool call made while a sub-agent runs in parallel is not policed; with `model`, a model switch right after an agent call is not either.
- The session model record is refreshed from the payload on each prompt event (which never fires in a sub-agent). Where there is no prompt event it is taken from the first pre-tool call of a session made while no sub-agent is active.

A route is native on the hook's harness when its primary or one of its fallbacks runs there; the first such entry (primary first) is the one named in route lines and delegate hints. A route whose primary is on dispatch and has no native entry keeps its dispatch pointer, and its agent calls are denied. A route that lives on another harness is left out of the route lines, its agent calls and tool rules produce no verdict, and generic agents are only denied when at least one route is native. The lead model comes from the payload when it has one, then the model recorded at session start, then env `MODEL_ROUTER_LEAD_MODEL`, then the profile's `lead_model`, then `lead_policy.unknown_lead_class`. Sub-agent detection uses the payload when it knows. When it does not, a running agent that is a route name, or an event model that differs from the one recorded at session start, counts as a sub-agent and skips the lead rules (a model switch mid-session trips this too; it only skips the lead rules). Agent rules apply everywhere. Any hook error fails open with no output. `MODEL_ROUTER=off` turns the hook off. State files are keyed by harness and session id (a session id with other characters than letters, digits, `_` and `-` is hashed; without one, a hash of the cwd). Every pre-tool verdict appends metadata only (tool, route when it is a known route name else `other`, decision, lead model, intent) to `decisions.jsonl` in the state directory.

### Plugin packaging

Each harness has its own manifest directory, and there is no root `plugin.json`, so no harness reads another's hook format.

| Harness | Manifest | Hook file | Command |
|---|---|---|---|
| Claude Code | `.claude-plugin/plugin.json` | `hooks/hooks.json` (default) | `${CLAUDE_PLUGIN_ROOT}/...` |
| Codex | `.codex-plugin/plugin.json` | `hooks/codex.json`, set in `extensions["com.openai"].hooks` | `${PLUGIN_ROOT}/...` |
| Copilot CLI | `.github/plugin/plugin.json` (`hooks`, `skills`) | `hooks/copilot.json` | `${PLUGIN_ROOT}/...` (bash), `$env:PLUGIN_ROOT/...` (powershell) |
| Antigravity | `.antigravity-plugin/plugin.json` | root `hooks.json` | `node ./skills/...`, run from the plugin root |

Codex also reads `.claude-plugin/marketplace.json`, so there is no separate marketplace file. The Codex override is needed because its default is `hooks/hooks.json`, which runs `--harness claude-code`. Copilot's legacy search also finds a root `hooks.json`, so its manifest names `hooks` explicitly. Root `agents/` are Claude-format and not listed for Copilot. All manifests carry the same version; the doctor (W03) checks it and the hook paths. Not verified: `PLUGIN_ROOT` in Copilot hook commands (documented for MCP and LSP only), the Antigravity manifest fields (`author` omitted) and the root `hooks.json` location, and the form of the Codex hooks override.

### Claude Code on Pro

Agents in `agents/` cover the routes whose primary is on Claude Code. In the default profile that is scout, web-extractor, web-researcher, web-analyst, implementer, reviewer and architect. Red-team runs by dispatch. Invoke an agent with the Agent tool and `subagent_type` set to its name. Installed as a plugin, the type may carry the plugin prefix (for example `materia-stack:scout`); use the name `/agents` lists.

- A per-invocation `model` (alias: haiku, sonnet, opus) or `effort` overrides the agent file. The lead passes both on every call, set from `resolved.json` or the escalation step. Claude Code does not clamp them, so the caps in `routes.json` are the lead's job and the doctor's.
- Built-in agents (`general-purpose`, `Explore`, `Plan`) and forks inherit the session model. Routed work never goes through them.
- The Agent tool tells the model to spawn only when asked. The skill's **Every request** section is that request.
- The hook (above) enforces routing deterministically. `.claude/settings.json` wires it for this repo and `hooks/hooks.json` for the plugin, both with `--harness claude-code`. Events:
  - `SessionStart` and `PostModelSwitch` record the session model. The hook reads the lead's model from the transcript tail first, then that record. An unknown model counts as `lead_policy.unknown_lead_class`.
  - `UserPromptSubmit` resets the read budget, turns on inline mode when the prompt holds `lead_policy.inline_marker`, and adds the route table as context.
  - `PreToolUse` on `Agent` sets `model` and `effort` from `resolved.json`, keeps an override only when the route or the escalation ladder allows it, and clamps it to the model's caps. It denies generic agents, forks and dispatch routes.
  - `PreToolUse` on the lead's tools, which never fires inside a sub-agent (`agent_id` set), acts on a tool in `lead_policy.tool_routes` when its route's class differs from the lead's: `lead_policy.tool_decisions` sets `ask` (Edit, Write, NotebookEdit, so the user confirms) or the default `deny` (WebSearch, WebFetch). Writes outside the project are allowed. Reads count against `lead_policy.read_budget`, then route to scout.
  - The decision log (above) lets you compare runs with `MODEL_ROUTER=off` and on. Prompts and tool input are never logged.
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
- Every hook field outside Claude Code. The adapters were built from official docs read through summaries (see `evidence.md`), with no recorded payloads, and each relied-on field is marked `// unverified:` in the adapter. The list:
  - Lifecycle events: Codex `SubagentStart` and `SubagentStop`, Copilot `subagentStart` and `subagentStop` (names, existence, and whether they fire for every sub-agent), and that Copilot's `--event` flag in the wiring is honoured as written.
  - Codex: `.codex/hooks.json` shape and that its command runs from the project root; `hook_event_name`, `session_id`, `cwd`, `model` (on every event), `tool_name`, `tool_input`, `turn_id`; tool names `Bash`, `exec_command`, `apply_patch`, `spawn_agent`; the `spawn_agent` argument naming the agent; the `apply_patch` input carrying `*** Update File:` lines; `hookSpecificOutput` with `permissionDecision`, `permissionDecisionReason`, `updatedInput`, and `additionalContext` on UserPromptSubmit (assumed same as Claude); that `ask` is unsupported; that web search is hosted and no read tool exists; `timeout` units; the built-in role names `default`, `worker`, `explorer`; that the `SubagentStart` payload names the running agent.
  - Copilot: `.github/hooks/*.json` shape, `bash`, `powershell` and `timeoutSec` keys; camelCase `sessionId`, `cwd`, `toolName`, `toolArgs` (an object or a JSON string) and the PascalCase aliases `session_id`, `tool_name`, `tool_input`; that the camelCase shape has no event name (it is inferred from the fields present: `toolName`, `prompt`, `source`); `permissionDecision` (allow, deny, ask), `permissionDecisionReason`, `modifiedArgs`; that VS Code reads a Claude-style `hookSpecificOutput` for its PascalCase events; tool names `task`, `create`, `edit`, `str_replace_editor`, `apply_patch`, `view`, `glob`, `grep`, `web_fetch`, `bash`, `powershell`; the `task` argument naming the agent; that the cloud agent treats ask as deny; whether any prompt-event output can add context (none is emitted); the generic agent names (none listed).
  - Antigravity: `.agents/hooks.json` shape; `hookEventName`, `conversationId`, `workspacePaths`, `transcriptPath`, `modelName`, `cwd`, `toolCall {id, name, args}`; output `decision`, `reason`, `overwrite` (shallow-merged); tool names `read_file`, `write_file`, `edit_file`, `run_command`, `search_web`, `invoke_subagent`; the `invoke_subagent` argument naming the agent; what PreInvocation carries; the generic agent names (none listed).
  - OpenCode: `Plugin.define` and its import source (the plugin exports a plain `{id, setup}` object); `ctx.<domain>.hook(name, cb)`; the tool hook `execute.before` with `tool` and `input`; the permission hook `evaluate` with `sessionID`, `agent`, `action`, `resources` and writable `effect`, `message`; `model {providerID, id, variant}` and `agent` on hook payloads; whether the callback gets `(input, output)` or one object (the plugin handles both); that throwing in `execute.before` blocks a tool; that `.opencode/plugins/<name>/index.js` loads; the built-in agent names `general`, `explore`; the `subagent` tool's argument naming the agent.
  - Detection predicates and the `--harness` wiring are the fallback for shared hook files; the Copilot, Antigravity and Codex detectors rest on the field names above.
- OpenRouter's "bring your own subscription" gateway mode with a subscription login. The terms were not checked; nothing here depends on it.
