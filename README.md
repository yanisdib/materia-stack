<p align="center">
  <img src="icon.png" alt="materia-stack icon" width="200">
</p>

# materia-stack

Agent skillset for different domains.

## Skills

- **exploration**: interviews you in numbered question rounds until every decision about an idea, design, or plan is resolved, then recaps the result.
- **commit**: proposes commits in the repo's message style, recommends atomic commits for large or mixed changes, and commits only after you approve or revise each proposal.
- **skill-authoring**: checks a skill against the skill authoring best practices, with a bundled checker for the mechanical rules, and rewrites it until it passes.
- **model-router**: routes sub-agent work to the right model and effort by task nature, with escalation rules, guardrails and fallbacks.

## Agents

The seven agents are the Claude Code routes the model-router uses:

- **scout**: maps repos, digests logs, makes small localized edits; Haiku, low.
- **web-extractor**: extracts named facts from known URLs; Haiku, low.
- **web-researcher**: searches the web for sourced facts; Haiku, medium.
- **web-analyst**: compares sources and resolves conflicts; Sonnet, medium.
- **implementer**: writes code from a clear spec within a file allowlist; Sonnet, medium.
- **reviewer**: read-only first-pass review of a diff; Sonnet, high.
- **architect**: read-only architecture and merge-quality decisions; Opus, high.

OpenRouter routes (red-team and every fallback) are called by your own harness; the registry `routes.json` and `references/harnesses.md` define how.

## Install

With the `skills` CLI, for any supported agent:

```sh
npx skills add yanisdib/materia-stack
```

`npx skills add` installs the skills only; the agents ship with the plugin.

As a Claude Code plugin:

```
/plugin marketplace add yanisdib/materia-stack
/plugin install materia-stack@materia-stack
```

## Layout

Skills live in `.agents/skills/<name>/SKILL.md`, the agent-neutral location. `.claude/skills/<name>` is a symlink to each one, so Claude Code reads the same files when you work in this repo. The plugin manifest in `.claude-plugin/` points at `.agents/skills/`. Agents live in `agents/` (the plugin default), with `.claude/agents/<name>.md` symlinks.

To add a skill, create `.agents/skills/<name>/SKILL.md` and symlink it:

```sh
ln -s ../../.agents/skills/<name> .claude/skills/<name>
```

To add an agent, create `agents/<name>.md` and symlink it:

```sh
ln -s ../../agents/<name>.md .claude/agents/<name>.md
```

## License

MIT. See `LICENSE`.
