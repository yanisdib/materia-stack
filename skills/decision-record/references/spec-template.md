# The spec file

The exact structure of a spec, section by section, then a filled example. Read this before you write the first spec. The structure is strict: the bundled check parses it, and the headings must appear once each, spelled as below, in this order.

## Contents

- [Why this structure](#why-this-structure)
- [Frontmatter](#frontmatter)
- [Sections](#sections)
- [Conditional sections](#conditional-sections)
- [The spike form](#the-spike-form)
- [Acceptance criteria](#acceptance-criteria)
- [Density rules](#density-rules)
- [Filled example](#filled-example)
- [What the check enforces](#what-the-check-enforces)

## Why this structure

A spec exists so an agent that has never seen the conversation can implement the feature correctly on the first attempt, and so a person can grasp the change in under a minute. Each section answers a question the implementer would otherwise guess at, in the order it gets asked: why, what was already decided, what is in and out, where it sits, how it behaves, what the exact shapes are, where it runs, what must stay true, how it is judged, what to do, how to prove it, what not to touch, what is still unknown.

A spec records decisions; it makes none. Every decision in it traces to a source. An unresolved choice is an open question, never a quiet pick.

## Frontmatter

```yaml
---
spec: 014                 # three digits, unique, the file name's prefix
title: Session store over Redis
status: draft             # draft until filed, then filed
type: feature             # feature | fix | chore | spike
tracker:                  # the issue or work item URL, set when filed
depends_on: [013]         # spec numbers that must land first; [] when none
labels: [feature, auth]   # tracker labels; add agent-ready only when the check passes clean
sources:                  # the decisions' origin: ADRs, plans, threads
  - docs/adr/0007-session-tokens.md
  - docs/plans/auth-rewrite.md
---
```

`status: filed` requires a `tracker` URL, and `tracker` requires `status: filed`. Before filing, either leave `tracker` empty or leave the key out; both pass, and the filing script adds it. An empty key reads as null in some parsers, so omitting it is the safer of the two.

## Sections

| Section | Holds | Keep out |
|---|---|---|
| `## Context` | Why this work exists now, in three sentences or fewer, and the state of the system before it. | Background a reader can get from the sources. |
| `## Decisions carried` | A table of decision, source, and the alternative rejected with its reason. One row per decision the implementer must not revisit. Write `none recorded` in the third cell when the source names no alternative, and `reason not recorded` when it gives no reason. Never invent either. | Any decision that no source made. That is an open question. |
| `## Scope` | `In scope` and `Out of scope` lists. Out of scope names the plausible adjacent work this spec does not do. | Vague breadth such as "related cleanup". |
| `## Feature map` | A Mermaid flowchart placing the change in the system: what calls it, what it calls, which boxes are new or changed. | Decoration. Every node is a real module, service or store. |
| `## Behavior` | A Mermaid sequence diagram of the main path, then a numbered walkthrough naming the error and edge cases with the expected response to each. | Prose that repeats the diagram instead of adding the cases. |
| `## Interfaces` | The exact shapes, in fenced code: signatures, types, schemas, endpoints, events, error values. Mark each as existing or new. | Approximate shapes. An implementer will copy these verbatim. |
| `## Environment` | Language and runtime versions, the services and their local substitutes, env vars with example values, the commands to install, run and test. | Anything the repository's own setup docs already state correctly; link those instead. |
| `## Invariants and constraints` | What must stay true after the change, including behavior that must not change, and the budgets: latency, memory, cost, compatibility, security rules. | Aspirations without a number or a check. |
| `## Acceptance criteria` | Numbered `AC1`, `AC2`, … criteria, each one verifiable. See below. | Criteria no test or command could settle. |
| `## Implementation steps` | Ordered steps, each naming the exact file paths it touches and marking new files `(new)`. Mark steps safe to run in parallel with `[P]`. | A plan so detailed it re-codes the feature, or so thin it restates the title. |
| `## Verification` | The exact commands that prove the work, in a fenced block, and the definition of done as a short list. | "Run the tests" with no command. |
| `## Boundaries` | `Always`, `Ask first`, `Never`: the files, patterns and actions the implementer must respect. | Repository-wide rules that belong in the agent instructions file. |
| `## Open questions` | Each unresolved choice, who or what must answer it, and what it blocks. `None.` when there are none. | A choice you made yourself to empty this section. |
| `## Sources` | Every input, as a repository path or URL, with one line on what it settled. | Links no part of the spec rests on. |

## Conditional sections

Add these after `## Boundaries` only when the change calls for them, as their own `###` subsections under `## Invariants and constraints`, or omit them. A section with nothing to say costs the reader attention:

- **Data migration**: the backfill, its order, and whether the old and new shapes coexist.
- **Rollback**: how to undo the change in production, and what becomes unrecoverable once it ships.
- **Observability**: the log lines, metrics or traces to add, with their names.
- **Feature flag**: the flag name, its default and who flips it.
- **Security notes**: the trust boundary this change touches, the untrusted input and the check applied.

## The spike form

A unit whose interfaces or carving an open question blocks cannot be specified. It becomes a spike: `type: spike`, nine sections, no feature map, no interfaces, no acceptance criteria. A spike's deliverable is the answer, recorded where the next spec can carry it, and it is filed and implemented like any other spec. The feature spec follows once the answer lands.

| Section | Holds |
|---|---|
| `## Context` | Why the question is blocking, and what cannot be specified until it is answered. |
| `## Decisions carried` | What the sources did settle, with each row's source. A spike often has few rows; it must not invent any. |
| `## Scope` | `In scope`: what will be measured, built to be thrown away, or read. `Out of scope`: shipping anything, and the adjacent questions this spike does not answer. |
| `## Question` | The question, in one paragraph, precise enough that two people would agree on whether an answer settles it. |
| `## How to answer it` | Numbered steps: what to measure or prototype, against what data, and what to record. |
| `## Done when` | The answer recorded where the next spec can cite it, with the numbers or findings behind it, and the rejected alternative with its reason. |
| `## Boundaries` | `Always`, `Ask first`, `Never`. A spike's `Never` is what stops throwaway work from shipping. |
| `## Open questions` | `None.` in a well-formed spike: the question belongs in `## Question`, which is what makes a spike fileable while the feature spec is not. Anything here blocks filing as usual. |
| `## Sources` | The inputs, as for any spec. |

A spike never carries acceptance criteria. Criteria describe settled behavior, and a spike exists because the behavior is not settled; `## Done when` carries the exit condition instead.

### A filled spike

````markdown
---
spec: 001
title: Choose the full-text search engine
status: draft
type: spike
depends_on: []
labels: [spike, search]
sources:
  - docs/plans/search.md
---

# 001 — Choose the full-text search engine

**One-liner.** Measure whether Postgres full-text search holds the 200ms p95 budget at our corpus size, or whether an external engine is needed, and record the answer as an ADR.

## Context

The search plan commits to full-text search over documents and to a 200ms p95 budget, and leaves the engine open. Nothing downstream can be specified until that is settled: the interfaces, the deployment, the indexing work and the operational cost all differ by engine.

## Decisions carried

| Decision | Source | Rejected, and why |
|---|---|---|
| Search stays under 200ms p95 | docs/plans/search.md | none recorded |
| Search covers documents, not comments or users | docs/plans/search.md | none recorded |

## Scope

In scope:

- Measuring Postgres `tsvector` against a copy of the current corpus and a tenfold copy of it.
- A written recommendation with the measurements behind it.

Out of scope:

- Shipping search to users, and any migration on a live database.
- The ranking formula, which the plan also leaves open and which is its own question.
- Comparing external engines against each other, unless Postgres misses the budget.

## Question

Does Postgres full-text search hold p95 under 200ms over the document corpus, at today's size and at ten times it, with a ranking function that combines recency and relevance? If it does not, which engine is the cheapest one that does?

## How to answer it

1. Measure the corpus: how many documents, and how large. `src/documents/repository.ts` is the only reader today.
2. On a throwaway branch, add a `tsvector` column over title and body, with a GIN index.
3. Load a copy of the current corpus, then a synthetic tenfold copy.
4. Run twenty representative queries, one hundred times each. Record p50, p95 and p99 at both sizes.
5. Repeat with recency-weighted ranking applied, since ranking cost is what usually breaks a latency budget.
6. Write the measurements and the recommendation into an ADR under `docs/adr/`.

The branch is thrown away. No part of it ships.

## Done when

- An ADR under `docs/adr/` records the engine, the measured p50, p95 and p99 at both corpus sizes, and the rejected alternative with its reason.
- Either the ranking rule is settled by the same measurements, or it is restated as its own spike.
- A feature spec for search can be written from that ADR with no open question about the engine.

## Boundaries

- Always: measure against a copy of real data, and record the raw numbers, not only the conclusion.
- Ask first: adding a dependency, provisioning any paid service, touching the production database.
- Never: merge the throwaway branch, change `src/documents/repository.ts` on the main branch, or run load tests against production.

## Open questions

None.

## Sources

- `docs/plans/search.md` — commits to full-text search and the 200ms p95 budget; leaves the engine and the ranking open.
- `src/documents/repository.ts` — the only code that reads documents today.
````

## Acceptance criteria

Default to one EARS line per criterion, which reads as a system requirement and survives having no test yet:

```
AC1. WHEN a request carries a session token that is absent from the store, THE SYSTEM SHALL respond 401 and log no token value.
AC2. WHILE a session is within its 14-day TTL, THE SYSTEM SHALL return the session's user id on lookup.
AC3. IF a password change succeeds, THEN THE SYSTEM SHALL delete every session key for that user before responding.
```

Use Given/When/Then instead for a criterion that maps directly onto one automated test, so the implementer can transcribe it:

```
AC4. Given a user with three active sessions, When POST /account/password succeeds, Then GET /me with each old token returns 401.
```

Both forms are binary: one reading, one pass or fail. Avoid "fast", "robust", "properly", "as expected", "user-friendly" — replace each with the number or the observable behavior. Cover the error and edge cases from `## Behavior`, not only the happy path. Every criterion must be settleable by a command in `## Verification`, a reviewer reading the diff, or a named manual step.

## Density rules

Dense means high information per token, not long. The implementer's attention is a budget, and recall drops as the body grows.

- State each fact once, in the section that owns it. Cross-reference rather than repeat.
- Name file paths instead of pasting their contents; the implementer can open them. Paste only the lines that must be matched exactly.
- Write the number, not the adjective.
- Keep one spec to one independently implementable and independently testable unit. When a spec needs two sequence diagrams for two unrelated paths, it is two specs.
- Keep the body under 60,000 characters. Reaching that means the unit is too big; split it along a seam in the feature map.
- Mark nothing with a placeholder. An unknown is an open question with a name attached.

## Filled example

A complete spec for a small unit. The diagrams, the exact error values and the real file paths are what make it implementable.

````markdown
---
spec: 014
title: Session store over Redis
status: draft
type: feature
tracker:
depends_on: []
labels: [feature, auth]
sources:
  - docs/adr/0007-session-tokens.md
  - docs/plans/auth-rewrite.md
---

# 014 — Session store over Redis

**One-liner.** Add a Redis-backed session store with create, lookup, revoke and revoke-all, behind an interface the auth middleware will adopt in spec 015.

## Context

Authentication issues JWTs that stay valid until they expire, so a password change cannot end a stolen session. ADR 0007 replaced them with opaque tokens in Redis. Nothing reads sessions from Redis yet; this spec adds the store alone, so spec 015 can swap the middleware in one step.

## Decisions carried

| Decision | Source | Rejected, and why |
|---|---|---|
| Sessions are opaque 32-byte random tokens, hex-encoded | docs/adr/0007-session-tokens.md | JWTs: revocation is not instant |
| Sessions live in Redis with a 14-day TTL | docs/adr/0007-session-tokens.md | Postgres: a read on every request |
| A user's sessions are indexed so all can be revoked at once | docs/plans/auth-rewrite.md | Scanning keys: O(keyspace) per logout |

## Scope

In scope:

- `SessionStore` with `create`, `get`, `revoke`, `revokeAllForUser`.
- The Redis key layout and its TTL.
- Unit tests against a real Redis in the test compose file.

Out of scope:

- The auth middleware swap (spec 015) and password-change wiring (spec 016).
- Session listing in the account UI.
- Any change to token delivery: the cookie name and flags stay as they are.

## Feature map

```mermaid
flowchart LR
  MW["auth middleware<br/>(unchanged, spec 015)"] --> SS["SessionStore<br/>(new)"]
  PW["password change<br/>(unchanged, spec 016)"] --> SS
  SS --> R[("Redis<br/>sess:* and user-sess:*")]
  SS -.-> L["logger<br/>(existing)"]
```

## Behavior

```mermaid
sequenceDiagram
  participant C as Caller
  participant S as SessionStore
  participant R as Redis
  C->>S: create(userId)
  S->>S: 32 random bytes, hex
  S->>R: SET sess:<token> <userId> EX 1209600
  S->>R: SADD user-sess:<userId> <token>
  S->>R: EXPIRE user-sess:<userId> 1209600
  S-->>C: token
  C->>S: get(token)
  S->>R: GET sess:<token>
  R-->>S: userId or nil
  S-->>C: userId or null
```

1. `create` writes the session key and adds the token to the user's set in one pipeline. A Redis failure throws `SessionStoreError`; no token is returned.
2. `get` on an unknown or expired token returns `null`. It never throws for a miss.
3. `revoke` deletes the session key and removes the token from the user's set. Revoking an already-revoked token is a no-op that returns `false`.
4. `revokeAllForUser` reads the user's set, deletes every session key and the set itself, in one pipeline, and returns the count deleted.
5. The user's set is refreshed to the full TTL on every `create`, so it never outlives its last session by more than 14 days.
6. A token is never logged. Log the user id and the first 6 hex characters only.

## Interfaces

New, at `src/auth/session-store.ts`:

```ts
export type SessionToken = string; // 64 hex characters

export interface SessionStore {
  create(userId: string): Promise<SessionToken>;
  get(token: SessionToken): Promise<string | null>;
  revoke(token: SessionToken): Promise<boolean>;
  revokeAllForUser(userId: string): Promise<number>;
}

export class SessionStoreError extends Error {
  readonly cause: unknown;
}

export function createSessionStore(redis: RedisClient): SessionStore;
```

Existing, used as-is from `src/redis/client.ts`:

```ts
export type RedisClient = ReturnType<typeof createClient>; // node-redis v4
export function getRedis(): RedisClient;
```

Key layout:

```
sess:<token>          string  -> userId      TTL 1209600s
user-sess:<userId>    set     -> tokens      TTL 1209600s, refreshed on create
```

## Environment

- Node 22, TypeScript 5.6, `node-redis` 4.7, already in `package.json`.
- Redis 7 at `REDIS_URL`, default `redis://localhost:6379`. `docker compose -f compose.test.yml up -d redis` starts the test instance on 6380; the test setup reads `REDIS_URL=redis://localhost:6380`.
- `SESSION_TTL_SECONDS`, default `1209600`. Add it to `.env.example` with that value.
- Install with `pnpm install`; run one test file with `pnpm vitest run src/auth/session-store.test.ts`.

## Invariants and constraints

- A token appears in no log line, error message or trace attribute.
- `get` adds at most one Redis round trip to a request; p99 under 5ms against local Redis.
- Tokens come from `crypto.randomBytes`, never `Math.random`, and are compared as whole strings.
- The existing JWT path keeps working untouched: no file under `src/http/middleware/` changes in this spec.
- Every write to a session key and to a user set happens in one pipeline, so a crash cannot leave a session key without its index entry.

## Acceptance criteria

```
AC1. WHEN create is called with a user id, THE SYSTEM SHALL return a 64-character hex token and store it with a TTL of SESSION_TTL_SECONDS.
AC2. WHEN get is called with a token that is absent or expired, THE SYSTEM SHALL return null without throwing.
AC3. WHEN revoke is called with a live token, THE SYSTEM SHALL return true, and a later get for that token SHALL return null.
AC4. WHEN revoke is called twice with the same token, THE SYSTEM SHALL return false on the second call.
AC5. Given a user with three live sessions, When revokeAllForUser runs for that user, Then it returns 3 and get returns null for all three tokens.
AC6. IF a Redis command fails during create, THEN THE SYSTEM SHALL throw SessionStoreError and store no session key.
AC7. WHILE any store method runs, THE SYSTEM SHALL emit no log line containing a full token.
```

## Implementation steps

1. `src/auth/session-store.ts` (new): the interface, `createSessionStore`, `SessionStoreError` and the key helpers.
2. [P] `src/auth/session-store.test.ts` (new): one test per acceptance criterion, against the test Redis, ids as in `AC<n>`.
3. [P] `.env.example`: add `SESSION_TTL_SECONDS=1209600`.
4. `src/config/index.ts`: read and validate `SESSION_TTL_SECONDS` beside the existing Redis settings.
5. `src/auth/index.ts`: export `createSessionStore` and the types. Export no internal helpers.

## Verification

```sh
docker compose -f compose.test.yml up -d redis
pnpm vitest run src/auth/session-store.test.ts
pnpm typecheck && pnpm lint
rg -n "token" src/auth/session-store.ts | rg -i "log|console"   # expect no match
```

Done when: every command above passes, each `AC<n>` has a test named for it, no file outside the five in the steps is modified, and `git diff` shows no change under `src/http/`.

## Boundaries

- Always: use `getRedis()` from `src/redis/client.ts`; keep every export typed; add a test per criterion.
- Ask first: adding a dependency, changing the key layout, touching `src/config/index.ts` beyond the new value.
- Never: modify the JWT middleware, log a token, weaken an existing test, commit a `.env` file.

## Open questions

None.

## Sources

- `docs/adr/0007-session-tokens.md` — the token format, the store and the 14-day TTL; rejects JWTs.
- `docs/plans/auth-rewrite.md` — the four-step order and the revoke-all requirement.
- `src/redis/client.ts` — the client this store takes.
````

## What the check enforces

Step 5 of the workflow runs `scripts/check-spec.mjs`, which reports these. Fix every `ERROR`, and every `WARN` unless you can say why it stays.

| ID | Level | Rule |
|---|---|---|
| SP01 | ERROR | Frontmatter holds `spec`, `title`, `status` and `type`. |
| SP02 | ERROR | `status` and `type` are from their allowed sets; `status: filed` and a `tracker` URL imply each other. |
| SP03 | ERROR | The required headings appear once each, in order: fourteen for a spec that specifies work, the nine of the spike form for `type: spike`. |
| SP04 | ERROR | No placeholder is left: `<…>`, `TODO`, `TBD`, `NEEDS CLARIFICATION`, `???`. `## Open questions` is exempt, so the input's own wording for a gap can be quoted there. |
| SP05 | WARN | `## Open questions` is `None.`; anything else blocks filing. |
| SP06 | ERROR | `## Feature map` holds a Mermaid flowchart and `## Behavior` a Mermaid diagram, each with a known diagram keyword. |
| SP07 | ERROR | At least three criteria, numbered `AC<n>` from 1 with no gaps, each in EARS or Given/When/Then form and free of vague words. While an open question remains the count drops to a `WARN`, so that the floor never pushes an author to invent a criterion. Spikes are exempt. |
| SP08 | ERROR | `## Verification` holds a fenced command block, and `## Interfaces` a fenced code block. |
| SP09 | WARN | Every repository path the spec names exists, unless some spec in the same run marks it `(new)` or `(new in <nnn>)`. Pass every spec in one command so a file an earlier spec creates is not reported missing in the spec that depends on it. |
| SP10 | ERROR | The body is under 60,000 characters. |
| SP11 | WARN | Every `depends_on` number matches a spec file under `specs/`. |
| SP12 | ERROR | `## Decisions carried` is a table whose every row cites a source, and `## Sources` lists at least one input. |
| SP14 | WARN | No `## Interfaces` or `## Implementation steps` defers to something undecided. A spec that specifies work cannot specify work that is not settled: make it a spike, or answer the question. Filing is blocked while it stands. |
| SP13 | WARN | `## Scope` has both `In scope` and `Out of scope`, and `## Boundaries` has `Always`, `Ask first` and `Never`. |
