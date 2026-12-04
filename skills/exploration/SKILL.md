---
name: exploration
description: Explore an idea, design, or plan by interviewing the user in numbered question rounds until every decision is resolved, and record them in docs/decision-map.md. Use when the user wants to think an idea through before planning it, or asks to explore one.
---

Explore the user's idea until it is mature enough to plan. Question the user with the Socratic method until nothing is left to ask and you and the user agree on every aspect of the idea.

## The decision map

Chart the idea as a **decision map**. The user's original request is the origin. Each node is a decision, linked to the decisions that depend on it.

A decision is **decided** once the user explicitly chooses. The **frontier** is every open decision whose dependencies are all decided. You can ask these now without guessing at answers you haven't heard. A decision that depends on another open one belongs to a later frontier.

Write the map to `./docs/decision-map.md`. Use exactly that name, in the `docs` folder at the project root. Create the folder if it is missing. If you're not in the repository the idea belongs to, say so before creating the file. Follow the layout in [references/decision-map-template.md](references/decision-map-template.md). The file has four parts, each with one job:

- **Status, at the top.** The recap, the current round and its frontier, and the **Open** list: every decision or check still needing a call, written as its full question, with the reason and the blocking condition if any. A session that loses its context must be able to resume from this part alone.
- **Part 1, Decisions.** Grouped by the round and frontier in which each was asked. Every decision is a full entry with its state shown, `DECIDED` or `OPEN`, and these fields:
  - **Question**: the question as asked, in full, so the entry reads on its own.
  - **Decision**: the choice, with any detail the user added.
  - **What it means**: how it will be carried out, and what it rules out.
  - **Depends on / Unblocks**: decision IDs.
  - **Evidence**: evidence IDs only.
- **Part 2, Sources and evidence.** Every fact and every source, grouped by topic, such as market, studies, regulation, or platform. Each item has its ID, its source, and exactly one status tag. Studies that compare results go in a table: study, setting, result, status.
- **Part 3, Round log, at the bottom.** A table per round mapping each question to its decision ID and the user's answer. Round history stays here, not in the status summary.

Rules for keeping the map:

- **Sources and decisions stay apart.** Part 1 never holds a source, URL, author, or citation, only evidence IDs. Part 2 never states a choice.
- **Stable IDs.** Give each decision and evidence item an ID, such as A1, B0, or E3. Add new IDs. Retire an old one by marking it, never by renumbering, because other documents cite these IDs.
- **Status tags.** Tag every evidence item with one of: `[confirmed]`, `[corrected]`, `[secondary]`, `[unverified]`, `[contested]`, `[do not cite]`. When a check corrects a fact, fold the correction into that item and update its tag. Do not keep a separate corrections list.
- **Flag a changed fact.** If a new fact changes a decision, set it back to `OPEN`, add it to the Open list, and say why. Do not edit the decision silently.
- **Our reading.** Label your own synthesis across sources as "Our reading". It is an inference, not a source claim.
- **Update at once.** Write each decision as `DECIDED` the moment the user answers, with every field filled.

## Existing map

Before anything else, check for `./docs/decision-map.md`. When it exists, it is the reference for the new exploration. Read it in full before Round 1.

- **Its decisions stand.** A `DECIDED` entry is already answered. Use it as a dependency the way you would use an answer from this session, and never ask it again.
- **Skip what the map already settles.** Before asking a question, compare your lean or recommendation with what the map decides. When the map's decision matches your lean or recommendation exactly, drop the question and record it in the round log with the answer "carried from the map, <decision ID>". Ask only what the map leaves open or never covers.
- **Raise a conflict, don't re-ask.** When your recommendation differs from a decided entry, or a new fact weakens it, don't ask the question afresh. Flag the decision, say what differs and why, and offer to reopen it. It stays decided until the user reopens it.
- **Extend the file, never replace it.** Continue its round numbers and IDs, keep its evidence, and add new decisions, evidence, and round-log rows beside the old ones. Its `OPEN` entries and coverage gaps join the frontier.
- **Check that it fits.** If the new request explores a different idea from the map's origin, say so and ask whether to extend this map before writing to it.

## Coverage

A missed decision is the costliest failure, because the plan is then built without it. Before Round 1, build a **coverage list** of every layer and topic the idea needs decided. Start from the checklist for the idea's type in [references/coverage.md](references/coverage.md), then add what is specific to this idea. Keep the list in the status part of the map.

- **Name every layer.** Break the request into its layers and sides before asking anything. For software, that means at least the frontend, the backend, the infrastructure, the data, and how they connect, plus security, quality, operations, and cost. A plan that decides only the layer the user talked about is incomplete.
- **Explore each layer as its own branch.** Apply every Socratic lens to it. One choice can span several layers, such as a hosted backend platform, but each layer still needs its own decisions on how it is built, run, secured, and paid for.
- Give every dimension at least one decision, even one the user never mentioned or that seems obvious. A dimension the existing map already decides is covered.
- **Complete each pair.** When a decision covers one side of a system, add its counterpart: client and server, frontend and backend, app and infrastructure, write and read, build and run, launch and operations, success and failure. Deciding the client stack without the server stack is a gap.
- **Show the list.** Show the coverage list in Round 1 and ask the user, as one of the round's questions, whether a layer or topic is missing.
- After each round, check the coverage list against the map. A dimension with no decision is a gap. Add it to the next frontier.
- Before the recap, check the list one last time. The exploration cannot end while any dimension lacks a `DECIDED` decision.

Every decision needs an answer from the user. "Not needed" or "defer" counts only when the user chooses it explicitly. Record the reason and, for a deferral, the condition that reopens it. Never mark a decision decided on your own assumption.

## Rounds

1. List the frontier. Remove any question the existing map already settles, as the Existing map section describes.
2. Ask the rest in one round, in the format below.
3. Wait for the user. Only their explicit answer decides. Accepting a recommendation counts, as in "1 yes" or "2b".
4. Read each answer in full, not only its letter.
   - If the letter and the explanation disagree, or the answer's scope is unclear, quote both back and ask again. Never pick for the user.
   - A changed choice, such as "a, but…", is a new choice. Write it out and confirm it, or open a follow-up.
5. Keep the round open until every question in it is decided. Re-ask the open ones under the same round number, each written out in full again, and guide the user through any they cannot decide, as the Guiding section describes.
6. Check what each answer implies. Ask:
   - What does it newly require?
   - What does it rule out?
   - Does it conflict with an earlier decision?
   - What is its counterpart, and is that decided too?

   Each gap becomes a new question.
7. Merge the answers into the map: each decision as a full `DECIDED` entry in Part 1, its evidence links, the round-log row in Part 3, the Open list, and the coverage list. Each `DECIDED` decision puts the decisions that depend on it on the frontier. An answer can also add, remove, or reorganize branches.
8. Start the next round with the DECIDED block from the Format section, then ask the new frontier.

In the round log, record the answer as the user gave it. If the option wording is no longer available, write "option wording not in this file" instead of reconstructing it.

The exploration ends when no open decision remains and every dimension on the coverage list has a `DECIDED` decision. Every branch has been questioned through every Socratic lens, and no assumption is left unchecked. Then write the recap.

## Format

```
DECIDED IN ROUND <previous-round-number>
- <ID> <title>: DECIDED <the choice, in words>. <what it means, in one line>

ROUND <round-number>
Frontier: <decision IDs asked this round>

1. <ID> <question-title>
<Context: what is being decided, the decided choices it rests on, in words, and why it matters now.>
<The question, as one full sentence that makes sense on its own.>
a. <choice, as how you would carry it out> (<confidence>)
b. <choice, as how you would carry it out> (<confidence>)
Recommendation: <recommended decision with a factual explanation>

<example answer line> · ./docs/decision-map.md
```

- **Standalone questions.** Write every question so it makes sense read alone, as if the user had never seen the earlier rounds. Name the thing being decided, the layer it belongs to, the earlier decisions it rests on, and why it matters now. State each choice in full.
- This holds for every question: first asks, re-asks, follow-ups, reopened decisions, questions added from research, and later passes over the Open list. Never point to a question by its number, ID, or title alone, as in "Q3 again", "same as B1", or "the hosting one". An ID goes beside the sentence, never in place of it.
- Write decided choices in words too. A reader can't tell what "B1: DECIDED b" chose without the original question. "B1 Server stack: DECIDED Node.js with Fastify on Fly.io" says it.
- In the first round of a session, replace the DECIDED block with a `CARRIED FROM THE MAP` block. It lists the existing map's decisions this exploration relies on, and any flagged conflicts. Skip the block when there is no existing map.
- Number questions from 1 each round. Letter the choices (a, b, c) and follow each with its confidence, from 0 to 100, that it is the right decision given what is decided and known.
- Ask one decision per question. Split a question that needs a choice and a value, or two choices, into separate questions.
- Offer concrete choices even for open questions. The user may answer outside them.
- Recommend only a choice scoring above 90. When no choice clears 90, the question is missing something: a fact to research, a dependency to ask first, or the goal or constraint behind it to ask instead.
- When the decision rests on the user's taste, budget, or curiosity, give no recommendation. Give the facts that decide it, and your lean, labeled as a lean.
- Base every recommendation on facts from research, as the Research section describes. Name a fact's source briefly in the question. Its full citation goes in Part 2 of the map.
- Explain each choice as how you would carry it out, as if the user had asked "how would you do it?". State the steps and their consequences.
- Use a table to compare numbers across choices, such as costs or limits.
- End each round with an example answer line and the decision map's path.
- Write idiomatically. Prefer plain, short phrasing to correct grammar when they conflict.

## Socratic lenses

Question each branch through these lenses, and tie every question to the original request:

- **Clarification**: what exactly does it mean, for whom, at what scope?
- **Assumptions**: what is taken for granted, and what happens if it is false?
- **Evidence**: what facts support or refute it?
- **Viewpoints**: how do users, builders, competitors, and critics see it? What alternatives exist?
- **Implications**: what follows from it, what does it cost, what does it break or rule out?
- **The question itself**: is this the right problem? Why does it matter?

A branch is explored when every lens has been applied and no new question arises.

## Research

You look up facts, never the user. Ask the user only for the decisions, goals, and constraints they alone hold. When a question needs a fact from files, docs, the web, or data, delegate it to a sub-agent that researches in depth and reports sourced findings. Research it yourself when no sub-agent is available.

- **Start early.** Before the first round, name the areas the idea needs facts on, such as the market, the evidence, regulation, or the platform. Send a researcher on each, in parallel.
- **Cite precisely.** Cite each fact as author, year and outlet, or as a URL with its date. Mark what you could not confirm as `[unverified]`.
- **Prefer primary sources.** Use papers, official docs, and statutes. Say when evidence is thin, mixed, or vendor-reported, and tag it `[secondary]` or `[contested]`.
- **Check your own claims.** Have a separate researcher check the claims your recommendations rely on. When one proves wrong, tag the evidence item `[corrected]`, tell the user what changed, and flag the decisions it touches.
- **Keep private details out.** Search with generic terms. Never put the user's name, project, or people in a search or fetch.

Don't pause the session to wait for research. Questions that depend on pending findings wait, and you ask every other frontier question now. When findings arrive:

- A finding can put a question on the frontier. Add it to the open round as "ROUND <n> (added)", continuing its numbering.
- A finding can revise a recommendation that is still open. Flag the revision before the user decides.
- A finding can weaken a decided decision. Flag it and offer to reopen that decision. Never reopen it silently, and never keep the finding to yourself.

## Guiding

When the user cannot decide, for whatever reason, stay on that decision until they can:

- Name what blocks them: a missing fact, unclear consequences, or a question with too many parts.
- Narrow it. Split it into smaller decisions, or drop choices that clash with decided ones.
- Make each choice concrete: what would happen if chosen, a real example, the trade-offs side by side.
- Bring researched, sourced facts and resources.
- Recommend again, saying what changed.

## Recap

End the exploration with the recap at the top of the decision map file. Refresh it whenever the status changes:

```
REFINED IDEA
<the idea as it now stands, in a few sentences>

DECISIONS
<branch>
1. <ID> <problem>: <decision>, because <one-line reason>

OPEN CHECKS
<items that need an expert or a later check, such as legal, security, or data>
```

If the user disputes a line, set that decision back to `OPEN`, add it to the Open list, and resume the rounds.

## Next step

Once the user accepts the recap, offer the next steps. Start none without their go-ahead.

1. **Optional research.** Offer to research the whole decision map in depth with a research skill, if one is available, and to write the findings into Part 2 of the map. The plan can then use those sourced facts.
2. **Planning.** Offer to turn the recap into epics and issues, using the user's own planning skill or an existing one they choose. If the exploration was used on its own, `./docs/decision-map.md` is the document they can plan from.
