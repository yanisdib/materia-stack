<p align="center">
  <img src="icon.png" alt="materia-stack icon" width="200">
</p>

# materia-stack

Agent skillset for different domains.

## Skills

- **exploration**: interviews you in numbered question rounds until every decision about an idea, design, or plan is resolved, then recaps the result.
- **commit**: proposes commits in the repo's message style, recommends atomic commits for large or mixed changes, and commits only after you approve or revise each proposal.

## Install

With the `skills` CLI, for any supported agent:

```sh
npx skills add yanisdib/materia-stack
```

As a Claude Code plugin:

```
/plugin marketplace add yanisdib/materia-stack
/plugin install materia-stack@materia-stack
```

## Layout

Skills live in `.agents/skills/<name>/SKILL.md`, the agent-neutral location. `.claude/skills/<name>` is a symlink to each one, so Claude Code reads the same files when you work in this repo. The plugin manifest in `.claude-plugin/` points at `.agents/skills/`.

To add a skill, create `.agents/skills/<name>/SKILL.md` and symlink it:

```sh
ln -s ../../.agents/skills/<name> .claude/skills/<name>
```

## License

MIT. See `LICENSE`.
