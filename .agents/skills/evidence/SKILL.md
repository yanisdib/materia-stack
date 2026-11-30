---
name: evidence
description: Research a topic across the web and write docs/research.md, a fact-checked source of truth in which every claim cites graded sources and carries a verdict, with studies and scholarly work kept apart from vetted practitioners' experience. Use when the user asks to research a topic, establish or fact-check what is known about it, gather the best evidence or sources, or write a research document.
---

Find what is known about a topic from the best evidence on the web, check every fact, and record the result in `docs/research.md`. Every statement in the document cites a source, and every claim carries a verdict. Research evidence and practitioner experience sit in separate sections. A practitioner's report never carries the weight of a study.

This skill needs a web search tool and a page-fetch tool. If you have neither, tell the user and stop. Never write the document from memory.

## Workflow

Copy this checklist and tick it off:

```
- [ ] 1. Scope the question
- [ ] 2. Search
- [ ] 3. Grade the sources
- [ ] 4. Fact-check each claim
- [ ] 5. Close the gaps
- [ ] 6. Write docs/research.md
- [ ] 7. Check the document
- [ ] 8. Report
```

Read [references/evidence-grading.md](references/evidence-grading.md) before step 2. It holds the source tiers, how to vet a practitioner, the fact-check steps, the verdicts and where to search. Read [references/document-template.md](references/document-template.md) before step 6. It holds the document's exact structure and a filled example.

### 1. Scope the question

Restate the topic as one question. Split it into sub-questions that together answer it, covering what the user needs to act on the answer: definitions, the size of an effect, the conditions where it holds, its risks and what the field disagrees on.

Ask the user only when the topic has two readings that need different research, or is too broad to cover in one document. Otherwise take the reading the request supports and state it in the Scope section.

Note today's date. It is the accessed date of every source and the reference point for "latest".

### 2. Search

For each sub-question, search wide first, then deep:

1. Find the syntheses: systematic reviews, meta-analyses, guidelines, standards and official statistics.
2. Find the primary studies they rest on, and the ones published since.
3. Follow each claim's citations back to its origin, and forward to the work that cites it.
4. Search for the opposite claim, failed replications and critiques.
5. Find named practitioners at the top of the field who report direct experience, in talks, books, interviews and postmortems.

If you can start sub-agents, give each sub-question to its own sub-agent and run them in parallel. Ask each one for sources with URL, date and type, and the exact passage behind each fact. Check each reported fact against its passage before you use it. Without sub-agents, research the sub-questions one at a time.

Keep the user's private details out of every query. Search with the topic's generic terms.

### 3. Grade the sources

Give each source a tier from 1 to 4 and apply the downgrades and exclusions in `references/evidence-grading.md`. Vet every practitioner before you keep their source.

### 4. Fact-check each claim

Write each fact you plan to use as one claim. Run the fact-check steps in `references/evidence-grading.md` on it, then give it a verdict. The verdict decides where the claim goes:

- A research claim enters Findings only as confirmed or supported.
- A practitioner claim enters Practitioner experience only as backed or consistent.
- Contested, refuted and contradicted claims go to Contested and refuted claims, with both sides cited.
- An unverified claim goes to Limits of the evidence when it bears on a sub-question. Leave it out otherwise.

### 5. Close the gaps

Review each sub-question against the claims you hold. A gap is a sub-question without a confirmed or supported answer. An ambiguity is a claim a reader could take two ways: an undefined term, a number without its unit, baseline or population, or an effect without its conditions.

For each gap or ambiguity, search again with new terms, other databases and the citation chains of your best sources, then repeat steps 3 and 4. Stop when every sub-question has an answer, or when two more search rounds on it find nothing new. Record what remains in Limits of the evidence, with what you searched. Never fill a gap with a source below the tier its verdict needs.

### 6. Write docs/research.md

Choose the case that applies:

- **No `docs` folder.** Create it at the project root, then write the file.
- **No `docs/research.md`.** Write it.
- **`docs/research.md` covers the same topic.** Update it. Fact-check its existing claims again, keep those that still hold, revise or move the rest, and set the new Researched date.
- **`docs/research.md` covers another topic.** Ask the user before you replace it, and offer to write `docs/research-<topic>.md` instead.

Follow the template in `references/document-template.md` exactly, since the check parses it.

Keep everything that answers a sub-question: each key number with its conditions, each definitive source, each disagreement that changes what a reader would do. Add a short explainer under a finding when a mechanism, a term or a statistic needs one to be read correctly. Leave out background the question does not need.

State each claim in one sentence with its numbers, population and conditions. Give the absolute change next to a relative one. Define each technical term where it first appears.

### 7. Check the document

Run the bundled check from this skill's directory. It needs Node 18 or later and no packages:

```sh
node <this-skill-dir>/scripts/check-research.mjs docs/research.md
```

It prints one line per finding, `LEVEL ID file:line message`, and exits 1 when any `ERROR` remains. Fix each finding and run it again until it passes. Fix each `WARN` too, or tell the user why it stays. When Node is not available, apply the rules in the "What the check enforces" table of `references/document-template.md` by hand.

The check counts citations. It cannot tell whether a source says what the document claims. Once it passes, reread each Summary bullet against the claim it restates, and each claim against the passage it cites.

### 8. Report

Tell the user, in a few lines:

- The path of the document.
- The answer to the question in two or three sentences.
- The number of claims per verdict and of sources per tier.
- What Limits of the evidence still holds.

Do not paste the document into the reply.
