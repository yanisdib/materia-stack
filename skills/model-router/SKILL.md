---
name: model-router
description: Route each request to the model class its task needs. Delegate to a sub-agent on that model whenever it differs from the session model, and choose its model, effort, brief and isolation, with escalation rules, guardrails and fallbacks. Use on every user request before acting, and before delegating work or picking a model for one.
---

Route each delegated task to the cheapest model class that can do it, at the lowest effort that works, with a brief that carries only what it needs. Models are classes: fast, mid and flagship. `routes.json` sets each route's class, effort and tools. The user's profile says which models they can reach.

## Every request

You are the lead. You route, brief, verify and synthesize. The work runs on the route's model, not on the model the user picked for the session.

Where the harness runs hooks, `scripts/hook.mjs` enforces routing by action, with `resolved.json`, `catalog.json` and `lead_policy` in `routes.json`. A neutral core with one adapter per harness (Claude Code, Codex, Copilot, Antigravity, OpenCode) finds your class from your model. When a lead tool's route has another class, it names the call to make: it denies web search, web fetch and reads past a per-prompt budget, and asks the user to confirm edits (where the harness cannot ask, `lead_policy.ask_fallback` decides). It blocks generic agents and forks and, where the harness lets it, sets every route agent's `model` and `effort`. Follow its reasons. A prompt holding `#inline` lifts the lead limits for that turn. Section 4 of `references/harnesses.md` has the details.

Without hooks, run this on each request:

1. Pick the route from the table below. If none fits, answer inline and stop. Examples: a question you can answer from what is already in context, a clarifying question, or a reply about results.
2. Find your class: look up your model in `catalog.json`. If it is not listed, treat yourself as flagship.
3. If the route's class differs from yours in either direction, delegate. An Opus lead sends a routine edit to `implementer` on Sonnet and a repo search to `scout` on Haiku. A Sonnet lead sends upfront architecture to `architect` on Opus.
4. If the classes match, delegate only when the input is large or noisy (web pages, logs, big repos) or the task is a review, which needs a fresh context. Otherwise do it inline: multi-agent runs cost about 15x the tokens of chat.
5. Write the brief and invoke the agent as **Invoking** says.

Either way, do not wait for the user to ask for a sub-agent, and do not keep routed work because it looks small: size does not change the class. Lead work stays inline: a few targeted reads to write the brief, running the verify command and `git diff --name-only`, reverting edits outside the allowlist, and the final answer.

## Routes

| Task | Route | Class |
|---|---|---|
| Known doc URLs | `web-extractor` | fast |
| Open web search for facts | `web-researcher` | fast |
| Compare or judge sources, conflicting evidence, subtle topics | `web-analyst` | mid |
| Repo search or mapping, huge logs, test boilerplate, localized machine-verifiable edits, context packs | `scout` | fast |
| Code from a clear spec | `implementer` (medium; high when complex) | mid |
| First-pass PR or diff review | `reviewer` | mid |
| Multi-service architecture upfront, ambiguous spec, PR merge quality, boundary adherence | `architect` | flagship |
| Hostile review for logic flaws, races, security holes | `red-team` | flagship |

A routine ticket with a clear spec goes to `implementer` at medium, never to `architect`.

## Brief

Always use a fresh sub-agent through its named agent, never a fork: a fork inherits the whole conversation and ignores tool and model settings. When your harness has no sub-agents, say so once, do the work inline and keep the same brief fields as a checklist.

- Web briefs list explicit URLs: `.md`, `llms.txt` or raw docs pages, one hop, no crawling, primary sources over aggregators. Name the facts to find; fast models at low effort skip searches otherwise.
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

Start at the effort in the route's resolved primary. Raise one step only after a failure, and stay inside the route's `allowed_efforts` in `routes.json`.

Never:
- implementer at low;
- a mid-class model writing code above high (a model's `caps.write_effort_cap` can lower this);
- a flagship model at max, except red-team when the user asks.

Reserve xhigh for risky diffs (auth, concurrency, money, migrations, multi-service) and escalations. Red-team runs at high.

## Escalation

The ladder in `routes.json`, by class:

1. Mid, medium, or high if the task is complex.
2. Mid, high, one retry with a fresh brief: diff so far, failing output, related interfaces.
3. Flagship, high.
4. Flagship, xhigh.
5. Stop and report.

Escalate to flagship only when a mid model fails twice on the same bug, edits unrelated files, or the spec has subtle cross-service ambiguity. Check `git diff --name-only` against the allowlist and compare failure signatures (failing test id plus first error line) between attempts.

Mid xhigh is for read-only review or diagnosis, never for writing. A flagship model writes only through escalation: re-invoke `implementer` at the step's class and effort.

Start at flagship only for upfront architecture, ambiguous specs, and merge-quality or boundary checks.

## Guardrails

- Scout and any dispatch fallback never decide cross-service architecture and never make security edits unless a verify command passes. You run the verify command and `git diff --name-only`, and revert anything outside the allowlist or under `sensitive_paths`.
- Scout edits at most 3 files and 150 lines, and runs no shell.
- No reviewer at any effort edits files or commits. Red-team is read-only.
- Pass a mid model only the diff, related interfaces and test results.
- Fallbacks cross family and keep class. Use one only when the primary is unavailable (allowance exhausted, rate-limited, overloaded), never because the task is big. If the fallback's backend is not reachable from your harness, report the outage and ask the user.

## Red-team flow

1. Send the red-team model only the original intent, the diff, related interfaces and test results. Never send the implementer's reasoning or earlier review findings.
2. It returns JSON that follows `references/red-team-findings.schema.json`, ranked, each finding with an exploit.
3. A `reviewer` at high confirms or refutes each finding with a failing test or trace.
4. Only confirmed findings go to `implementer`, or to a flagship model for boundary or cross-service issues.
5. The reviewing family must differ from the author's family. If the red-team chain is exhausted, report it and ask the user instead of substituting another model.

## Invoking

Read `resolved.json` in this directory for the default profile. For another profile, run `node scripts/router.mjs resolve` (Node 18 or later, no packages) to get this user's model, effort and fallbacks per route. Use the entry's `harness` and `mode`.

For a route whose step runs on `claude-code`, call the Agent tool with:

- `subagent_type`: the route name, or the plugin-prefixed name that `/agents` lists.
- `model`: the step's `runtime_id` (`haiku`, `sonnet` or `opus`).
- `effort`: the step's effort.

Pass `model` and `effort` on every call, even though the agent file sets them. Explicit values keep the sub-agent off the session model, and escalation changes them.

Never run routed work through `general-purpose`, `Explore`, `Plan`, `claude`, a fork or any agent that has no route. They run on the session model. If the route's agent is not installed, say so, point to section 4 of `references/harnesses.md`, and ask the user. Do not swap in a generic agent.

For a step on `dispatch` (red-team in the default profile), follow section 5 of `references/harnesses.md`. Never run it on a native agent.

- Read `references/harnesses.md` for the profile format, per-harness file keys and the dispatch contract.
- Read `references/evidence.md` to see the source of a rule before changing it.
- Run `node scripts/router.mjs doctor` after editing a profile, and `generate` to write agent files.
