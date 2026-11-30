<p align="center">
  <img src="icon.png" alt="materia-stack icon" width="200">
</p>

# materia-stack

Agent skillset for different domains.

## Skills

- **exploration**: interviews you in numbered question rounds until every decision about an idea, design, or plan is resolved, then recaps the result.
- **commit**: proposes commits in the repo's message style, recommends atomic commits for large or mixed changes, and commits only after you approve or revise each proposal.
- **evidence**: researches a topic across the web and writes `docs/research.md`, where every claim cites graded sources and carries a verdict, and vetted practitioners' experience is kept apart from research findings. A bundled check verifies the document's citations.
- **skill-authoring**: checks a skill against the skill authoring best practices, with a bundled checker for the mechanical rules, and rewrites it until it passes.
- **model-router**: routes sub-agent work to a model class and effort by task nature, with escalation rules, guardrails and fallbacks. Profiles map the classes to the models you can reach, on Claude Code, Copilot, Codex, OpenCode, Antigravity or OpenRouter.

## Agents

The seven agents are the Claude Code routes the model-router uses. They are generated from `.agents/skills/model-router/profiles/default.json`. For other harnesses, run `node .agents/skills/model-router/scripts/router.mjs generate --profile <path>`.

- **scout**: maps repos, digests logs, makes small localized edits; fast class, low.
- **web-extractor**: extracts named facts from known URLs; fast class, low.
- **web-researcher**: searches the web for sourced facts; fast class, medium.
- **web-analyst**: compares sources and resolves conflicts; mid class, medium.
- **implementer**: writes code from a clear spec within a file allowlist; mid class, medium.
- **reviewer**: read-only first-pass review of a diff; mid class, high.
- **architect**: read-only architecture and merge-quality decisions; flagship class, high.

In the default profile these are Haiku, Sonnet and Opus. Red-team and every fallback run through OpenRouter, called by your own harness; `resolved.json` and `references/harnesses.md` define how.

## Use your own models

Copy the default profile, edit it, check it, then generate:

```sh
cp .agents/skills/model-router/profiles/default.json .agents/skills/model-router/profile.local.json
# edit profile.local.json: backends, models, billing
node .agents/skills/model-router/scripts/router.mjs doctor
node .agents/skills/model-router/scripts/router.mjs generate
```

`profile.local.json` is gitignored. Examples are in `.agents/skills/model-router/profiles/examples/`.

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
