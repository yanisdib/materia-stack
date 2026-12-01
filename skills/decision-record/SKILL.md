---
name: decision-record
description: Turn decisions, implementation plans, ADRs and design notes into dense implementation specs, each with a feature map, a sequence diagram, exact interfaces and verifiable acceptance criteria, then file them as GitHub issues or GitLab work items, or keep them as drafts under specs/draft when no tracker client is available. Use when the user asks to turn a decision, plan, ADR or design into issues, work items, tickets or specs, to hand work off to another agent or to the team, or to break a plan into implementable units.
---

Turn settled decisions into specs that one agent can implement in a fresh context window, with no access to the conversation that produced them, and that a person can grasp in under a minute. A spec is dense: every section answers a question the implementer would otherwise guess at.

A spec decides nothing and validates nothing. It records decisions already made, each one traced to its source, with the rejected alternative and why. A choice no source settled is an open question, and an open question blocks filing. Never fill a gap with your own judgment to make a spec look complete.

One spec is one independently implementable, independently testable unit, and one handoff to one fresh context window.

Not for everything that becomes an issue. A bug or chore with no decision behind it, such as a typo, a dependency bump or a flaky test, gets filed directly with one of the commands in `references/trackers.md`, not specified. A decision nobody has made yet gets resolved first, in whatever the project uses for that; this skill records decisions, it does not reach them.

## Workflow

Copy this checklist and tick it off:

```
- [ ] 1. Collect the inputs
- [ ] 2. Preflight the tracker
- [ ] 3. Carve the units
- [ ] 4. Choose the form and write each spec
- [ ] 5. Check until clean
- [ ] 6. File, or stop at drafts
- [ ] 7. Report
```

Read [references/spec-template.md](references/spec-template.md) before step 4; it holds the exact section structure, the acceptance criteria forms and a filled example. Read [references/visuals.md](references/visuals.md) before you draw the diagrams in step 4. Read [references/trackers.md](references/trackers.md) before step 2; it holds the detection commands, the filing flags for both trackers, and the fallback.

### 1. Collect the inputs

Read every input the user named, in full: decision records, ADRs, implementation plans, design notes, meeting notes, threads. Then read what they point at.

Separate what is settled from what is open as you read. Build two lists:

- **Decided**: the choice, the document and line that made it, and the alternative it rejected with the stated reason. A decision with no recorded reason is still a decision; record it with "reason not recorded".
- **Open**: every choice the inputs leave unresolved, contradict each other on, or defer. Keep the exact wording that reveals the gap.

Then read the code the work touches, enough to name real things: the files that will change, the existing signatures the new code calls, the test command, the config keys, the service dependencies. A spec that names a path that does not exist, or a function whose shape it guessed, sends the implementer down a false trail. Verify each path and signature you write.

Ask the user only about an open question that changes how the work is carved up, and ask with your question tool if you have one, in one batch. Everything else goes to `## Open questions` in the spec it belongs to.

### 2. Preflight the tracker

Decide the destination before writing, so you know what you are promising. Follow the branch table in `references/trackers.md`:

```sh
git remote get-url origin
command -v gh && gh auth status
command -v glab && glab auth status
```

- **A client is present and authenticated** for the host the remote points at: that is the tracker. Say which one.
- **The client is missing**: name the one install command for the user's platform, ask them to install it, and continue to the drafts. Do not install it yourself, and never substitute a browser, a hand-rolled API call or a pasted credential.
- **The client is present but not authenticated**: give the sign-in command and continue to the drafts.
- **Both clients are present and the remote is ambiguous**: ask which tracker to file to.

Specs are written either way. The tracker decides only whether step 6 files them.

### 3. Carve the units

Split the work into the smallest units that are each independently implementable and independently testable. Judge a candidate unit against all four:

1. One agent can finish it in one context window, with room left to reason.
2. Its acceptance criteria can be settled without another unit landing first.
3. It has one feature map. Two unrelated sequence diagrams mean two specs.
4. It leaves the repository working. A unit that only compiles once its sibling lands is not a unit; fold them together or put the interface in the first one.

Then record the order: for each unit, which specs must land first. Write the set as a dependency list, not a narrative, and keep it acyclic. Units with no path between them can be implemented in parallel, and saying so in the spec is what lets several agents run at once.

Number the specs in dependency order, from the next free number under `specs/`, counting `specs/draft/` and `specs/filed/` together so a number is never reused. Start at `001` when `specs/` does not exist yet. Name each file `specs/draft/<nnn>-<slug>.md`.

When two units must touch one file, the earlier spec owns it and creates it; the later one names the file and says exactly what it changes there. Neither spec may assume the other's edit.

Prefer more, smaller specs over fewer, larger ones. A spec whose body passes 60,000 characters is too big: split it at a seam in its feature map.

### 4. Choose the form and write each spec

A unit whose interfaces or carving is blocked by an open question cannot be specified: there is nothing settled to specify yet. Never pad the sections with pointers to the question. Put the choice to the user and let them pick, since which artifact to produce is itself a decision:

1. **A spike spec** (`type: spike`): nine sections, no interfaces, no diagrams, no acceptance criteria. Its deliverable is the answer to the question, and the feature spec follows once that answer lands. `references/spec-template.md` holds the form.
2. **Stop**: write nothing. Report the questions with who or what must answer each, and let the project settle them first.
3. **A draft feature spec with its gaps named**: everything settled is recorded, and each blocked section says what blocks it. The check reports `SP14` on it and filing stays blocked, by design.

When nobody is available to answer, write the spike: it invents nothing and loses nothing. Say which form you chose and why.

Write to `specs/draft/<nnn>-<slug>.md`, following `references/spec-template.md` exactly: the check parses the headings. Create `specs/draft/` when it does not exist.

Fill every section with what that section owns, and nothing else:

- Carry each decision with its source and its rejected alternative. This is the part no implementer can reconstruct, and the reason the spec exists.
- Make the exact shapes exact: signatures, schemas, endpoints, keys, error values, copied from the repository where they already exist and written in full where they do not.
- Draw the feature map and the sequence diagram from `references/visuals.md`. Mark new and changed nodes, and use the repository's own names.
- State what must not change beside what must: the behavior the work has to preserve is the invariant an implementer breaks first.
- Write at least three numbered acceptance criteria, each verifiable and covering the error and edge cases, not only the happy path.
- Give the exact commands that prove the work, so the implementer can check itself instead of declaring success. A spec with no runnable check is a spec that comes back wrong.
- Put unresolved choices in `## Open questions`, each with who or what must answer it. Leave `None.` only when none remain. Quote the input's own wording for the gap; that section is the one place a `TBD` belongs.
- A question that does not block this unit's own work does not belong there. It belongs in `## Open questions` of the spec it does block, or under `Out of scope` when no spec needs it. Keep the section to what stops this unit, so that the filing gate stays absolute rather than a judgment call.
- When an open question blocks a whole section, write what is settled, name the blocking question in that section, and leave the rest out. A partial spec that is honest about its gaps beats a complete-looking one with invented content. It stays a draft either way.
- When nobody is available to answer a question, record it and carry on. Never answer it yourself.

Keep repository-wide rules out of the spec. Conventions, style and the general build commands belong in the repository's agent instructions file; the spec carries only what is specific to this unit. Repeating them burns the attention the implementer needs for the work.

### 5. Check until clean

Run the bundled check on every spec you wrote. It needs Node 18 or later and no packages:

```sh
node <this-skill-dir>/scripts/check-spec.mjs specs/draft/*.md
```

It prints one line per finding, `LEVEL ID file:line message`, and exits 1 while any `ERROR` remains. Fix each finding and run it again. Repeat until it passes. Fix each `WARN` too, or state why it stays.

Two warnings are not judgment calls but hard gates, and the filing script enforces both: `SP05`, an open question remains, and `SP14`, the spec defers its interfaces or steps to something undecided. A spec carrying either one stays a draft. Pass every spec in one command, so that a path one spec creates is not reported as missing in the spec that depends on it. When Node is not available, apply the rules in the "What the check enforces" table of `references/spec-template.md` by hand.

The check reads structure, not meaning. Once it passes, reread each spec against its sources: every decision traceable, every path real, every criterion settleable by a command in `## Verification`.

### 6. File, or stop at drafts

With no usable client, stop here. The drafts are the deliverable, complete and handoff-ready; nothing is cut because filing is unavailable.

With a client, file through the bundled script, which orders the specs by dependency, creates the labels, files each spec body, writes the issue URL back into the spec and moves it to `specs/filed/`:

```sh
node <this-skill-dir>/scripts/file-specs.mjs --tracker gh --repo <owner>/<repo> specs/draft/*.md
node <this-skill-dir>/scripts/file-specs.mjs --tracker gh --repo <owner>/<repo> --execute specs/draft/*.md
```

The first command plans and files nothing. Show its plan to the user and get their approval before the second: filing notifies a team and cannot be quietly undone. The script refuses a spec that fails the check, holds an open question or defers its work, and it files a batch only when every spec in it passes. Fix a blocked spec, or leave it out of the command and file it later; never file around it, since a spec that depends on it would then point at nothing.

If the script cannot run, file by hand with the commands in `references/trackers.md`, in dependency order, and apply the links in a second pass once every issue number exists.

### 7. Report

In a few lines:

- The tracker, or why there is none yet and the one command that fixes it.
- One line per spec: number, title, the issue URL or the draft path, and what it depends on.
- Which specs can be implemented in parallel.
- Every open question still unanswered, and what it blocks.
- Any link the client could not set, left for the user.

Do not paste a spec into the reply. Say where it is.

## Handing a spec to an implementer

A filed spec is a complete brief on its own. When you hand one to another agent, give it the issue URL or the spec path and nothing else from this conversation: that is the point of the artifact, and the fresh context is what keeps the implementer's attention on the work. Hand out one spec per agent, and only specs whose dependencies have landed.

## Updating a spec

A spec already filed is changed by editing the spec file and updating the issue body from it, never by editing the issue alone; the file and the issue must not drift. A decision that reverses a filed spec is a new decision: record it in its source document first, then update the spec's `## Decisions carried` with the new row and the reason, and say in the report what changed. Never silently rewrite history an implementer may already be working from.
