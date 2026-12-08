# TASK_GUIDE — T045: Skill hub package and quality score (weights in one file)
**Date**: 2026-12-08
**Complexity Level**: C1
**Risk Level**: High
**Priority**: P1
**Assigned agent**: backend-developer
**Agent guide**: `agents/backend.md`

---

## Mandatory Startup (Do Not Skip)

Before writing any code:
1. Read `PROJECT_SPEC.md`
2. Read the memory slice in your spawn prompt (`<!-- memory-slice -->`). Read `memory/MEMORY.md` in full only if your work reaches a file, hook, skill or decision the slice does not cover
3. Read this file completely
4. Read `agents/backend.md`
5. Note the **Complexity Level** above and apply the matching process from the Complexity matrix in `agents/backend.md`

Also read `PRD.md` (FR-013), `BRAINSTORMING_LOG.md` (Addendum 2026-12-08 — Skill hub), and `packages/ideas/` (package layout, `package.json`, `tsconfig.json`, test script) as the shape to copy.

---

## Requirement (Pillar 1 — Adapt the requirement)

Owner (2026-12-08): "Show each skill … with … a quality score (weights kept in one place, like packages/core/src/scoring.ts)." Suggested split includes "scoring". Risk High set by the owner for the whole ticket 1.

**Restated intent**:
> A new workspace package `packages/skillhub` holds the skill domain type and one pure function `scoreSkill` whose weights and thresholds all live in `packages/skillhub/src/scoring.ts`, so the scanner and any later tuning change one file.

**Out of scope**:
- GitHub fetching and the scan CLI (T046), pull (T047), DB (T044), UI (T048).
- Any risky-content analysis (T049).

**Requirement Refs**:
- FR-013: one pure score function; weights in `packages/skillhub/src/scoring.ts`

### Requirement Fidelity Gate (sign off BEFORE implementation)

- [x] Restated intent confirmed to match the user's request — Supervisor, 2026-12-08
- [x] Domain terms align with `PROJECT_SPEC.md` glossary
- [x] Every Acceptance Criterion below traces to a line in the Requirement
- [x] All Requirement Refs exist in `PRD.md` and are fully covered

---

## Dependencies & Reachability

**Depends on**: None

**Entry point**: `scoreSkill` (called by the scan in T046)

---

## Acceptance Criteria

| # | Criterion (testable) | Traces to requirement |
|---|----------------------|-----------------------|
| 1 | `packages/skillhub` exists as `@idea-radar/skillhub` with build, typecheck, lint and test scripts that match `packages/ideas`; `pnpm build`, `pnpm typecheck`, `pnpm lint`, `pnpm test` pick it up | package |
| 2 | `src/types.ts` exports `SkillCandidate` (repoId, repoFullName, path, source, name, description, licenseSpdx or null, stars, pushedAt, skillUpdatedAt or null, commitSha) | FR-012 shape |
| 3 | `src/scoring.ts` exports one `WEIGHTS`/`THRESHOLDS` constant block and `scoreSkill(candidate, now): number` in `[0, 100]`. Inputs: stars (log-scaled, capped), recency of `skillUpdatedAt ?? pushedAt` (full at ≤30 days, zero at ≥365), license (known permissive SPDX > other SPDX > none), description present and 20–1024 chars, `name` present. Weights sum to 1 (test asserts it) | FR-013 |
| 4 | `scoreSkill` is pure: same input and `now` → same output; no I/O, no `Date.now()` inside | FR-013 |
| 5 | Negative/boundary: 0 stars, no license, empty description, future date, NaN stars → a finite score in range, never throws | FR-013 |
| 6 | No other file in the repo holds a score weight or threshold: grep for the numeric constants finds them only in `scoring.ts` | FR-013 |

---

## Evaluation & Acceptance (How we know the agent worked correctly)

### Success Criteria (observable, pass/fail)

| # | Given (input/state) | Expect (output/behavior) | How it's checked |
|---|---------------------|--------------------------|------------------|
| 1 | Skill A (5k stars, MIT, updated 5 days ago, good description) vs. skill B (3 stars, no license, 2 years old) | score(A) > score(B), both in [0,100] | automated test |
| 2 | Candidate with NaN stars and a future date | finite score in range | automated test |
| 3 | Sum of `WEIGHTS` | exactly 1 (within 1e-9) | automated test |

### Verification Command (exact, runnable)

```bash
pnpm --filter @idea-radar/skillhub test
pnpm typecheck && pnpm lint && pnpm test
```

### Evidence (filled by reviewer at Stage 4/5)

> **Moved.** Filled by the reviewer at Stage 4/5 in `tasks/TASK_REVIEW_T045.md`.

---

## Demonstration

> **Moved.** See `tasks/TASK_REVIEW_T045.md`.

---

## Approach

**Pattern reference**: `packages/ideas/` — package shape, `tsx --test` test script, `source` export condition.

**Vital slice**: `scoring.ts` with its tests.
**Cut list**: score tuning scripts; per-source weight overrides; activity from commit counts or issues (needs more API calls; stars + last update are what the owner listed).

Keep the score explainable: return the number only, but keep each component a small named function in `scoring.ts` so the dashboard or T049 can show components later without a new formula.

---

## Edge Case Checklist

- [ ] `licenseSpdx` values `NOASSERTION` and `other` (GitHub's answers for unknown licenses) count as "other", not "permissive"
- [ ] Dates as ISO strings vs. `Date` — pick one type in `SkillCandidate` and keep it
- [ ] Pin-test pre-flight: `scripts/repo-hygiene.test.ts` checks workspace packages / licenses — run it after adding the package
- [ ] Stale references: none expected

---

## Files to Change (Predicted)

| File | Change |
|------|--------|
| `packages/skillhub/package.json`, `tsconfig.json` | new package |
| `packages/skillhub/src/index.ts`, `types.ts`, `scoring.ts`, `scoring.test.ts` | new |
| `pnpm-lock.yaml` | workspace entry |
| Pre-existing pin tests | `scripts/repo-hygiene.test.ts` (package and license checks): run, repoint only if it lists packages explicitly |

## Files Must NOT Touch

| File | Reason |
|------|--------|
| `.claude/settings*.json`, `.claude/hooks/` | owner rule |
| `skills/`, `.claude/skills` | kit skill folder, not the Skill hub |
| `.env.example` | deny rule; the user edits it |

---

## Test Plan

`scoring.test.ts` first (red), then the function. Full suite after.

---

## Completion Checklist

- [ ] Implementation done
- [ ] Self-review: `Skill({ skill: "code-review" })` run
- [ ] Security review: `Skill({ skill: "security-review" })` run (Risk High, set by the owner)
- [ ] Lint passes
- [ ] Tests written AND pass — output pasted into `tasks/TASK_REVIEW_T045.md` (Hard-Stop Gate 5)
- [ ] Auto verify run passes
- [ ] Supervisor notified: task ready for Stage 4 review
