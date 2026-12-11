# decisions.md — Cold Tier: Architectural & Infrastructure Decisions

> **Rules**: Supervisor-only writes. Each entry: `### YYYY-MM-DD — Title`, then **Decision**, **Why**, and **Files** (cite paths — the diff-driven pass greps this file by changed file path).

## Architecture

### 2026-10-31 — GH Archive ingests whole UTC days, not hours
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision**: T004 (HUN-146) processes each completed UTC day (hours 0..23) in one pass and writes `repo_daily` once per day, replace semantics. An hourly scheduler call with no new completed day is a no-op.
**Why**: `distinct_actors` (unique actor ids per repo per day) cannot be summed across hourly runs; replace-upsert per day keeps it exact.
**Files**: `packages/connectors/src/gh-archive.ts`, `packages/db/src/`, `tasks/TASK_GUIDE_T004.md`

### 2026-10-31 — Worker job queue is an in-repo `jobs` table (T007)
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision**: `apps/worker` uses migration 004's `jobs` table (`UNIQUE (name, data_key)`), claimed with `FOR UPDATE SKIP LOCKED` under an advisory xact lock; no pg-boss. `score(D)` waits until 02:00 UTC and until every other job of date D is `ok`. Backoff 30s·2^n, `failed` after 5 attempts; stuck jobs reclaimed after 2h (gh_archive 6h). New jobs = an entry in `buildHandlers` + a cap in `buildCaps` (`apps/worker/src/handlers.ts`).
**Why**: debated (pg-boss vs own table); no new dependency, fits the plain-`pg` migration runner, "score after ingestion" is one claim rule.
**Update (T023)**: `completeJob`/`failJob`/`heartbeatJob` now take the claim (`id` + `attempts` token) and apply only while that token holds; the runner heartbeats `locked_at` every 60 s; `JobHandler.run` may return `"completed"` when it completed the job in its own transaction (`fetchHandler`).
**Files**: `packages/db/migrations/004_jobs.sql`, `packages/db/src/jobs.ts`, `apps/worker/src/handlers.ts`, `apps/worker/src/runner.ts`, `apps/worker/src/index.ts`

### 2026-10-31 — Tier rule readings for U1 and U8 (T009)
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision**: Medium "positive 30-day velocity for 4+ consecutive weeks" = at each of the last 4 weekly checkpoints, the 30 days ending there gained ≥ `tierConfig.medium.min30dStars` (default 1, the literal reading; owner to tune). Lowkey "2+ distinct contributors" = the largest daily `repo_daily.contributors` in 30 days (a lower bound). Score windows end at `min(date - 1, GH Archive cursor)`. `scoreDay` deletes and rewrites a whole date, so consensus (T015) and fake-star (T011) must run after it or inside it.
**Why**: owner questions U1/U8 are unanswered (auto mode); the literal reading with an exposed threshold is reversible.
**Files**: `packages/core/src/scoring.ts`, `packages/db/src/scores.ts`, `apps/worker/src/handlers.ts`

## Infrastructure

### 2026-10-31 — Requirements live in docs/SPEC.md + docs/ISSUES.md; AGENTS.md is merged
**Decision**: `docs/SPEC.md` and `docs/ISSUES.md` (from origin `b21072b`) are the requirements and stand in for `PRD.md`. `AGENTS.md` = repo project rules (top) + kit doctrine (below). Kit-only copy: `memory/backups/AGENTS.kit.md`. Board `Txxx` ↔ Linear `HUN-1xx` mapping is on `PROJECT_KANBAN.md`.
**Why**: the user asked to pull the latest and use it as the requirements; the remote AGENTS.md would otherwise have replaced the kit doctrine.
**Files**: `AGENTS.md`, `docs/SPEC.md`, `docs/ISSUES.md`, `PROJECT_SPEC.md`, `PROJECT_KANBAN.md`

### 2026-10-31 — Score job order: scoreDay → applyConsensus → applyFakeStarFlags (wave-4 merge)
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision (Supervisor, wave-4 merge):** the worker `score` handler runs `scoreDay`, then `applyConsensus` (Trending × consensus factor), then `applyFakeStarFlags` (flagged trending/lowkey × (1 − share)). Both later steps multiply the stored score, so the order does not change the result beyond 6-decimal rounding; consensus goes first because the fake-star step returns early when the GitHub connector has no token. Each is valid only right after `scoreDay`; a rerun starts from `scoreDay`.
**Files**: `apps/worker/src/handlers.ts`, `packages/db/src/consensus.ts`, `packages/db/src/fake-stars.ts`

### 2026-10-31 — Job queue stays on Postgres; BullMQ deferred (T023)
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision**: fix the stuck-job double run in the in-repo `jobs` queue with a run token (the `attempts` column; `completeJob`/`failJob`/`heartbeatJob` match `id` + `status='running'` + `attempts`) and a runner heartbeat on `locked_at`. No BullMQ, no Redis, no queue library now.
**Why**: user chose "small fix" (2026-10-31). BullMQ would add Redis (hosting, `noeviction`), split job state from Postgres data (no shared transaction), stays at-least-once anyway, and means rewriting runner, caps and the score dependency.
**Revisit when**: several worker hosts run at once and lost/double runs show in logs (`status: "lost"`), or Redis is in the stack for another reason. Then compare BullMQ with a Postgres library (Graphile Worker, pg-boss) before choosing.
**Files**: `packages/db/src/jobs.ts`, `apps/worker/src/runner.ts`, `apps/worker/src/handlers.ts`

### 2026-10-31 — Tracking strategy: GitHub API snapshots, idea groups, leaders (T024–T027)
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision**: star velocity comes from our own daily GitHub API snapshots of a tracked set (`tracked_repos`, `repo_snapshots`), not from GH Archive alone. Repos are grouped by idea (v1: normalised topics + stack tags; README similarity later); each group's top 1–2 are `leader` (daily snapshot), the rest `normal` (weekly), dead ones `parked` (only on request). A dashboard "Refresh now" button calls `POST /rescrape`, guarded by `ADMIN_TOKEN`. Discovery adds GitHub Search slices.
**Why**: GH Archive shrank ~55× since 2024 with no PushEvents (`memory/learnings.md`); the user asked to "pick 1 or 2 of repos in that field to track frequently, not all", others "Weekly + on request", trigger "Dashboard button", grouping "Topics now, README later" (2026-10-31).
**Files**: `docs/SPEC.md`, `packages/db/migrations/006_tracking.sql`, `packages/db/src/tracking.ts`, `packages/db/src/scores.ts`, `packages/db/src/candidates.ts`, `packages/connectors/src/github-api.ts`, `apps/worker/src/handlers.ts`, `apps/api/src/app.ts`

### 2026-10-31 — Re-scrape on request via ADMIN_TOKEN; dashboard must stay private until auth (T027)
**Status**: retired 2026-11-10 — the files below were deleted by T030 (v2 pivot); kept as v1 history, code in tag `v1-scraper`.
**Decision**: the API's only write route is `POST /rescrape` (`{repoId}` or `{groupKey}`), guarded by `Authorization: Bearer <ADMIN_TOKEN>` (constant-time); unset token → 404. It sets `next_due_at = now()` without changing `priority` and re-opens today's `snapshot` job only when `ok`/`failed` (keeps `attempts`, the T023 run token). The dashboard's "Refresh now" / "Refresh group now" buttons go through a Next.js server action that adds the token server-side; buttons hidden without `ADMIN_TOKEN`.
**Why**: user chose "Dashboard button" (2026-10-31); no accounts in v1, so the token keeps the button off the public API.
**Consequence**: the server action is a public POST of the dashboard, so anyone who can open the dashboard can queue refreshes (costs GitHub API points). Keep the dashboard private, or add login / a rate limit, before a public launch (T019 / HUN-159). `ADMIN_TOKEN` must be the same for the API and dashboard processes and never `NEXT_PUBLIC_`.
**Files**: `apps/api/src/app.ts`, `packages/db/src/tracking.ts`, `apps/dashboard/app/_components/rescrape-action.ts`, `apps/dashboard/lib/api.ts`, `AGENTS.md`

### 2026-11-10 — v2 pivot: Claude routine → idea files in git → hosted read-only MCP; scraping retired (T028–T031)
**Superseded in part (2026-11-10, v2.1):** ideas are no longer committed as files; the routine calls the MCP `submit_ideas` tool and the data lives in Postgres (see the v2.1 entry below). The routine → MCP direction and v1 retirement still stand.
**Decision**: ideas come only from a Claude scheduled routine that commits `ideas/<date>.json` to `main`. The committed files are the database (no Postgres): CI validates them (`pnpm ideas:check`), Railway redeploys `apps/mcp` on push, and the server loads them into memory at boot. Users query through three read-only MCP tools behind one shared bearer token. `list_ideas`/`search_ideas` return compact summaries; `get_idea` has signals. The v1 scraping stack (worker, connectors, scoring, v1 API and dashboard) is deleted, and can be recovered from tag `v1-scraper` (7cb17f9).
**Why**: user, 2026-11-10: "the idea data will comes from the claude schedule", chose commit-to-git, retire scrapers, MCP only first, Railway. Option C in `BRAINSTORMING_LOG.md` is the least code and has no public DB endpoint. A Debate (3 Advocates) chose deleting `apps/api`/`apps/dashboard`; another chose compact list results (T029). Both are auto decisions for the user to review.
**Revisit when**: a dashboard or v2 chat needs queries the in-memory index can't serve → add a loader from the same files into Postgres; readers grow beyond a few people → per-user tokens.
**Files**: `ideas/schema.json`, `packages/ideas/src/load.ts`, `apps/mcp/src/server.ts`, `apps/mcp/src/tools.ts`, `routines/daily-ideas.md`

### 2026-11-10 — v2.1: Postgres store behind the MCP; v2 "files are the database" superseded (T033–T036)
**Decision**: the routine calls an MCP `submit_ideas` write tool; the app validates, saves to Railway Postgres in one transaction and serves the dashboard and read tools from it. `packages/db` (T033) owns the schema and every query. Merge rule: one `INSERT … ON CONFLICT (id)` where the newer `date` replaces content (same date: later submission), an older `date` only widens `first_seen`/`last_seen`, and `updated_at` moves only on a real content change, so re-sending a submission changes nothing but the run log. `migrate` takes an advisory lock; search is a trigram index on a lower-cased `search_text`.
**Why**: the v2 security review found a routine that reads untrusted web pages and commits to `main` could change deployed code; the user chose "claude scan and push to the app mcp, the app will execute and save data, after that, show it in app dashboard" with Railway Postgres.
**Consequence**: the integration tests drop `ideas`, `runs`, `schema_migrations` on whatever `TEST_DATABASE_URL` names, so `assertLoopbackDatabaseUrl` makes them refuse any non-loopback host (3-Advocate Debate, no escape hatch). A temp schema per run was deferred.
**Revisit when**: the dashboard needs a read-only DB role, or tests need a remote disposable database (add an opt-in then).
**Files**: `packages/db/src/save.ts`, `packages/db/src/migrate.ts`, `packages/db/src/queries.ts`, `packages/db/src/util.ts`, `packages/db/migrations/001_ideas.sql`, `.github/workflows/ci.yml`

### 2026-11-10 — `/health` is `{ok}` only; no counts on the public route (T034)
**Decision**: unauthenticated `GET /health` returns exactly `{ok:true}` (200) after a `SELECT 1` with a 2 s timeout, or exactly `{ok:false}` (503); no idea or run counts, no error text, no token-gated variant. Chosen by the Supervisor after a 3-Advocate Debate (two Advocates would add the counts behind a bearer token; the one told to favour the smallest safe thing proposed none): the smaller undoable change wins. Amends T034's acceptance criterion 5.
**Why**: Railway's deploy gate needs only a status code (`railway.json`, `docs/deploy.md`: "no token needed"); the earlier "counts only" security verdicts covered static counts from git files, not live run totals and last-run time.
**Revisit when**: the owner wants a one-curl freshness check → add a bearer-gated details view (a token on `/health` or a status tool) as its own task.
**Files**: `apps/mcp/src/server.ts`, `apps/mcp/src/server.test.ts`, `tasks/TASK_GUIDE_T034.md`

### 2026-11-11 — Dashboard: stateless HMAC session cookie, one inline style under a CSP hash, filters after search (T035)
**Decision**: the dashboard (`/login`, `/logout`, `/`, `/ideas/:id`) lives in `apps/mcp` and answers only after `/health` and `/mcp`. The session is a stateless cookie `<expiry>.<HMAC-SHA256 keyed by DASHBOARD_TOKEN>` (HttpOnly, SameSite=Lax, 7 days, `Secure` behind HTTPS), never the token. Pages are server-rendered HTML with every value escaped by an `html` tagged template, one inline `<style>` generated from the Graphite Mint tokens, and a CSP that allows only that style by its hash. POST `/login` and `/logout` check `Sec-Fetch-Site` and `Origin`. Tag and date filters on a search are applied to the store's first 100 text matches.
**Why**: no per-user accounts and no JavaScript (guide scope); a stateless cookie needs no table or `packages/db` change, and rotating `DASHBOARD_TOKEN` invalidates every cookie. The search-then-filter limit comes from the store's `search`, which takes no filters, and `packages/db` was off limits.
**Revisit when**: logout must revoke a stolen cookie (needs a server-side session list), or filter hits beyond the first 100 text matches matter (add filters to `searchIdeas` in `packages/db`).
**Files**: `apps/mcp/src/dashboard.ts`, `apps/mcp/src/html.ts`, `apps/mcp/src/session.ts`, `apps/mcp/src/tokens-css.ts`, `apps/mcp/src/server.ts`, `tasks/TASK_GUIDE_T035.md`

### 2026-11-11 — Routine writes only through the connector; the write token stays out of the model's context (T036)
**Decision**: the daily routine sends ideas with one `submit_ideas` call and never touches the repository (no clone, edit, commit, push, files or `pnpm`). Its write token goes in a claude.ai custom connector header (`Authorization: Bearer <MCP_WRITE_TOKEN>`); the `.mcp.json` route that reads `IDEA_RADAR_WRITE_TOKEN` from the routine environment is only for a connector with no header field, with a caution. Git idea-file ingest (`readIdeaDir`/`loadIdeas`/`check`/`cli`, `ideas:check`, the CI step) is removed; `validateIdeaFile` stays and still validates every submission.
**Why**: the routine reads untrusted web pages, so it must not be able to push to `main` (the v2 risk) and should not hold a token its model can read. The write token only allows schema-valid idea rows, which the dashboard escapes.
**Revisit when**: the first real run shows the claude.ai connector menu or header behavior differs from `docs/deploy.md`, or tool results (`list_ideas`) are shown to carry injected text (extend the prompt's untrusted-content rule).
**Files**: `routines/daily-ideas.md`, `docs/deploy.md`, `railway.json`, `.github/workflows/ci.yml`, `packages/ideas/src/index.ts`, `scripts/repo-hygiene.test.ts`

### 2026-12-10 — No Railway for now: the server runs on the owner's machine (T031)
**Decision**: the live Railway deploy is deferred, not cancelled. The owner runs the built server (`node apps/mcp/dist/index.js`) on their own machine against a file-backed PGlite (`pglite-server --db="$HOME/.idea-radar/pgdata" --port=55433 --extensions=pg_trgm`) or any local Postgres, with the tokens in `~/.idea-radar/env` outside the repo. `railway.json`, the Railway steps and the routine steps in `docs/deploy.md` stay unchanged for the day the server is hosted. No code changed.
**Why**: owner, 2026-12-10: "no Railway for now, let it run on local for now".
**Consequence**: the daily cloud routine cannot reach `localhost` (a claude.ai connector needs a public `https` URL), so until the server is hosted ideas are sent from a local Claude Code session that holds `MCP_WRITE_TOKEN`. That session's model can read its own config, so the "write token stays out of the model's context" property of the T036 decision does not hold for a local run. The local data port is 55433 because the database tests drop `ideas` on whatever `TEST_DATABASE_URL` names (`test:server` uses 55432, memory only).
**Revisit when**: the owner wants the unattended daily run or a second reader (host on Railway or another host), or a tunnel is proposed (needs `https` and a security look first).
**Files**: `docs/deploy.md` (§ "Run locally"), `PROJECT_KANBAN.md` (T031 row, Blocked), `railway.json` (unchanged)

### 2026-12-10 — Skill quality score: one pure function, weights and thresholds only in `scoring.ts` (T045)
**Decision**: `@idea-radar/skillhub` exports `scoreSkill(candidate, now): number` in [0, 100], pure (the caller passes `now`), with one `WEIGHTS` block (stars 0.30, recency 0.30, license 0.20, description 0.10, name 0.10; a test asserts the sum is 1) and one `THRESHOLDS` block (stars cap 10,000 on a log10 scale; recency full at 30 days or less, zero at 365 or more, linear between, on `skillUpdatedAt`, else `pushedAt` when it is null or blank; description counts at 20–1024 trimmed characters; license permissive 1, other SPDX 0.5, none 0). `SkillCandidate` dates are ISO 8601 strings. `NOASSERTION` and `other` count as other SPDX. The score is an unrounded float.
**Why**: owner, 2026-12-08: "a quality score (weights kept in one place)"; FR-013. The weight values and the permissive list (MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, Unlicense, 0BSD, CC0-1.0, Zlib) are the agent's judgement, not the owner's numbers.
**Consequence**: tuning is a one-file edit, and the tests read the constants, so a changed threshold does not fail a test (only a broken sum or a broken rule does). `name`, `description`, license and dates are self-declared by a repository, so the score is a ranking aid, never a trust or safety signal (T048, T049). `scoreSkill` never throws for a candidate object of JSON values and any `now`; a null candidate throws, so the T046 scan must build an object per skill and guard each one. T044/T046 decide how the float is stored or rounded.
**Revisit when**: the owner tunes the weights; T049 needs the per-component values (export the five component functions, no new formula); the owner wants `NOASSERTION` to score 0; `WEIGHTS`/`THRESHOLDS` should be frozen at runtime (`Object.freeze`).
**Files**: `packages/skillhub/src/scoring.ts`, `packages/skillhub/src/types.ts`, `packages/skillhub/src/scoring.test.ts`
### 2026-12-10 — Skill hub data model: scan handle, value CHECKs, serial db tests (T044)
**Decision**: three choices, each made by a 3-Advocate Debate in auto mode (all Advocates agreed each time; the owner has not confirmed them). (1) `recordScan(pool)` starts a scan and returns the handle `{ id, startedAt }` (database clock); `upsertSkills(pool, skills, scan)` writes only `skills` rows in one transaction and stamps `first_seen`/`last_seen` from `scan.startedAt` (LEAST/GREATEST on conflict); every `skill_scans` write is `recordScan`'s, on the pool, outside the skills transaction. `skills` has no `scan_id` column. (2) `002_skills.sql` refuses bad numbers in the database: `skills_score_finite_check` (`score > '-Infinity' AND score < 'Infinity'`, which also refuses NaN), `skills_stars_check` (`stars >= 0`), `skills_repo_id_check` (`repo_id >= 0`); no 0..100 range, because the scale is `packages/skillhub`'s. (3) The db package's test files run one at a time (`--test-concurrency=1`) and share one drop list, `TEST_TABLES` in `util.ts`.
**Why**: (1) a failed batch rolls back, so a scan row written inside that transaction would be lost and `failed` could never be logged; a scan may save several batches (T046 `partial`: "rows so far saved"), and one shared start time is the only link between a scan and the skills it saw. (2) Postgres sorts NaN above every number, so a NaN score topped `listSkills`; a merged migration can never be edited. (3) `node --test` runs test files in parallel and both files drop and re-migrate the one test database; a schema per file was the larger change (see the 2026-11-10 v2.1 entry: a temp schema per run was deferred).
**Consequence**: `skill_scans.status` is NULL while a scan runs, and for good if the process dies. The manual rollback of 002 is the `-- Rollback:` line in its header; a test runs that exact line (up, down, up, `ideas` data kept). Open review notes for T046: `started_at` is stored in microseconds but the handle carries milliseconds, so on real Postgres `last_seen` can be just below its scan's `started_at` (compare with a millisecond truncation, or fix `recordScan`); a finish on an unknown scan id updates nothing and does not throw.
**Files**: `packages/db/migrations/002_skills.sql`, `packages/db/src/skills.ts`, `packages/db/src/skills.test.ts`, `packages/db/src/util.ts`, `packages/db/src/db.test.ts`, `packages/db/package.json`, `tasks/TASK_GUIDE_T044.md` (§ Questions Log)

### 2026-12-11 — Skill hub pull: deny list on the skill-relative path, check-all-then-write, re-pull only the same skill (T047)
- **Decision**: `pullSkill` reads and checks everything (repo id equals the row's `repo_id`, tree at the pinned commit, truncated tree refused, each blob's git SHA, caps 200 files / 1 MB / 5 MB, modes 100644/100755 only, symlinks and submodules refused, unsafe or case-duplicate names refused) before the first write, then writes into `skill-hub/pulled/.tmp-*` and renames into place. The AC 5 deny rule runs on the path relative to the skill folder, NFKC + lower-case folded: an entry with a `.claude` segment, a `skills` segment, or a `hooks` segment beside a `.claude` entry is skipped and listed (CLI output and `PROVENANCE.json` `skipped`). Stage 3 Debate, 3 Advocates (A: `skills/` on the target only ×2; B: also skip `skills` in the tree ×1); B chosen by the safer-option rule. A lone `hooks/` folder is copied (the owner may want the wider `PRD.md` FR-014 wording).
- A re-pull replaces the folder only when its `PROVENANCE.json` names the same `repo_id` and `path` (two skills with one slug cannot overwrite each other); it renames the old folder aside, the new one in, then removes the old one (two renames: Linux cannot rename onto a non-empty folder).
- Open for T049: a pulled folder can hold a fake bare git repository (`HEAD`, `config` with `core.fsmonitor`, `objects/`, `refs/`) that runs if someone runs git inside it.
- **Files**: `packages/skillhub/src/pull.ts`, `packages/skillhub/src/cli/pull.ts`, `skill-hub/pulled/README.md`

### 2026-12-10 — Skill hub scan: score clock floored to the UTC day; token only to api.github.com (T046)
- **Decision**: `runScan` floors `options.now()` to UTC midnight before `scoreSkill`, so a rerun on the same UTC day changes no `skills` value except `last_seen`; `score` moves at most once a day through T045's recency term. T046 AC 7 was amended to say so (Stage 4 Debate, 3 Advocates: floor in `runScan` / floor in the CLI only / exempt `score` in the AC; floor in `runScan` chosen).
- The GitHub client (`packages/skillhub/src/github.ts`) is the only network path: `redirect: "manual"`, every URL and `Location` must resolve to origin `https://api.github.com`, the token only in `Authorization`, errors redacted with no `cause`. YAML frontmatter: `yaml` 2.9.1, core schema, warnings refused, alias cap 10, only string `name`/`description` read.
- **Files**: `packages/skillhub/src/scan.ts`, `packages/skillhub/src/github.ts`, `packages/skillhub/src/cli/scan.ts`, `skill-hub/sources.json`

