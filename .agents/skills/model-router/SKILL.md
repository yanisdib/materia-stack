---
name: model-router
description: Choose the model, effort, brief and isolation for a sub-agent by task nature, with escalation rules, guardrails and fallbacks. Use before delegating work to a sub-agent or picking a model for one.
---

Route each delegated task to the cheapest model that can do it, at the lowest effort that works, with a brief that carries only what it needs. `routes.json` is the source of truth for models, efforts, tools and fallbacks; this file is the policy.

## Delegate or inline

Delegate only when the input is large or noisy (web pages, logs, big repos), the output is a bounded summary, patch or findings, or independent review is needed. A single chain that fits in your context is done inline: multi-agent runs cost about 15x the tokens of chat.

## Routes

| Task | Route |
|---|---|
| Known doc URLs | `web-extractor` |
| Open web search for facts | `web-researcher` |
| Compare or judge sources, conflicting evidence, subtle topics | `web-analyst` |
| Repo search or mapping, huge logs, test scaffolding, localized machine-verifiable edits, context packs | `scout` |
| Code from a clear spec | `implementer` (medium; high when complex) |
| First-pass PR or diff review | `reviewer` |
| Multi-service architecture upfront, ambiguous spec, PR merge quality, boundary adherence | `architect` |
| Hostile review for logic flaws, races, security holes | `red-team` |

A routine CRUD or UI ticket with a clear spec goes straight to `implementer` at medium and never to `architect`.

## Brief

Always use a fresh subagent through its named agent, never a fork: a fork inherits the whole conversation and ignores tool and model settings.

- Web briefs list explicit URLs: `.md`, `llms.txt` or raw docs pages, one hop, no crawling, primary sources over aggregators. Name the facts to find; Haiku at low effort skips searches otherwise.
- Code briefs carry the spec, the git diff, related interfaces and test results only, plus a file allowlist. No conversation history.
- Prefer a scout context pack over raw files or logs.

Template:

```
Objective: <one sentence: the decision or change this output feeds>
Date: <today>
Find / change: <facts to find, or the change to make>
Inputs: <URLs | diff, related interfaces, test results>
Allowlist: <files that may be edited; omit when read-only>
Verify: <command the lead runs afterwards>
Output: <format and cap>
Boundaries: <what not to do>
```

## Effort

Start at the route's `primary.effort`. Raise one step only after a failure, and stay inside `allowed_efforts`.

Never:
- implementer at low;
- Sonnet writing code above high (max cuts the pass rate about 5% through out-of-scope edits);
- Opus at max.

Reserve xhigh for risky diffs (auth, concurrency, money, migrations, multi-service) and escalations. Red-team runs at high; use max only when the user asks.

## Escalation

The ladder in `routes.json`:

1. Sonnet medium, or high if the task is complex.
2. Sonnet high, one retry with a fresh brief: diff so far, failing output, related interfaces.
3. Opus high.
4. Opus xhigh.
5. Stop and report.

Escalate to Opus only when Sonnet fails twice on the same bug, edits unrelated files, or the spec has subtle cross-service ambiguity. Check `git diff --name-only` against the allowlist, and compare failure signatures (failing test id plus first error line) between attempts.

A Sonnet xhigh pass is for read-only review or diagnosis, never for writing. Opus writes only through escalation: re-invoke `implementer` with `model: opus`.

Start at Opus only for upfront multi-service architecture, ambiguous specs, and PR merge quality or boundary checks.

## Guardrails

- Scout and its DeepSeek fallback never decide cross-service architecture and never make security edits unless a verify command passes. You run the verify command and `git diff --name-only`, and revert anything outside the allowlist or under `sensitive_paths`.
- No reviewer at any effort edits files or commits. Red-team is read-only.
- Pass Sonnet only the diff, related interfaces and test results.
- Fallbacks cross family and keep class. Use one only when the primary is unavailable (allowance exhausted, rate-limited, overloaded), never because the task is big. If the fallback's backend is not reachable from your harness, report the outage and ask the user.

## Red-team flow

1. Send the red-team model only the original intent, the diff, related interfaces and test results. Never send the implementer's reasoning or earlier review findings.
2. It returns JSON that follows `references/red-team-findings.schema.json`, ranked, each finding with an exploit.
3. A `reviewer` at high confirms or refutes each finding with a failing test or trace.
4. Only confirmed findings go to `implementer`, or to Opus for boundary or cross-service issues.
5. The reviewing family must differ from the author's family. If the red-team chain is exhausted, report it and ask the user instead of substituting Opus.

## Invoking

In Claude Code, call the Agent tool with `subagent_type` set to the route's agent. Pass `model` or `effort` only to override (escalation). Everything else, including OpenRouter routes and other harnesses, is in `references/harnesses.md`. Evidence for each rule is in `references/evidence.md`.
