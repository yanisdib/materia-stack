# Decision map template

Write the map to `./docs/decision-map.md` with this layout. Replace the angle-bracket placeholders. The example rows show the expected level of detail.

````markdown
# Decision map: <idea name>

## Status

<recap, once written: REFINED IDEA, DECISIONS, OPEN CHECKS>

**Current round:** <n>. **Frontier:** <decision IDs>.

### Open

| ID | Question, in full | Why it is open | Blocked by |
| -- | ----------------- | -------------- | ---------- |
| B2 | Which framework will the backend API use, now that the mobile app is React Native with Expo? | Waits on the server stack | B1 |

### Coverage

| Layer or dimension | Decision IDs | State |
| ------------------ | ------------ | ----- |
| Frontend (client) | B0 | decided |
| Backend (server) | B1, B2 | open |
| Infrastructure | none yet | gap |

## Part 1: Decisions

### Round 1, frontier: A1, B0

#### B0 Client stack: DECIDED

- **Question:** Which framework should the mobile app use, given that v1 targets both iOS and Android with one developer?
- **Decision:** React Native with Expo, iOS and Android from one codebase.
- **What it means:** One TypeScript codebase. Native modules only through Expo config plugins. Rules out a web-first build for v1.
- **Depends on:** A1. **Unblocks:** B1, G8.
- **Evidence:** E3, E7.

#### B1 Server stack: OPEN

- **Question:** What language and runtime should the backend use to serve the React Native app's API, sync, and background jobs?
- **Decision:** not yet decided.
- **What it means:** asked in Round 2.
- **Depends on:** B0. **Unblocks:** B2, D1.
- **Evidence:** E9.

## Part 2: Sources and evidence

### <topic, for example Platform>

- **E3** `[confirmed]` <the fact>. <author, year, outlet, or URL with date>.
- **E7** `[corrected]` <the corrected fact>. Was: <the earlier claim>. <source>.
- **Our reading:** <your synthesis across items>, based on E3 and E7.

### <topic with comparable studies>

| ID | Study | Setting | Result | Status |
| -- | ----- | ------- | ------ | ------ |
| E12 | <author, year> | <who, where, how many> | <effect> | `[secondary]` |

## Part 3: Round log

### Round 1

| # | ID | Question, in full | Answer |
| - | -- | ----------------- | ------ |
| 1 | A1 | <the question as asked> | b: <option wording> |
| 2 | B0 | Which framework should the mobile app use, given that v1 targets both iOS and Android with one developer? | a, but only for mobile (option wording not in this file) |
````
