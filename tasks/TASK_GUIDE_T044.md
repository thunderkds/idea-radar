# TASK_GUIDE — T044: Skill hub data model (migration 002, skill queries)
**Date**: 2026-12-08
**Complexity Level**: C2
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
6. Read `memory/codebase-map.md`

Also read `PRD.md` (FR-011 to FR-017, NFR-006), `BRAINSTORMING_LOG.md` (Addendum 2026-12-08 — Skill hub), `packages/db/migrations/001_ideas.sql`, `packages/db/src/migrate.ts`, `packages/db/src/save.ts`, `packages/db/src/queries.ts`, `packages/db/src/db.test.ts`. Run `Skill({ skill: "migration-safety" })` before the migration is applied anywhere.

---

## Requirement (Pillar 1 — Adapt the requirement)

Owner (2026-12-08): "add a new 'Skill hub' to Idea Radar. It scans some online skill hubs and pulls good skills into our source … Show each skill in the dashboard with: source, description, license, stars/activity, last update, and a quality score." Owner split allowed: "data model/migration" is one of the suggested tickets.

**Restated intent**:
> Postgres can store skills found by the scanner and the log of each scan, and `packages/db` gives typed functions to save a batch of skills, list them for the dashboard, and read one skill for the pull command.

**Out of scope**:
- Fetching anything from GitHub (T046), the score formula (T045), the dashboard page (T048), pulling files (T047), review state (T049).
- Any change to the `ideas` or `runs` tables.

**Requirement Refs**:
- FR-012: skills saved keyed by `repo_id` + path, with the listed fields; each scan logged
- FR-015: list query for the dashboard, sorted by score

### Requirement Fidelity Gate (sign off BEFORE implementation)

- [x] Restated intent confirmed to match the user's request — Supervisor, 2026-12-08
- [x] Domain terms align with `PROJECT_SPEC.md` glossary (skill, skill source, pinned commit)
- [x] Every Acceptance Criterion below traces to a line in the Requirement
- [x] All Requirement Refs exist in `PRD.md` and are fully covered by the Acceptance Criteria

---

## Dependencies & Reachability

**Depends on**: None

**Entry point**: `upsertSkills` (called by `pnpm skillhub:scan`, T046), `listSkills` (called by the `/skills` page, T048), `getSkill` (called by `pnpm skillhub:pull`, T047)

---

## Acceptance Criteria

| # | Criterion (testable) | Traces to requirement |
|---|----------------------|-----------------------|
| 1 | New file `packages/db/migrations/002_skills.sql` creates `skills` with: `repo_id bigint`, `path text` (folder path, `''` for repo root), `repo_full_name text`, `source text` (the `sources.json` entry id), `name text`, `description text`, `license_spdx text NULL`, `stars integer`, `pushed_at timestamptz`, `skill_updated_at timestamptz NULL` (last commit touching the folder), `commit_sha text` (40 hex, CHECK), `score real`, `first_seen`/`last_seen timestamptz`, PRIMARY KEY `(repo_id, path)`; index on `(score DESC, repo_id, path)`. And `skill_scans` (id, started_at, finished_at, status CHECK in `ok`/`partial`/`failed`, skill_count, error text). `001_ideas.sql` is unchanged | FR-012 |
| 2 | `upsertSkills(pool, skills, scan)` writes a batch in one transaction: a new skill sets `first_seen`; a seen skill updates every field and `last_seen`, keeps `first_seen`; same key twice → one row. A renamed repo (same `repo_id`, new `repo_full_name`) updates the name, not a new row | FR-012 |
| 3 | `listSkills(pool, { limit, offset, q? })` returns skills sorted by `score DESC`, ties by `repo_full_name, path`; `limit` capped at 100; `q` filters name/description/repo text (case-insensitive, parameterised — no string-built SQL) | FR-015 |
| 4 | `getSkill(pool, id)` takes the public skill id `<repo_id>:<path>` and returns the row or `null`; an id that does not parse returns `null` without a query | FR-014 |
| 5 | `recordScan` logs start and finish of a scan with status and count | FR-012 |
| 6 | Negative: a `commit_sha` that is not 40 hex chars is refused by the DB CHECK; a batch with one invalid row writes nothing (transaction) | FR-012 |
| 7 | Tests in `packages/db/src/skills.test.ts` cover AC 2–6 against the PGlite test server, and skip cleanly with a printed reason when `TEST_DATABASE_URL` is unset | AGENTS rules |

---

## Evaluation & Acceptance (How we know the agent worked correctly)

### Success Criteria (observable, pass/fail)

| # | Given (input/state) | Expect (output/behavior) | How it's checked |
|---|---------------------|--------------------------|------------------|
| 1 | Fresh DB, `migrate` run | `skills` and `skill_scans` exist; `schema_migrations` lists `002_skills.sql` | automated test |
| 2 | Two upserts of the same skill, second with new stars and repo name | one row, new stars and name, `first_seen` unchanged | automated test |
| 3 | Batch with one bad `commit_sha` | error, zero rows written | automated test |
| 4 | `getSkill(pool, "abc")` | `null`, no throw | automated test |

### Verification Command (exact, runnable)

```bash
pnpm --filter @idea-radar/db test:server &   # PGlite on :55432
TEST_DATABASE_URL=postgres://postgres@localhost:55432/postgres pnpm --filter @idea-radar/db test
pnpm typecheck && pnpm lint && pnpm test
```

### Evidence (filled by reviewer at Stage 4/5)

> **Moved.** Filled by the reviewer at Stage 4/5 in `tasks/TASK_REVIEW_T044.md`.

---

## Demonstration

> **Moved.** See `tasks/TASK_REVIEW_T044.md`.

---

## Approach

**Pattern reference**: `packages/db/src/save.ts` and `packages/db/migrations/001_ideas.sql` — one-transaction upsert, `first_seen`/`last_seen` handling, test layout in `db.test.ts`.

**Vital slice**: the migration + `upsertSkills` + `listSkills`; `getSkill` and `recordScan` are small and needed by T046/T047.
**Cut list**: full-text trigram index on skills (a few hundred rows; `ILIKE` is enough); a down migration file (the runner has none; document the manual `DROP TABLE skills, skill_scans` in the migration header instead); review-state columns (T049 adds its own migration).

Key on numeric `repo_id` + `path`, never `repo_full_name` (renames). Export the row type from `packages/db/src/index.ts`; T045 owns the domain type, so keep the DB row type plain (no import from `packages/skillhub`).

---

## Edge Case Checklist

- [ ] Repo-root skill (`SKILL.md` at repo root): `path = ''`, public id `<repo_id>:`
- [ ] Path with spaces or unicode stays exact (no trimming or lower-casing)
- [ ] `license_spdx` NULL (no license) is stored and listed, not dropped
- [ ] `limit` above 100 or negative / `offset` negative is clamped, not passed to SQL
- [ ] Migration safe on a DB that already has `ideas` data (additive only)
- [ ] Pin-test pre-flight: grep `scripts/` and `packages/db/src/*.test.ts` for migration counts or file lists
- [ ] Stale references: `PROJECT_SPEC.md` table "DB package" row mentions ideas/runs only — add skills

---

## Files to Change (Predicted)

| File | Change |
|------|--------|
| `packages/db/migrations/002_skills.sql` | new: two tables + index |
| `packages/db/src/skills.ts` | new: `upsertSkills`, `listSkills`, `getSkill`, `recordScan`, id parse |
| `packages/db/src/skills.test.ts` | new: tests (AC 7) |
| `packages/db/src/index.ts` | export the new functions and types |
| `PROJECT_SPEC.md` | "DB package" row: add skills |
| Pre-existing pin tests | grep for `001_ideas` and migration counts in `packages/db/src/*.test.ts` and `scripts/repo-hygiene.test.ts`; repoint if a test lists migration files |

## Files Must NOT Touch

| File | Reason |
|------|--------|
| `packages/db/migrations/001_ideas.sql` | applied migration; never edit |
| `.claude/settings*.json`, `.claude/hooks/` | owner rule: never written by this feature |
| `.env.example` | deny rule; the user edits it |
| `apps/mcp/**` | T048 |

---

## Test Plan

Write `skills.test.ts` first (red: module missing), then the migration and functions. Run the full suite with the PGlite server so nothing skips; paste the counts (0 skipped) into the review file.

---

## Completion Checklist

- [ ] Implementation done
- [ ] Self-review: `Skill({ skill: "code-review" })` run
- [ ] Security review: `Skill({ skill: "security-review" })` run (Risk High)
- [ ] `Skill({ skill: "migration-safety" })` run
- [ ] Lint passes
- [ ] Tests written AND pass — output pasted into `tasks/TASK_REVIEW_T044.md` (Hard-Stop Gate 5)
- [ ] Auto verify run passes
- [ ] Supervisor notified: task ready for Stage 4 review

---

## Questions Log

- 2026-12-10 DEBATE What is the `scan` argument of `upsertSkills`, does `upsertSkills` write `skill_scans`, and where do `first_seen`/`last_seen` come from? → `scan` is the handle `{ id: number; startedAt: Date }` that `recordScan` returns at start (`started_at` from the database clock). `upsertSkills` writes only `skills` rows in one transaction, sorted by `(repo_id, path)`; insert sets `first_seen = last_seen = scan.startedAt`; on conflict `first_seen = LEAST(old, new)`, `last_seen = GREATEST(old, new)`. Every `skill_scans` write is `recordScan`'s, on the pool, outside the skills transaction (start: insert; finish: update `finished_at`, `status`, `skill_count`, `error`). No `scan_id` column on `skills`. (Advocate 1: handle `{ id, startedAt }`, upsert writes only skills, timestamps from `scan.startedAt`; Advocate 2: the same handle, LEAST/GREATEST as `save.ts`, finish is a plain UPDATE; Advocate 3: the same, `startedAt` taken from the database, the smallest safe thing) ⚠ decided for you — please review (reports/question_T044_20261210T114500.html)
- 2026-12-10 DEBATE How do `db.test.ts` and `skills.test.ts` share one test database without breaking each other? → Run the db package's test files one at a time (`--test-concurrency=1` in `packages/db/package.json` `test`); one shared drop list of all five tables (`ideas, runs, skills, skill_scans, schema_migrations`) exported from `packages/db/src/util.ts`, used by both test files and by the loopback-guard message; `db.test.ts` pins become `["001_ideas.sql", "002_skills.sql"]`; `util.test.ts` regex follows the new message. A schema per file was not chosen (the larger change; `memory/decisions.md:68` deferred it). (Advocate 1: `--test-concurrency=1` plus one shared drop list; Advocate 2: the same, constant exported from `util.ts`; Advocate 3: the same one flag, the smallest safe thing) ⚠ decided for you — please review (reports/question_T044_20261210T114500.html)
- 2026-12-10 DEBATE (Stage 4 finding: `upsertSkills` stores a NaN or infinite `score`, negative `stars`, a negative `repo_id`) Should bad numeric values be refused, and where? → Three named CHECKs in `002_skills.sql` while it is still unmerged: `score` finite (`score > '-Infinity' AND score < 'Infinity'`, which also refuses NaN), `stars >= 0`, `repo_id >= 0`; no 0..100 range (the scale is T045's); no second check in `upsertSkills`; one negative test per CHECK. This goes one step beyond AC 1's list (it adds constraints, no column changes). (Advocate 1: the three CHECKs in the migration only; Advocate 2: the same three CHECKs, no range, no TypeScript check; Advocate 3: the same three CHECKs, the smallest safe thing) ⚠ decided for you — please review (reports/question_T044_20261210T114500.html)

**Files to change — added by the second Debate**: `packages/db/package.json` (test script flag only), `packages/db/src/util.ts` (shared drop list + guard message), `packages/db/src/util.test.ts` (message regex), `packages/db/src/db.test.ts` (drop list, migration pins).
