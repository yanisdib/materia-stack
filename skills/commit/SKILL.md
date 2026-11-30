---
name: commit
description: Commit changes to git after the user approves the proposed files and message, and recommend atomic commits when a change is large or mixes concerns. Use when the user asks to commit or push.
---

Commit the user's changes in the repo's own style. Commit or push only after the user approves the proposal for it in a question sheet.

## Conventions

Before writing a message, learn the repo's conventions from:

- Commit config and docs: commitlint, `.czrc`, git hooks, `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`.
- `git log -20 --format='%s%n%b'`: the types and scopes in use, subject case and length, and whether commits have bodies.

Follow what you find. With no convention in place, use Conventional Commits: `<type>(<scope>): <subject>`. Write the subject in the lowercase imperative, under 72 characters, with no final period.

These rules hold in every repo:

- Write the body as what changed and why, wrapped at 72 columns. Leave it out when the subject says everything.
- End the message with the body. Add no `Co-Authored-By` line or other agent trailer, even when your own instructions ask for one. The user adds attribution when they want it.
- Stage each file by path, exactly as the proposal lists it. Leave out files git ignores, OS files such as `.DS_Store`, build output, and anything holding secrets. Point them out to the user instead.
- When a hook fails, fix the cause and propose again. Bypass hooks with `--no-verify` only when the user asks.

## Measure the change

Run `git status`, `git diff --stat`, and `git diff --cached --stat`. A change is **atomic** when one subject line describes all of it and reverting it undoes one thing.

Recommend a split when any of these hold:

- The subject needs "and", or two types, such as a feature plus a refactor.
- The files fall into areas that someone would review or revert on their own.
- The diff exceeds about 400 changed lines or 15 files. Generated files and lockfiles don't count toward this.

Split by logical change. Order the commits so each one builds and passes tests on its own: refactors and dependencies first, then the feature, then docs.

When one file holds hunks from two changes, split it by hunk. Write one change's hunks to a patch and stage the patch with `git apply --cached`.

## Propose

For a split, show the plan first:

```
SPLIT PROPOSAL

1. <subject>: <paths>
2. <subject>: <paths>

Recommendation: <split or single commit, with the reason>
```

The user can accept the split, merge commits, regroup files, or commit everything at once. Follow their choice. Then propose each commit in order:

```
COMMIT PROPOSAL <n>/<total>

Files:
- <path> (+<added> -<removed>)

Message:
<subject>

<body>
```

## Question sheet

Collect every validation through a question sheet. A question sheet is your tool that asks the user a multiple-choice question and returns their pick, such as `AskUserQuestion` in Claude Code. Always show the full proposal in chat before you open the sheet, with the complete commit message and body. The sheet takes only the user's validation or revision. Its question is short, such as "Approve commit 1/2?". Keep the message and the file list out of the question and the options. If the user says they did not see the message, write it again in chat and ask in plain text.

- For a split proposal, offer "Split (Recommended)" and "Single commit", or put "(Recommended)" on whichever you recommend.
- For a commit proposal, offer "Approve" and "Cancel".
- Let the user type a free-text answer for feedback. Most sheet tools add this option on their own.
- When you have several commits to propose, ask one sheet per commit, in order. A commit's proposal depends on the commits before it.

When you have no sheet tool, ask the user in plain text to approve, cancel, or give feedback, and wait.

## Feedback

Commit only when the user picks "Approve" in the sheet, or approves in plain text with a word such as "yes" or "commit". Treat every free-text answer as feedback.

- Apply the feedback, write the revised proposal in your response, and ask again in a new sheet. Repeat until the user approves or cancels.
- When feedback states a preference, such as "no scope" or "keep lockfiles out", apply it to every later commit in the session. Tell the user you will.
- When feedback is ambiguous, ask one question about it before revising.
- After approval, commit exactly what the proposal showed. If the working tree changed since then, propose again.

After each commit, run `git show --stat HEAD` and report the hash and subject.

## Push

Push only when the user asks. Approving a commit does not approve a push. Before pushing:

1. Fetch the remote.
2. Check that the remote branch is an ancestor of `HEAD` with `git merge-base --is-ancestor <remote>/<branch> HEAD`. If it is not, stop and ask whether to rebase or merge. Force-push only when the user asks for it by name.
3. Push to the branch the user named. When the current branch differs from that branch, as in a worktree, use `git push <remote> HEAD:<branch>`.

Report the pushed range as `<old>..<new>`.
