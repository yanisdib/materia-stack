# Research document template

## Contents

- [Template](#template)
- [Filled example](#filled-example)
- [What the check enforces](#what-the-check-enforces)

## Template

Use this exact structure: the same headings in the same order, and the same claim and source formats. `scripts/check-research.mjs` parses it. Replace every `<...>` placeholder. When a section has nothing to report, write one line starting with "None", such as "None found after the searches listed in Scope.", except in Summary, Findings and Sources, which are never empty.

```markdown
# <Topic>: research

Researched: <YYYY-MM-DD>. Question: <the question the document answers, in one sentence>.

## Summary

- <One finding per bullet, three to seven bullets, that answer the question. Each restates a claim from the sections below with its citations.> [S1][S2]

## Scope

<What the document covers and leaves out, the sub-questions in the order of the Findings subsections, and the years the evidence spans.>

## Findings

### <Sub-question>

- **C1. <The claim in one sentence, with its numbers, population and conditions.>** Verdict: confirmed. <The evidence: study types, sizes, effect and its limits.> [S1][S3]

<Optional explainer: a short paragraph on a mechanism, a term or how to read a number, when the claim needs it to be read correctly.> [S2]

## Practitioner experience

- **P1. <What the practitioner did or saw, in one sentence.>** Verdict: consistent. <Who they are, their organization, the scale and the year, and how many vetted practitioners report the same.> [S7]

## Contested and refuted claims

- **X1. <The claim.>** Verdict: contested. <What each side found, with sources, and what evidence would settle it.> [S4][S5]

## Limits of the evidence

- <A question the evidence cannot answer yet, and why.> Searched: <databases, query terms and dates>.

## Sources

- **[S1]** <Authors>, *<Title>*, <Outlet>, <Year>. Type: <meta-analysis>. Tier: <1>. URL: <DOI link or URL> Accessed: <YYYY-MM-DD>. Note: <what it adds, any downgrade and why, "abstract only" when it applies>.
```

Rules for the content:

- Number claims across the whole document: C for findings, P for practitioner claims, X for contested and refuted ones. Never reuse a number.
- Number sources in order of first citation. Cite with `[S<n>]` right after the statement, one bracket per source: `[S1][S3]`.
- Every paragraph, bullet and table row in Summary, Findings, Practitioner experience and Contested and refuted claims cites at least one source.
- For a practitioner source, the note says who the person is, their role and why they qualify.

## Filled example

A finding, the practitioner claim that it backs, and their sources:

```markdown
- **C4. Middle-aged adults who walked at least 7,000 steps a day had a 50 to 70 percent lower risk of death over a mean 10.8 years than those who walked fewer.** Verdict: supported. One prospective cohort of 2,110 adults with a mean age of 45. It is observational, so it shows an association, not a cause. [S6]

- **P2. A sports physician who coached 300 patients reports that step targets near 7,000 a day were the ones patients kept after a year.** Verdict: backed. Report from one vetted practitioner; adherence agrees with the step range in C4. [S9][S6]

- **[S6]** Paluch AE, Gabriel KP, Fulton JE, et al., *Steps per Day and All-Cause Mortality in Middle-aged Adults in the Coronary Artery Risk Development in Young Adults Study*, JAMA Network Open, 2021. Type: prospective cohort study. Tier: 2. URL: https://doi.org/10.1001/jamanetworkopen.2021.24516 Accessed: 2026-11-30. Note: the cohort behind the 7,000-step range.
```

The practitioner in P2 is illustrative. Every practitioner you cite must be real and vetted.

## What the check enforces

`scripts/check-research.mjs` reports these rules. When Node is not available, check them by hand.

| ID | Level | Rule |
|---|---|---|
| D01 | ERROR | A `#` title, a `Researched: YYYY-MM-DD` line, and the seven sections in the template's order. Summary and Findings are not empty. |
| D02 | ERROR | Every paragraph, bullet and table row in Summary, Findings, Practitioner experience and Contested and refuted claims cites a source, and every cited source exists in Sources. |
| D03 | ERROR | Claim IDs are unique. C claims sit in Findings with verdict confirmed or supported. P claims sit in Practitioner experience with verdict backed or consistent. X claims sit in Contested and refuted claims with verdict contested, refuted or contradicted. |
| D04 | ERROR | Citations meet the verdict: confirmed cites two tier 1 or 2 sources. Supported cites one tier 1 or 2 source, or two tier 3 sources. Backed cites a tier 4 and a tier 1 to 3 source. Consistent and contradicted cite a tier 4 source. Contested cites two sources. Refuted cites a tier 1 or 2 source. |
| D05 | ERROR | Each source line has a unique `[S<n>]`, a Type, a Tier from 1 to 4, a URL starting with `http`, an Accessed date and a Note. |
| D06 | WARN | Each source is cited at least once, and no two sources share a URL. |
| D07 | ERROR | Each bullet in Limits of the evidence states what was searched, after `Searched:`. |
| D08 | ERROR | No `<...>` placeholder remains. |

The check counts citations, not truth. A document that passes still needs every claim checked against its sources.
