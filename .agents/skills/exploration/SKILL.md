---
name: exploration
description: Explore an idea, design, or plan by interviewing the user in numbered question rounds until every decision is resolved. Use when the user wants to think an idea through before planning it, or asks to explore one.
---

Explore the user's idea until it is mature enough to plan. Question the user with the Socratic method until nothing is left to ask and you and the user agree on every aspect of the idea.

## The decision map

Chart the idea as a **decision map**. The user's original request is the origin. Each node is a decision, linked to the decisions that depend on it.

A decision is **resolved** once the user explicitly chooses. The **ready set** is every open decision whose dependencies are all resolved. You can ask these now without guessing at answers you haven't heard. A decision that depends on another open one belongs to a later round.

Keep the map in a Markdown file in a `docs` folder at the repository root, so it outlasts the session. If you're not in the repository the idea belongs to, say so before creating the file. Keep it current:

- Start the file with a status header: the current round, its open questions, and what waits on what. A session that loses its context must be able to resume from the file alone.
- Update each node the moment it is resolved, with the choice and any detail the user added.
- Keep an evidence log of findings with their sources, and a do-not-cite list of retracted or unreplicated sources.

## Rounds

1. List the ready set.
2. Ask all of it in one round, in the format below.
3. Wait for the user. Only their explicit answer resolves a decision. Accepting a recommendation counts ("1 yes", "2b").
4. Read each answer in full, not only its letter.
   - If the letter and the explanation disagree, or the answer's scope is unclear, quote both back and ask again. Never pick for the user.
   - A changed choice ("a, but…") is a new choice. Write it out and confirm it, or open a follow-up.
5. Keep the round open until every question in it is resolved. Re-ask the unresolved ones under the same round number, and guide the user through any they cannot decide (see Guiding).
6. Check what each answer implies. Ask:
   - What does it newly require?
   - What does it rule out?
   - Does it conflict with an earlier decision?

   Each gap becomes a new question.
7. Merge the answers into the map. Resolved decisions make the ones that depend on them ready, and an answer can add, remove, or reorganize branches. Question each branch further, list the new ready set, and start the next round.

The exploration ends when no open decision remains. Every branch has been questioned through every Socratic lens, every decision is resolved, and no assumption is left unchecked. Then write the recap.

## Format

```
ROUND <round-number>

1. <question-title>: <body with multiple decision choices> (<confidence score next to each suggestion>)
Recommendation: <recommended decision with a factual explanation>

<example answer line> · <decision map path>
```

- Number questions from 1 each round. Letter the choices (a, b, c) and follow each with its confidence, from 0 to 100, that it is the right decision given what is resolved and known.
- Ask one decision per question. Split a question that needs a choice and a value, or two choices, into separate questions.
- Offer concrete choices even for open questions. The user may answer outside them.
- Recommend only a choice scoring above 90. When no choice clears 90, the question is missing something: a fact to research, a dependency to ask first, or the goal or constraint behind it to ask instead.
- When the decision rests on the user's taste, budget, or curiosity, give no recommendation. Give the facts that decide it, and your lean, labeled as a lean.
- Base every recommendation on facts, and cite each fact from research (see Research).
- Explain each choice as how you would carry it out, as if the user had asked "how would you do it?". State the steps and their consequences.
- Use a table to compare numbers across choices, such as costs or limits.
- End each round with an example answer line and the decision map's path.
- Write idiomatically. Plain, short phrasing beats correct grammar when they conflict.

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

Looking up facts falls to you, never to the user. Ask the user only for the decisions, goals, and constraints they alone hold. When a question needs a fact from files, docs, the web, or data, delegate it to a sub-agent that researches in depth and reports sourced findings. Research it yourself when no sub-agent is available.

- **Start early.** Before the first round, name the areas the idea needs facts on, such as the market, the evidence, regulation, or the platform. Send a researcher on each, in parallel.
- **Cite precisely.** Cite each fact as author, year and outlet, or as a URL with its date. Mark what you could not confirm as unverified.
- **Prefer primary sources:** papers, official docs, statutes. Say when evidence is thin, mixed, or vendor-reported.
- **Check your own claims.** Have a separate researcher check the claims your recommendations rely on. When one proves wrong, tell the user what changed.
- **Keep private details out.** Search with generic terms. Never put the user's name, project, or people in a search or fetch.

Never stall the session on research. Questions that depend on pending findings wait, and you ask every other ready question now. Integrate findings as they arrive:

- A finding can make a question ready. Add it to the open round as "ROUND <n> (added)", continuing its numbering.
- A finding can revise a recommendation that is still open. Flag the revision before the user resolves the question.
- A finding can weaken a resolved decision. Flag it and offer to reopen that decision. Never reopen it silently, and never keep the finding to yourself.

## Guiding

When the user cannot decide, for whatever reason, stay on that decision until they can:

- Name what blocks them: a missing fact, unclear consequences, or a question with too many parts.
- Narrow it: split it into smaller decisions, or drop choices that clash with resolved ones.
- Make each choice concrete: what would happen if chosen, a real example, the trade-offs side by side.
- Bring researched, sourced facts and resources.
- Recommend again, saying what changed.

## Recap

End the exploration with:

```
REFINED IDEA
<the idea as it now stands, in a few sentences>

DECISIONS
<branch>
1. <problem>: <decision>, because <one-line reason>

OPEN CHECKS
<items that need an expert or a later check, such as legal, security, or data>
```

Write the recap at the top of the decision map file too. If the user disputes a line, reopen that branch and resume the rounds.

## Next step

Once the user accepts the recap, offer the next steps. Start none without their go-ahead.

1. **Research (optional).** Offer to research the whole decision map in depth, using a research skill if one is available, and to document the findings in the `docs` folder. A researched map gives the plan richer context and makes it better.
2. **Planning.** Offer to turn the recap into epics and issues, using the user's own planning skill or an existing one they choose. If the exploration was used on its own, the decision map in `docs` is the document they can plan from.
