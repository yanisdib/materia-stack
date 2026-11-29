# Harnesses

## 1. Claude Code on Pro

Seven of the eight routes map to agents in `agents/`: scout, web-extractor, web-researcher, web-analyst, implementer, reviewer, architect. The eighth, red-team, runs on OpenRouter (section 2). Invoke an agent with the Agent tool and `subagent_type` set to its name. Installed as a plugin, the type may carry the plugin prefix (for example `materia-stack:scout`); use the name `/agents` lists.

- A per-invocation `model` (alias: haiku, sonnet, opus) or `effort` overrides the agent file. Claude Code does not clamp them, so the caps in `routes.json` are the lead's job and the lint's.
- Environment overrides silently defeat routing. Unset them: `CLAUDE_CODE_SUBAGENT_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`, `CLAUDE_CODE_EFFORT_LEVEL`.
- The session effort does not apply to subagents on another model, so agent files pin `effort`.
- Install: `npx skills add` installs skills only. The agents come with the plugin (root `agents/` is the plugin default) or by copying `agents/`.
- Layout: `agents/` is canonical; `.claude/agents/` holds symlinks to it.
- Do not point Claude Code at OpenRouter as its endpoint: that replaces the Pro login.

## 2. Dispatch contract for OpenRouter routes

Your harness must do the following.

- POST to the chat completions API with `model` set to the primary slug and `models` set to the fallback slugs in order. This is server-side fallback, billed at the model actually used.
- Send `reasoning: {effort}` exactly as the registry says.
- Clamp a requested effort to the model's `supported_efforts` by taking the nearest lower supported one. Never send `none` to a model with `mandatory_reasoning`. Always send `none` explicitly to DeepSeek, which defaults to high.
- Set `provider: {data_collection: "deny"}` by default. Set `zdr: true` only per route, since it can shrink the provider set.
- Send no `tools` for red-team. Ask for JSON that follows the schema, validate it, and reject it otherwise.
- OpenRouter models cannot edit files. For editing routes (the scout and implementer fallbacks), ask for a unified diff or new-file contents, apply it yourself, enforce the route's `edit_limits` and the brief's allowlist, reject anything that touches `sensitive_paths`, run the verify command, and revert on failure.
- Size `max_tokens` so reasoning cannot exhaust it (reasoning tokens bill as output). Treat empty content with `finish_reason: "length"` as a failure and retry once with a larger `max_tokens`.
- Before sending repo content, refuse `sensitive_paths` and scan for secret-like strings. Report file:line, never the value.
- Estimate input tokens and fail instead of truncating.
- Pick the red-team model whose family differs from the author's.
- For scout output, drop any `path:line` that does not exist.
- Log metadata only: route, model used, effort, token counts, finish reason. Never log prompts or responses.

DeepSeek V4.1 Flash costs about the same as Haiku 5.5, so its benefit is saving Pro allowance, not dollars. The registry pins the unsuffixed slug; a newer `-1017` snapshot exists at about 3x the input price. Gemini 4 Argon tops out at `high`: clamp xhigh or max to `high`.

## 3. Effort vocabulary

| Registry | Claude Code `effort` | OpenRouter `reasoning.effort` |
|---|---|---|
| none | not available | none (non-mandatory models only) |
| low | low | low |
| medium | medium | medium |
| high | high | high |
| xhigh | xhigh | xhigh |
| max | max | max |

## 4. Other harnesses

1. Read `routes.json`.
2. Classify the task to a route per `SKILL.md`.
3. Pick the primary on its backend.
4. On unavailability, take the next fallback and clamp its effort.
5. Enforce the guardrails and the escalation ladder.

## 5. Not verified

- Open-ended web search on the OpenRouter fallback.
- OpenRouter's "bring your own subscription" gateway mode with a Pro login. The terms were not checked; nothing here depends on it.
