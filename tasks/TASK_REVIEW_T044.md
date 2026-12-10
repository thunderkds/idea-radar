# TASK_REVIEW — T044: Skill hub data model (migration 002, skill queries)

> Sibling of `tasks/TASK_GUIDE_T044.md`. Everything here is **filled by the reviewer at Stage
> 4/5** — it is deliberately NOT in the guide, because the implementing agent re-reads the guide on
> every turn and never fills these two sections.

---

## Auto decisions

Mode: auto
1. `upsertSkills(pool, skills, scan)`: `scan` is the handle `{ id, startedAt }` that `recordScan` returns at start; `upsertSkills` writes only `skills` rows and stamps `first_seen`/`last_seen` from `scan.startedAt`; every `skill_scans` write is `recordScan`'s, outside the skills transaction — DEBATED: handle `{ id, startedAt }`, upsert writes only skills (Advocate 1: handle `{ id, startedAt }`, upsert writes only skills, timestamps from `scan.startedAt`; Advocate 2: the same handle, LEAST/GREATEST as `save.ts`, finish is a plain UPDATE; Advocate 3: the same, `startedAt` taken from the database clock, the smallest safe thing) ⚠ decided for you — please review
2. The db package's test files run one at a time (`--test-concurrency=1`) with one shared drop list `TEST_TABLES`; four files outside the guide's predicted list changed for it (`packages/db/package.json`, `util.ts`, `util.test.ts`, `db.test.ts`) — DEBATED: one flag plus one shared drop list (Advocate 1: `--test-concurrency=1` plus one shared drop list; Advocate 2: the same, constant exported from `util.ts`; Advocate 3: the same one flag, the smallest safe thing) ⚠ decided for you — please review
3. Stage 4 finding (a NaN or infinite `score`, negative `stars`, a negative `repo_id` were stored): `002_skills.sql` gained three named CHECKs while still unmerged; no 0..100 range; no second check in `upsertSkills`. This goes one step beyond AC 1's list — DEBATED: three CHECKs in the migration only (Advocate 1: the three CHECKs in the migration only; Advocate 2: the same three CHECKs, no range, no TypeScript check; Advocate 3: the same three CHECKs, the smallest safe thing) ⚠ decided for you — please review
4. Spawned every agent on Claude Code with this session's model — FACT: PROJECT_SPEC.md:112 "> runs on Claude Code with the model of the Supervisor session (no `model` override)."
5. Moved the T044 board row on the main checkout's board, not on the branch copy — FACT: docs/claude-md/tracks.md:382 "Both read the main checkout's board only. Run from a linked worktree, they start nothing and say so in one"
6. Left the open P2 and P3 review notes unfixed after the P1 was fixed and re-reviewed (they are listed under Notes below) — RULE: `skills/code-review/SKILL.md:148` "Present P2/P3 fixes as suggestions only."
7. Marked the Companion score row N/A: the easy-verifier MCP server cannot see this worktree and its CLI is not installed — RULE: `templates/TASK_REVIEW_template.md:56` "the merge gate blocks on ☑ fail only, never on an absent or N/A row"
8. Did not run `/verify` in this session; started the headless run instead — RULE: `docs/claude-md/tracks.md` `### Auto verify (Stop hook)`
9. Did not merge and did not push — RULE: `docs/claude-md/tracks.md` `### Never in auto mode`
Checks: tests `TEST_DATABASE_URL=postgres://postgres@localhost:55432/postgres pnpm test` on `abf5dfd` — 206 pass, 0 fail, 0 skipped (ideas 13, db 69, mcp 108, scripts 16); `pnpm typecheck`, `pnpm lint`, `pnpm format:check` clean; reviews code-review — three independent passes, final pass on `abf5dfd`: no P0, no P1 (P1 x1 and P2 x5 fixed in `5a8b5dc` and `abf5dfd`; P2 x2 and P3 x8 open), security-review — no finding at confidence 8 or above, migration-safety — GO; real run `pnpm --filter @idea-radar/db test` against the PGlite server on :55432 — printed `ℹ tests 69`, `ℹ pass 69`, `ℹ fail 0`, `ℹ skipped 0`, including the up, manual rollback, up test with an `ideas` row kept (auto-checked, not /verify)
Memory: memory/decisions.md — 2026-12-10 Skill hub data model: scan handle, value CHECKs, serial db tests (T044); memory/learnings.md — 2026-12-10 Skill hub data model: PGlite blind spots, test and kit gotchas (T044); memory/MEMORY.md — two index lines; PROJECT_SPEC.md — one Memory / Insights row
Not done: merge (yours); push (yours); auto verify: ☑ pass (session 4ec0ca8b-fcfd-43fb-932a-b7c4041992ae, commit 51cbc7cc6c2a813b2d137b6a73d534eddd77601f, log .claude/verify-runs/T044-51cbc7cc6c2a.log); readiness incomplete: `Approved by` is empty in `PROJECT_SPEC.md` `## Readiness` (yours)
Paused: done not moved — Gate 5: no test run in memory/event-trace/T044.jsonl

## Notes (Supervisor)

- The request carried the tag `[ticket]`. This repo's `docs/claude-md/tracks.md` defines `[auto]` and `[admin]` only. The task ran as auto mode, for T044 only, with no merge and no push.
- The session hit a usage limit once, before any code was written. The first build agent was stopped at once and left nothing behind; the build was started again from a clean tree.
- When the owner next starts the local server (`docs/deploy.md` § Run locally) on merged code, `migrate()` applies `002_skills.sql` to the file-backed database on port 55433. It adds two tables and changes no existing one.

### Open review notes (not fixed; reviewer R4-fable-probe on `abf5dfd`, and earlier passes)

- P2 `packages/db/src/skills.ts:202-204`: `skill_scans.started_at` is stored in microseconds, the handle carries milliseconds, so on real Postgres `skills.last_seen` can be up to 999 µs below its scan's `started_at`. PGlite cannot show it. Smallest fix: `date_trunc('milliseconds', now())` at scan start. **T046 must know this** before it asks "which skills did this scan see".
- P2 `packages/db/src/skills.ts:211-212`: a finish on an unknown scan id updates nothing and does not throw; a second finish overwrites the first. Single-finish is a design choice (the 3-Debate cap is used).
- P3 `packages/db/src/skills.test.ts:525`: the tie-order test drops `skills_score_idx`; only the next test's `reset()` restores it (run alone, it leaks).
- P3 `packages/db/migrations/002_skills.sql:3`: the rollback comment says "run, then deploy the previous code"; `apps/mcp` migrates at every start, so deploy the previous code first.
- P3 `skills.ts:107` (`license_spdx: undefined` throws), `skills.ts:186` (`getSkill` accepts a non-string id that coerces), `skills.ts:141` (a `repo_id` above 2^53−1 is stored but not readable), `002_skills.sql:39` (`skill_count` has no lower bound), `skills.test.ts:377` (the deadlock test proves nothing on PGlite), `skills.test.ts:463` (the huge-offset test relies on earlier rows), `skills.ts:7` (`noNul`/`MAX_ERROR_CHARS` duplicate `save.ts`).
- Not exercised: the CI `postgres:16` service (nothing was pushed) and the owner's real database.

## Evidence

| Check | Result | Notes / output snippet |
|-------|--------|------------------------|
| **New test(s) cover Acceptance Criteria (file paths pasted)** | ☑ pass | `packages/db/src/skills.test.ts` (46 tests; written red first in `b4199a4`: `SyntaxError: ... './util.js' does not provide an export named 'TEST_TABLES'`). AC 1: `columns and the (score DESC, repo_id, path) index exist as specified`, `fresh database: skills and skill_scans exist and schema_migrations lists 002_skills.sql`. AC 2: `second upsert of the same skill: one row, new stars and repo name, first_seen unchanged`, `the same key twice in one batch gives one row; the later entry wins`. AC 3: `sorted by score DESC, ties by repo_full_name then path`, `limit above 100 is capped at 100 ...`, `q: %, _, backslash, quotes and SQL are plain text`. AC 4: `an id that does not parse returns null without a query` (a pool that throws if queried). AC 5: `start returns { id, startedAt } ...`, `finish records status, count and finish time`. AC 6: `one invalid row (commit_sha not 40 lowercase hex) refuses the batch and writes nothing`. AC 7: the file skips with `TEST_DATABASE_URL is not set: run ...` when the variable is unset. Supervisor run 2026-12-10T13:57:55Z on `abf5dfd`: `packages/db test: ℹ tests 69 ℹ pass 69 ℹ fail 0 ℹ skipped 0`. Requirement Refs: FR-012 → AC 1, 2, 5, 6; FR-015 → AC 3. |
| Verification command run | ☑ pass | Supervisor, 2026-12-10T13:57:55Z, `abf5dfd`, PGlite on :55432: `pnpm typecheck` → `apps/mcp typecheck: Done`; `pnpm lint` → `apps/mcp lint: Done`; `TEST_DATABASE_URL=postgres://postgres@localhost:55432/postgres pnpm test` → `packages/ideas test: ℹ tests 13 ℹ pass 13 ℹ fail 0 ℹ skipped 0`, `packages/db test: ℹ tests 69 ℹ pass 69 ℹ fail 0 ℹ skipped 0`, `apps/mcp test: ℹ tests 108 ℹ pass 108 ℹ fail 0 ℹ skipped 0`, scripts `ℹ tests 16 ℹ pass 16 ℹ fail 0 ℹ skipped 0`; `pnpm format:check` → `All matched files use Prettier code style!` |
| Negative cases hold | ☑ pass | Supervisor mutation on `e791912`: `git diff --stat` → `packages/db/src/skills.ts | 2 +-` (`first_seen = EXCLUDED.first_seen`); tests `ℹ pass 57 ℹ fail 1`, `✖ second upsert of the same skill: one row, new stars and repo name, first_seen unchanged`; restored with `git checkout`, tree clean. Agent mutation: CHECK on `commit_sha` removed → `ℹ pass 55 ℹ fail 3`. Supervisor mutation on `5a8b5dc` (ORDER BY without `, repo_id`) stayed green (`ℹ pass 67 ℹ fail 0`), which showed the tie test was empty; after the rewrite in `abf5dfd` the same mutation is red (`✖ ties on score, repo_full_name and path are ordered by repo_id, so paging is deterministic`, reviewer: actual `[3,7,9,1]`, expected `[1,3,7,9]`). |
| verify | ☑ pass | auto-run by hook, session 4ec0ca8b-fcfd-43fb-932a-b7c4041992ae, commit 51cbc7cc6c2a813b2d137b6a73d534eddd77601f, log .claude/verify-runs/T044-51cbc7cc6c2a.log — pass; done not moved: Gate 5: no test run in memory/event-trace/T044.jsonl |
| Review scope bounded to the change's blast radius (affected set, not whole repo) | ☑ pass | Reviewed: the 9 changed files under `packages/db` and the `PROJECT_SPEC.md` row; `apps/mcp` only for its `migrate()` call at boot and its test cleanup (it pins no migration list). No caller exists yet (T046–T048). `lane: C2, 11 files, 1060 lines, EXCEEDS (lines 1060 > 500)` (warn only; most lines are tests). Reports: `reports/code-review_t044-skill-data-model_20261210T140500.html`, `reports/security-review_t044-skill-data-model_20261210T140500.html`, `reports/question_T044_20261210T114500.html`. migration-safety: GO (additive, rollback line tested up → down → up, no lock on existing tables). |
| Full smoke suite still green (no regression) | ☑ pass | `pnpm test` at the repo root, 2026-12-10T13:57:55Z, `abf5dfd`: 13 + 69 + 108 + 16 = 206 pass, 0 fail, 0 skipped (before the task: db 23, mcp 108, ideas 13, scripts 16). |
| **Companion score (easy-verifier)** | ☑ N/A | MCP `score` answered `target repository path does not exist: /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T044` (the server cannot see this worktree); `easy_verifier` is not importable (`ModuleNotFoundError`); stopped at rung 3. No score was run. |
| **UI: Visual regression (diff or verdict pasted)** | ☑ N/A | not a UI task (`packages/db` has no screens) |
| **UI: Design-system compliance (tokens/colors/typography verified)** | ☑ N/A | not a UI task (`packages/db` has no screens) |
| **UI: Responsiveness at target viewports** | ☑ N/A | not a UI task (`packages/db` has no screens) |

---

## Demonstration

**BEFORE** (captured 2026-12-10T11:30:37Z by the Supervisor, branch `t044-skill-data-model` at `85d1ff2`, before any implementation commit; PGlite server on :55432):

```
$ ls packages/db/migrations
001_ideas.sql
$ ls packages/db/src/skills.ts
"packages/db/src/skills.ts": No such file or directory (os error 2)
$ TEST_DATABASE_URL=postgres://postgres@localhost:55432/postgres pnpm --filter @idea-radar/db test
ℹ tests 23
ℹ suites 2
ℹ pass 23
ℹ fail 0
ℹ skipped 0
```

**AFTER** (2026-12-10T13:57:55Z, Supervisor, `abf5dfd`, same server):

```
$ ls packages/db/migrations
001_ideas.sql  002_skills.sql
$ TEST_DATABASE_URL=postgres://postgres@localhost:55432/postgres pnpm test
packages/ideas test: ℹ tests 13   ℹ pass 13   ℹ fail 0   ℹ skipped 0
packages/db test:    ℹ tests 69   ℹ pass 69   ℹ fail 0   ℹ skipped 0
apps/mcp test:       ℹ tests 108  ℹ pass 108  ℹ fail 0   ℹ skipped 0
ℹ tests 16  ℹ pass 16  ℹ fail 0  ℹ skipped 0
$ pnpm format:check
All matched files use Prettier code style!
```

**DELTA**: The scanner can now save a batch of skills in one transaction and log each scan, the dashboard can list skills by score with a text filter, and the pull command can read one skill by its public id `<repo_id>:<path>`.

**WITNESS**: `memory/event-trace/T044.jsonl` in this worktree (hash-chained) records the backend-developer agent's runs and the Supervisor's own runs: the BEFORE capture (2026-12-10T11:30:37Z), the reruns of the verification command (13:46:25Z on `e791912`, 13:53:12Z on `5a8b5dc`, 13:57:55Z on `abf5dfd`) and two mutations. Two independent reviewer agents also ran the db suite (69/69 on `abf5dfd`).
