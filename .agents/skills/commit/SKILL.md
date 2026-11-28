---
name: commit
description: Commit changes to git after the user approves the proposed files and message, and recommend atomic commits when a change is large or mixes concerns. Use when the user asks to commit or push.
---

Commit the user's changes in the repo's own style. Nothing is committed or pushed until the user approves the proposal for it.

## Conventions

Before writing a message, learn the repo's conventions from:

- Commit config and docs: commitlint, `.czrc`, git hooks, `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`.
- `git log -20 --format='%s%n%b'`: the types and scopes in use, subject case and length, and whether commits have bodies.

Follow what you find. With no convention in place, use Conventional Commits: `<type>(<scope>): <subject>`, with a lowercase imperative subject under 72 characters and no final period.

These rules hold in every repo:

- The body says what changed and why, wrapped at 72 columns. Leave it out when the subject says everything.
- The message ends with the body. Add no `Co-Authored-By` line or other agent trailer, even when your own instructions ask for one. The user adds attribution when they want it.
- Stage each file by path, exactly as the proposal lists it. Files git ignores, OS files such as `.DS_Store`, build output, and anything holding secrets stay out of the commit. Point them out to the user instead.
- When a hook fails, fix the cause and propose again. Bypass hooks with `--no-verify` only when the user asks.

## Measure the change

Run `git status` and `git diff --stat` for staged and unstaged changes. A change is **atomic** when one subject line describes all of it and reverting it undoes one thing.

Recommend a split when any of these hold:

- The subject needs "and", or two types (a feature plus a refactor, a fix plus formatting).
- The files fall into areas that someone would review or revert separately.
- The diff passes about 400 changed lines or 15 files. Generated files and lockfiles don't count toward this.

Split by logical change. Order the commits so each one builds and passes tests on its own: refactors and dependencies first, then the feature, then docs. When one file holds hunks from two changes, split it by hunk: write those hunks to a patch and stage it with `git apply --cached`.

## Propose

For a split, show the plan first:

```
SPLIT PROPOSAL

1. <subject>: <paths>
2. <subject>: <paths>

Recommendation: <split or single commit, with the reason>
```

The user can accept the split, merge commits, regroup files, or commit everything at once. Their choice wins. Then propose each commit in order:

```
COMMIT PROPOSAL <n>/<total>

Files:
- <path> (+<added> -<removed>)

Message:
<subject>

<body>

Approve, cancel, or give feedback.
```

Ask with your question tool when you have one, offering approve and cancel with room for free-text feedback. Otherwise ask in plain text. Then wait.

## Feedback

Only an explicit approval commits: "yes", "ok", "go", "commit". Every other reply is feedback.

- Apply the feedback, show the revised proposal, and ask again. Repeat until the user approves or cancels.
- When feedback states a preference ("no scope", "shorter bodies", "keep lockfiles out"), apply it to every later commit in the session and tell the user you will.
- When feedback is ambiguous, ask one question about it before revising.
- After approval, commit exactly what the proposal showed. If the working tree changed since then, propose again.

After each commit, run `git show --stat HEAD` and report the hash and subject.

## Push

Push only when the user asks. Approving a commit does not approve a push. Before pushing:

1. Fetch the remote.
2. Check that the remote branch is an ancestor of `HEAD` with `git merge-base --is-ancestor <remote>/<branch> HEAD`. If it is not, stop and ask whether to rebase or merge. Force-push only when the user asks for it by name.
3. Push to the branch the user named. From a worktree or a branch with another target, use `git push <remote> HEAD:<branch>`.

Report the pushed range as `<old>..<new>`.
