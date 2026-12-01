# Decision map template

Write the map to `./docs/decision-map.md` with this layout. Replace the angle-bracket placeholders. The example rows show the expected level of detail.

````markdown
# Decision map: <idea name>

## Status

<recap, once written: REFINED IDEA, DECISIONS, OPEN CHECKS>

**Current round:** <n>. **Frontier:** <decision IDs>.

### Open

| ID | What is needed | Why it is open | Blocked by |
| -- | -------------- | -------------- | ---------- |
| B2 | Server framework | Waits on hosting choice | B1 |

### Coverage

| Dimension | Decision IDs | State |
| --------- | ------------ | ----- |
| Client | B0 | decided |
| Server | B1, B2 | open |

## Part 1: Decisions

### Round 1, frontier: A1, B0

#### B0 Client stack: DECIDED

- **Decision:** React Native with Expo, iOS and Android from one codebase.
- **What it means:** One TypeScript codebase. Native modules only through Expo config plugins. Rules out a web-first build for v1.
- **Depends on:** A1. **Unblocks:** B1, G8.
- **Evidence:** E3, E7.

#### B1 Server stack: OPEN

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

| Question | ID | Answer |
| -------- | -- | ------ |
| 1 | A1 | b: <option wording> |
| 2 | B0 | a, but only for mobile (option wording not in this file) |
````
