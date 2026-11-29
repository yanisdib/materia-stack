---
name: skill-authoring
description: Check a skill against the skill authoring best practices and rewrite it until it follows them, covering frontmatter, length, progressive disclosure, references, wording, scripts and portability. Use when creating, editing, or reviewing a skill or a SKILL.md file, or when another skill-making tool has just written one.
---

Bring a skill in line with the skill authoring best practices: check every rule, fix what fails, and check again until it passes. The rules, with an ID, check and fix for each, are in [references/rules.md](references/rules.md). Read it in full before the audit.

## Target

The target is the directory that holds the skill's `SKILL.md`. When the user is creating a skill, run this after the first draft exists, and again after each major revision. When the target is unclear, ask which skill.

For a new skill, write three evaluation scenarios before the body grows (rule T01). Each one is a query, its input files and the expected behavior. Put them where the repo keeps evals, or in the skill's `evals/evals.json`, and confirm the location with the user.

## Workflow

Copy this checklist and tick it off:

```
- [ ] 1. Run the checker
- [ ] 2. Audit the manual rules
- [ ] 3. Fix
- [ ] 4. Re-check until clean
- [ ] 5. Report
```

### 1. Run the checker

Run the bundled script from this skill's directory. It needs Node 18 or later and no packages:

```sh
node <this-skill-dir>/scripts/check-skill.mjs <target-skill-dir>
```

It prints one line per finding, `LEVEL RULE file:line message`, and exits 1 when any `ERROR` remains. When Node is not available, apply the **Script** rules from `references/rules.md` by hand.

### 2. Audit the manual rules

Read the whole skill, bundled files included, and judge each **Manual** rule in `references/rules.md`. Record each failure with its rule ID, file and line, as the script does. Judge against the skill's own purpose: a fragile migration needs exact commands (C02), a review guide needs room for judgment.

### 3. Fix

Edit the skill to fix every `ERROR` and every manual failure. Fix `WARN` findings too, unless the skill has a reason for them; a skill built for one harness may name its tools (P01). Keep the author's intent, behavior and voice; change how the skill says things, not what it does.

Ask the user before you:

- Rename the skill or its directory (F05), since that breaks installs and links.
- Delete content rather than move or reword it.
- Change what the skill does, such as its steps, outputs or triggers.

### 4. Re-check until clean

Run the checker again and repeat the audit on what you changed. Go back to step 3 until no `ERROR` remains and each remaining `WARN` has a stated reason.

### 5. Report

End with one line per rule that failed, grouped by outcome:

```
SKILL AUDIT: <skill-name>

Fixed
- <ID> <file>:<line>: <what was wrong> → <what you changed>

Kept
- <ID> <file>:<line>: <finding>, because <reason>

Open
- T01–T03: <tests still to run, and how>
```

Testing rules T01–T03 need real runs on each model the skill targets. Mark them open unless you ran them, and offer to run the evaluation scenarios with a fresh sub-agent that has only the skill loaded, if your harness has sub-agents.
