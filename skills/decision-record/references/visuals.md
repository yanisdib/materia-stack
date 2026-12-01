# Visuals in a spec

Which diagram to draw, how to draw it so it renders on both trackers, and how to keep it worth its space. Read this before you write the `## Feature map` and `## Behavior` sections.

## Contents

- [Pick by the question](#pick-by-the-question)
- [The two required diagrams](#the-two-required-diagrams)
- [Skeletons](#skeletons)
- [Legibility rules](#legibility-rules)
- [Rendering limits](#rendering-limits)
- [When a diagram is the wrong tool](#when-a-diagram-is-the-wrong-tool)

## Pick by the question

One diagram answers one question. Draw the diagram whose question the reader will actually ask.

| The reader asks | Diagram | Mermaid keyword |
|---|---|---|
| Where does this sit, and what does it touch? | Feature map | `flowchart LR` |
| Who calls whom, in what order, with what reply? | Sequence | `sequenceDiagram` |
| What states can this thing be in, and which transitions are legal? | State | `stateDiagram-v2` |
| What are the entities and how do they relate? | Entity relationship | `erDiagram` |
| What runs when, over time, across steps? | Gantt or a numbered list | `gantt` |
| Which branch is taken on which condition? | Flowchart with decisions | `flowchart TD` |

Add a third diagram only when it answers a question the first two leave open: a state diagram for anything with a lifecycle (an order, a job, a subscription, a session), an entity relationship diagram for a schema change of three tables or more.

## The two required diagrams

Every spec carries both, because they answer the two questions a fresh implementer always has.

1. **Feature map**, under `## Feature map`: a `flowchart LR` placing the unit in the system. Every node is a real module, service, store or external system, named as it is in the repository. Mark each node `(new)`, `(changed)` or leave it plain for untouched. This is the diagram a person reads first, and the one that shows where to split a spec that grew too large.

2. **Behavior**, under `## Behavior`: a `sequenceDiagram` of the main path, with the actual call names and the actual return values. It is followed by the numbered walkthrough that carries the error and edge cases, which a sequence diagram shows badly.

## Skeletons

Feature map:

```mermaid
flowchart LR
  CALLER["http handler<br/>(unchanged)"] --> UNIT["thing being built<br/>(new)"]
  UNIT --> DEP["existing module<br/>(changed)"]
  UNIT --> STORE[("postgres<br/>table_name")]
  UNIT -.-> EXT["third-party API"]
```

Behavior:

```mermaid
sequenceDiagram
  participant C as Caller
  participant U as Unit
  participant D as Dependency
  C->>U: method(arg)
  U->>D: query(key)
  D-->>U: row or nil
  U-->>C: value or null
  Note over U: error case: throws TypedError
```

Lifecycle, when one exists:

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> active: payment captured
  pending --> failed: capture declined
  active --> cancelled: user cancels
  failed --> [*]
```

Schema, for a change of three tables or more:

```mermaid
erDiagram
  USER ||--o{ SESSION : has
  SESSION }o--|| DEVICE : "created on"
```

## Legibility rules

- Keep a diagram to twelve nodes or fewer. Past that it reads as a wall; split the spec or the diagram.
- Label edges with what moves, not with "calls": `SET sess:<token>`, `row or nil`, `401`.
- Use the repository's own names. A box called "Service Layer" tells an implementer nothing; `src/auth/session-store.ts` tells them where to type.
- Mark new and changed nodes. The diagram's job is to show the blast radius at a glance.
- Quote any label holding a space, a slash, a parenthesis or punctuation: `A["auth middleware (v2)"]`. Unquoted punctuation is the usual cause of a diagram that fails to render.
- Use `<br/>` for a line break inside a label. Keep labels to two lines.
- Store nodes read best as cylinders, `[("name")]`, and external systems as dashed edges.
- A component the sources have not chosen yet is drawn once, named for the question rather than a guess: `E["search engine<br/>(open question 1)"]`. A diagram that needs more than one such node is a sign the work is a spike, not a feature.

## Rendering limits

Both trackers render Mermaid in issue and work item descriptions from a fenced ` ```mermaid ` block, so the spec file and the filed issue show the same diagram with no extra step.

- Stay on the common core: `flowchart`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`, `gantt`, `classDiagram`, `pie`. These render on both.
- Avoid the experimental and host-specific kinds, C4 diagrams among them, and avoid features added in a recent Mermaid release. One tracker's renderer lags the other, and a block that fails renders as raw text in the place a reader looks first.
- On a self-managed GitLab instance, a restrictive `Cross-Origin-Resource-Policy` header makes diagrams fail silently. When a filed description shows no diagram, that is the first thing to check; the spec file is still correct.
- Check each block before filing: no unbalanced brackets, every `participant` declared before use, every quoted label closed. A broken block is worse than no diagram.

## When a diagram is the wrong tool

Reach for one of these instead when it carries the information better:

- **A table**, for anything with the same fields repeated: error codes, flags, states with their TTLs, field types. Most "architecture diagrams" are a table pretending.
- **A fenced block of exact shapes**, for keys, payloads and signatures. `## Interfaces` is where an implementer copies from; a diagram cannot be copied.
- **A numbered walkthrough**, for ordering with conditions and failures. A sequence diagram that needs five `alt` blocks has become a worse version of a list.

Never draw a diagram that only restates the title. Two good diagrams and a table beat five boxes of narration.
