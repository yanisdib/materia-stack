# Evidence

| Rule | Kind | Source and date |
|---|---|---|
| Haiku for reading-heavy work, Sonnet when judgment is needed; the lead keeps verification and synthesis | source | Anthropic claude-api guidance (bundled skill, cached 2026-11-03) |
| Sonnet 5.5 low for extraction and search, medium for agentic coding; Haiku low may skip searches or stop early on long prompts | source | Same |
| Reserve xhigh and max for measured gains; effort curves are nearly flat from medium to high; re-running only failures at higher effort kept the pass rate at about half the cost | source | Same |
| Multi-agent runs use about 15x the tokens of chat | source | https://www.anthropic.com/engineering/multi-agent-research-system |
| A brief needs objective, output format, tool and source guidance, boundaries; summaries of 1,000 to 2,000 tokens; early agents chose SEO farms over authoritative sources | source | Same post |
| A fork inherits the whole conversation; a fresh subagent sees only the brief; model resolution order; per-invocation `effort` (Claude Code 2.1.292+); `omitClaudeMd` (2.1.271+) | source | https://code.claude.com/docs/en/sub-agents.md and https://code.claude.com/docs/en/model-config.md, read 2026-11-29 |
| DeepSeek V4.1 Flash defaults to high and supports none; mandatory-reasoning models reject none; prices, context, supported efforts | source | https://openrouter.ai/api/v1/models, fetched 2026-11-29 |
| `models` fallback array, billed at the model used; `provider.data_collection`; reasoning tokens billed as output | source | OpenRouter docs (model fallbacks, provider routing, reasoning tokens), read 2026-11-29, index https://openrouter.ai/docs/llms.txt |
| Cap Sonnet coding at high; Opus high or xhigh; escalate only on the three triggers; Sonnet first-pass review at high or xhigh; red-team read-only with ranked, verified findings | user requirement | 2026-11-29 (the 5% pass-rate figure is the user's, not independently verified) |
| Pro-native first, OpenRouter only as fallback or for non-Anthropic assignments; implementer never low; scout is Haiku with DeepSeek fallback | user requirement | 2026-11-29 |
| Fallbacks cross family and keep class | user requirement | 2026-11-29 |
| The lead delegates whenever the route's class differs from its own, whatever the task's size; it passes `model` and `effort` on every Agent call and never routes work through generic agents or forks | user requirement | 2026-11-30 |
| Routing is enforced by a deterministic hook rather than by the skill alone | user requirement | 2026-12-01 |
| `Agent` tool name and input; PreToolUse `updatedInput` replaces the whole input; `agent_id` set inside sub-agents; only SessionStart may carry `model`; PostModelSwitch `to_model`; plugin `hooks/hooks.json` | source | https://code.claude.com/docs/en/hooks.md, read 2026-12-01 |
| Class tags (fast, mid, flagship) | design choice | By price and OpenRouter positioning |
| Red-team model must differ in family from the author; scout edit limits (3 files, 150 lines); `sensitive_paths` list; turn caps; output caps | design choice | 2026-11-29 |
| Copilot custom agent fields (name, description, model list, tools, reasoning-effort, agents) | source | https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference, read 2026-11-29 |
| Copilot CLI custom agents | source | https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/create-custom-agents-for-cli, read 2026-11-29 |
| Copilot models and pricing; usage-based billing since 2026-06-01, 1 AI credit = $0.01 | source | https://docs.github.com/en/copilot/reference/copilot-billing/models-and-pricing.md, read 2026-11-29 |
| GitHub Models catalog retired, so no public Copilot model list is checked online | source | https://docs.github.com/en/rest/models/catalog, read 2026-11-29 |
| Codex config keys and subagents (`model`, `model_reasoning_effort`, `developer_instructions`) | source | https://learn.chatgpt.com/docs/config-file/config-reference and https://learn.chatgpt.com/docs/agent-configuration/subagents, read 2026-11-29 |
| OpenCode agents, models and providers (`mode: subagent`, permissions, `provider/model` ids) | source | https://opencode.ai/docs/agents/, /models/ and /providers/, read 2026-11-29 |
| Antigravity subagents (`.agents/agents`, model tiers, tools, `commandExecutionPolicy`) | source | https://antigravity.google/docs/subagents?tab=cli, read 2026-11-29 |
| Gemini CLI is transitioning to Antigravity CLI | source | https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli, read 2026-11-29 |
| Blended price `(3*in + out)/4` ranks candidates within a billing kind | design choice | 2026-11-29 |
| Pins override the ranking per route and are validated, never silently fixed | design choice | 2026-11-29 |
| Red-team renders with no tools where the harness allows it; Claude Code and Codex cannot, so they warn | design choice | 2026-11-29 |
| `prefer_families` and per-route `route_prefs` order candidates after billing and before price | user decision | 2026-11-29 |
| Codex hooks: `.codex/hooks.json` or `[hooks]`, events SessionStart, UserPromptSubmit, PreToolUse, SubagentStart; snake_case payload with `session_id`, `cwd`, `hook_event_name`, `model`, `tool_name`, `tool_input`, `turn_id`; `permissionDecision` allow or deny, no ask; hosted web search is not hookable | source | https://learn.chatgpt.com/docs/hooks, read 2026-12-04, via a summary |
| Copilot hooks: `.github/hooks/*.json` with `version: 1`; camelCase events and fields (`sessionId`, `toolName`, `toolArgs`); `permissionDecision`, `modifiedArgs`; cloud agent treats ask as deny | source | https://docs.github.com/en/copilot/reference/hooks-reference, read 2026-12-04, via a summary |
| VS Code agent hooks: PascalCase event aliases with snake_case fields | source | https://code.visualstudio.com/docs/agent-customization/hooks, read 2026-12-04, via a summary |
| Antigravity hooks: `.agents/hooks.json`; events SessionStart, PreToolUse, PreInvocation, PostToolUse, Stop; camelCase input with `conversationId`, `modelName`, `toolCall`; output `decision`, `reason`, `overwrite` | source | https://antigravity.google/docs/hooks, read 2026-12-04, via a summary |
| OpenCode server plugins: `ctx.<domain>.hook(name, cb)`; tool `execute.before`; permission `evaluate` with writable `effect` and `message`; model, agent and session on hook payloads | source | https://opencode.ai/docs/build/plugins/server, read 2026-12-04, via a summary |
| OpenCode agents and built-in subagents (`general`, `explore`) | source | https://opencode.ai/docs/agents/, read 2026-12-04, via a summary |
| Hook is harness-agnostic: neutral core with per-harness adapters; built from docs without recorded payloads | user decision | 2026-12-04 |
| Codex plugins: `.codex-plugin/plugin.json`, hooks override under `extensions["com.openai"]` | source | https://developers.openai.com/codex/plugins/build.md, read 2026-12-04, via a summary |
| Copilot CLI plugins: manifest search order, `skills` and `hooks` keys | source | https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference, read 2026-12-04, via a summary |
| Antigravity plugin manifest: `.antigravity-plugin/plugin.json`, allowed fields | source | https://antigravity.google/docs/build-plugins.md, read 2026-12-04, via a summary |
| Antigravity plugins: root `hooks.json`, hook commands run from the plugin root | source | https://antigravity.google/docs/plugins.md, read 2026-12-04, via a summary |
