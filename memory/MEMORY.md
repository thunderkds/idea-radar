# MEMORY.md — Hot-Tier Memory Index

> **Rules**: Supervisor-only writes. Max 42,000 characters — a ratchet: `/compact-memory` may lower
> it, never raise it to fit growth. One-line summaries + links to cold files.
> Each spawn prompt carries a slice of these lines (craft-spawn-prompt's memory_slice.py) and this
> path to read in full only when the slice falls short; the whole file is not pasted.
> Updated by the Supervisor — prompted by the PostToolUse hook on `git push` / `git merge` (diff-driven pass), or via the `/compact-memory` skill.

---

## Memory Architecture

- [decisions.md](decisions.md) — code + infra architectural decisions (the "why")
- [glossary.md](glossary.md) — canonical biz domain terms and core domain models
- [learnings.md](learnings.md) — specs/requirement clarifications, patterns, gotchas

---

## Index
- [Skill hub pull: relative-path deny list, check then write](decisions.md#2026-12-11--skill-hub-pull-deny-list-on-the-skill-relative-path-check-all-then-write-re-pull-only-the-same-skill-t047) — `.claude`/`skills`/`hooks`-beside-`.claude` skipped on the skill-relative path (NFKC fold); all checks before any write; temp + rename; re-pull only same `repo_id`+`path`
- [Pull gotchas: Debate window, Advocate count, pg_trgm](learnings.md#2026-12-11--skill-hub-pull-debate-window-report-wording-sub-agent-gate-attempt-t047) — first change via Edit/Write before a Debate; name each Advocate once; test PGlite needs `--extensions=pg_trgm`; sub-agent tried a hooksPath bypass
- [Skill hub scan: UTC-day score clock, api.github.com only](decisions.md#2026-12-10--skill-hub-scan-score-clock-floored-to-the-utc-day-token-only-to-apigithubcom-t046) — `runScan` floors `now` to UTC midnight (AC 7 amended); manual redirects, origin check, token only in Authorization; core-schema YAML
- [Scan gotchas: Debate prompt prefix, v1 tag, clock tests](learnings.md#2026-12-10--skill-hub-scan-debate-trace-format-missing-v1-tag-review-fix-gotchas-t046) — Advocate prompt must start `Using the repo, answer alone:`; `v1-scraper` tag absent (use `f4570a0^`); test idempotency with two clocks; `Number(null)` is 0
- [Skill score: weights only in `scoring.ts`](decisions.md#2026-12-10--skill-quality-score-one-pure-function-weights-and-thresholds-only-in-scoringts-t045) — `scoreSkill(candidate, now)` 0–100, weights 0.30/0.30/0.20/0.10/0.10; ranking aid, not a trust signal; null candidate throws
- [Worktree task gotchas: board, verify, score](learnings.md#2026-12-10--a-task-run-from-a-linked-worktree-outside-the-repo-board-verify-score-and-report-gotchas-t045) — board on main only; `--start` runs from main; only `TASK_REVIEW` may change after verify; verifier cannot read the worktree
- [Skill hub data model: scan handle, value CHECKs, serial db tests](decisions.md#2026-12-10--skill-hub-data-model-scan-handle-value-checks-serial-db-tests-t044) — `recordScan` returns `{ id, startedAt }`; `upsertSkills` writes only `skills`; 3 CHECKs in `002_skills.sql`; `TEST_TABLES` + `--test-concurrency=1`
- [Skill hub data model: PGlite blind spots, kit gotchas](learnings.md#2026-12-10--skill-hub-data-model-pglite-blind-spots-test-and-kit-gotchas-t044) — PGlite: no interleaving, ms clock, index order hides a missing sort key; `typeof` before `Math.trunc`; board and `--start` on the main checkout
- [No Railway for now: local run](decisions.md#2026-12-10--no-railway-for-now-the-server-runs-on-the-owners-machine-t031) — owner defers the Railway deploy; built server + file PGlite on 55433, tokens in `~/.idea-radar/env`; cloud routine cannot reach localhost
- [Dashboard UX: layout, test and live-check gotchas](learnings.md#2026-11-11--dashboard-ux-redesign-layout-decisions-test-and-live-check-gotchas-t039) — bucket = first tag; no `white-space` in PAGE_CSS; click stretched cards by coordinates; `pkill -f` kills your own shell
- [CI dry run via draft PR; v2.1 green on Postgres 16](learnings.md#2026-11-11--first-real-ci-run-of-v21-dry-run-through-a-draft-pr-t033-t036) — ci.yml triggers only on main push and PRs; PR #1 131/131 on a real Postgres 16, 0 skipped
- [Routine writes only via connector](decisions.md#2026-11-11--routine-writes-only-through-the-connector-the-write-token-stays-out-of-the-models-context-t036) — one `submit_ideas` call, no repo access; write token in connector header, not env; git ingest removed
- [T036 docs/prompt gotchas, v2.1 close-out](learnings.md#2026-11-11--routine-ingest-over-mcp-docs-and-prompt-gotchas-v21-close-out-t036) — watchPatterns needs /packages/db/**; `.env.example` denied even to git grep; user merges when the hook verify row is missing
- [Dashboard: stateless HMAC cookie, CSP style hash](decisions.md#2026-11-11--dashboard-stateless-hmac-session-cookie-one-inline-style-under-a-csp-hash-filters-after-search-t035) — cookie = expiry.HMAC(DASHBOARD_TOKEN), CSRF via Origin/Sec-Fetch-Site; filters apply to first 100 search hits
- [Routine prompt cost/depth, GitHub pages, merge gate (T037-T038)](learnings.md#2026-11-11--routine-prompt-cost-and-depth-github-pages-as-the-source-merge-gate-behaviour-t037-t038) — rows in search-page script JSON; repo page ≈5k tokens; `raw/` 302s to another host; gate reads main's board; shared main checkout
- [Cleanup: PORT default, schema wording, worktree sweep (T040)](learnings.md#2026-11-11--cleanup-port-wording-idea-file-wording-worktree-sweep-t040) — `listening on port N` log line; schema title/description read by nothing; tool text still says idea file
- [Dashboard CSP/CSRF/verify gotchas](learnings.md#2026-11-11--dashboard-on-the-mcp-server-csp-csrf-and-verification-gotchas-t035) — CSP hash covers exact style text; no-referrer gives Origin null; check pages live in a real browser
- [v2.1: Postgres store behind the MCP](decisions.md#2026-11-10--v21-postgres-store-behind-the-mcp-v2-files-are-the-database-superseded-t033t036) — routine → `submit_ideas` → Railway Postgres; merge rule newer-date-wins; tests refuse non-loopback DB; supersedes v2 files-as-DB
- [`/health` is {ok} only](decisions.md#2026-11-10--health-is-ok-only-no-counts-on-the-public-route-t034) — public route returns {ok} after SELECT 1 (2 s); counts not public; 3-Advocate Debate; amends T034 AC5
- [MCP write tool gotchas](learnings.md#2026-11-10--mcp-write-tool-on-postgres-sdk-validator-and-agent-gotchas-t034) — SDK isError for unregistered tool; loose zod for submit_ideas; pool has no connect timeout; resume stalled agent; .env.example blocked
- [Auto-mode gates (Gate 5, Debate, [admin] merge)](learnings.md#2026-11-10--auto-mode-gates-that-bit-t033-gate-5-debate-admin-merge) — `pnpm test` only counts; High risk needs a 3-Advocate Debate; name the task + commit the verify row; `main` push stays the user's
- [Railway + routine facts](learnings.md#2026-11-10--railway-watch-patterns-routines-are-now-scheduled-tasks-t031) — leading-slash watchPatterns, start with node dist, routines push where the prompt says (toggle not in docs)
- [v2 pivot: routine → idea files → MCP](decisions.md#2026-11-10--v2-pivot-claude-routine--idea-files-in-git--hosted-read-only-mcp-scraping-retired-t028t031) — files are the DB, CI checks, Railway redeploys apps/mcp; v1 in tag v1-scraper
- [Tracking strategy: snapshots, idea groups, leaders](decisions.md#2026-10-31--tracking-strategy-github-api-snapshots-idea-groups-leaders-t024t027) — GH Archive shrank ~55×; star velocity from daily GitHub API snapshots; 1–2 leaders per idea group daily, rest weekly, parked on request (v1, retired)
- [Re-scrape via ADMIN_TOKEN; keep dashboard private](decisions.md#2026-10-31--re-scrape-on-request-via-admin_token-dashboard-must-stay-private-until-auth-t027) — only write route `POST /rescrape`; the dashboard server action is public, so no public launch before login/rate limit (v1, retired)
- [Job queue: Postgres + run token, BullMQ deferred](decisions.md#2026-10-31--job-queue-stays-on-postgres-bullmq-deferred-t023) — T023 fencing by `attempts` + heartbeat; revisit BullMQ only on multi-host lost runs (v1, retired)

<!-- Format: - [Title](cold-file.md#section) — one-line summary.
     Target ≤150 chars/entry. Advisory: reported by the size test, never enforced.
     The enforced gate is the 42,000-character whole-file budget above. -->
- [GH Archive day-at-a-time](decisions.md#2026-10-31--gh-archive-ingests-whole-utc-days-not-hours) — T004 writes repo_daily once per completed UTC day (exact distinct_actors) (v1, retired)
- [Requirements + merged AGENTS.md](decisions.md#2026-10-31--requirements-live-in-docsspecmd--docsissuesmd-agentsmd-is-merged) — docs/SPEC.md + docs/ISSUES.md are the PRD; Txxx↔HUN map on the board
- [Codebase Map](codebase-map.md) — structural snapshot: directory tree, entry points, blast-radius hotspots. Refresh via /map-codebase.
- [Kit gotchas, parallel wave](learnings.md#2026-10-31--kit-gotchas-found-running-wave-1-in-parallel) — own worktrees from a base branch; bare test cmd for Gate 5; unscoped review skill names; no `<x>` in reports
- [Worker job queue](decisions.md#2026-10-31--worker-job-queue-is-an-in-repo-jobs-table-t007) — jobs table + SKIP LOCKED; score(D) after all D jobs ok; add jobs in buildHandlers/buildCaps (v1, retired)
- [OSS Insight empty](learnings.md#2026-10-31--oss-insight-api-returns-no-data) — API returns rows [] / unavailable since 2026-03; connector silently ok (T012 must fail loudly) (v1, retired)
