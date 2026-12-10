# TASK_GUIDE — T046: Skill hub scan — GitHub skill source and `pnpm skillhub:scan`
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

Also read `PRD.md` (FR-011, FR-012, NFR-006), `BRAINSTORMING_LOG.md` (Addendum 2026-12-08 — Skill hub), T044's `packages/db/src/skills.ts`, T045's `packages/skillhub/src/scoring.ts`. For prior art on GitHub rate limits, read the v1 connector at tag `v1-scraper`: `git show v1-scraper:packages/connectors/src/github-api.ts` (read only; do not restore v1 code).

---

## Requirement (Pillar 1 — Adapt the requirement)

Owner (2026-12-08): "Scan a configurable list of online skill sources (for example public GitHub repos or registries of Claude Code / agent skills) for skills, following this repo's connector and rate-limit rules." "Respect rate limits and robots/ToS. No secrets in requests or code; tokens come from env." Owner choices: scan is a CLI command; sources are GitHub only.

**Restated intent**:
> `pnpm skillhub:scan` reads `skill-hub/sources.json`, finds every folder with a `SKILL.md` in the listed GitHub repositories and topic searches through the GitHub REST API, scores each skill with `scoreSkill`, and saves them with `upsertSkills`, staying under GitHub's limits and never running fetched content.

**Out of scope**:
- Any non-GitHub registry or HTML scraping (owner choice: GitHub only).
- Downloading whole skill folders (T047 does that at pull time; scan reads only `SKILL.md`).
- A scheduled/cron setup (the owner runs it; a Railway cron is a later deploy note).
- Content risk flags (T049).

**Requirement Refs**:
- FR-011: sources config; GitHub REST API only
- FR-012: scan, fields, rate limits, scan log
- NFR-006: untrusted content, token from env sent only to `api.github.com`, generic User-Agent

### Requirement Fidelity Gate (sign off BEFORE implementation)

- [x] Restated intent confirmed to match the user's request — Supervisor, 2026-12-08 (owner chose CLI + GitHub only)
- [x] Domain terms align with `PROJECT_SPEC.md` glossary (skill, skill source, pinned commit)
- [x] Every Acceptance Criterion below traces to a line in the Requirement
- [x] All Requirement Refs exist in `PRD.md` and are fully covered

---

## Dependencies & Reachability

**Depends on**: T044, T045

**Dependency notes**: T044 — `upsertSkills`, `recordScan` and migration 002; T045 — `@idea-radar/skillhub` package, `SkillCandidate`, `scoreSkill`

**Entry point**: `skillhub:scan` (root `package.json` script)

---

## Acceptance Criteria

| # | Criterion (testable) | Traces to requirement |
|---|----------------------|-----------------------|
| 1 | `skill-hub/sources.json` holds a list of entries `{ id, kind: "repo", repo: "owner/name" }` or `{ id, kind: "topic", topic, maxRepos }` (maxRepos ≤ 50); it ships with `anthropics/skills` and topics `claude-skills`, `agent-skills`. The config is validated at start: an unknown kind, a bad repo name or a duplicate id stops the scan with a clear error before any request | FR-011 |
| 2 | For a repo entry the scan calls `GET /repos/{owner}/{repo}` (repo_id, full_name, stars, pushed_at, license.spdx_id, default branch), resolves the default-branch HEAD SHA (the pinned commit), lists the tree at that SHA (`recursive=1`), and treats each folder holding a file named exactly `SKILL.md` as a skill. A truncated tree is logged and the scan status is `partial` | FR-012 |
| 3 | For each skill it fetches `SKILL.md` at the pinned SHA (max 64 KB; larger → skipped and logged), parses YAML frontmatter `name` and `description` with a safe parser (no custom tags, no code execution), and gets the last commit touching the folder (`GET /repos/{o}/{r}/commits?path=&per_page=1`) | FR-012 |
| 4 | Topic entries use `GET /search/repositories?q=topic:<t>` sorted by stars, capped at `maxRepos`, then each repo goes through AC 2–3 | FR-011 |
| 5 | Rate limits: a central limiter keeps ≤ 10 concurrent requests, ≤ 30 Search calls per minute, reads `x-ratelimit-remaining`/`reset`, waits on `retry-after` / secondary-limit 403/429 with backoff, and stops the scan cleanly (status `partial`, rows so far saved) when the hourly budget would drop below a reserve | FR-012, NFR-006 |
| 6 | Auth: `GITHUB_TOKEN` is read from env only; without it the scan exits non-zero with a message naming the variable. The token goes only in the `Authorization` header of requests to `https://api.github.com`; a test asserts no request goes to any other host and the token never appears in logs or errors. User-Agent is a generic `idea-radar-skillhub` | NFR-006 |
| 7 | Each skill is scored with `scoreSkill` and the batch saved with `upsertSkills`; `recordScan` logs start/finish, status and count. Re-running a scan on the same UTC day with no upstream change changes no row except `last_seen`: `runScan` floors its clock to UTC midnight, so `score` changes at most once per UTC day, through T045's recency term (amended 2026-12-10, Stage 4 Debate) | FR-012 |
| 8 | Fetched text is data: nothing from a repo is executed, `eval`ed, imported or written to disk by the scan | NFR-006 |
| 9 | Tests use a fake `fetch` (no network): repo entry, topic entry, nested and root `SKILL.md`, oversize `SKILL.md`, bad frontmatter (skill kept with name = folder name, description empty), 403 secondary limit then success, budget stop → `partial`, missing token, foreign-host guard | all |
| 10 | README "Environment" lists `GITHUB_TOKEN` (fine-grained, public read-only, no scopes) and "Develop" lists `pnpm skillhub:scan`. The `.env.example` line is reported in the review file for the user to add (deny rule) | NFR-006 |

---

## Evaluation & Acceptance (How we know the agent worked correctly)

### Success Criteria (observable, pass/fail)

| # | Given (input/state) | Expect (output/behavior) | How it's checked |
|---|---------------------|--------------------------|------------------|
| 1 | Fake GitHub with one repo holding `a/SKILL.md` and `b/SKILL.md` | two skills saved with pinned SHA, license, stars, score | automated test |
| 2 | Fake returns 403 secondary limit once | waits, retries, succeeds | automated test |
| 3 | `GITHUB_TOKEN` unset | exit code ≠ 0, message names `GITHUB_TOKEN`, zero requests | automated test |
| 4 | Real run with a token against `anthropics/skills` only | skills listed in the DB with real SHAs | verify run (needs a token; `blocked` without one) |

### Verification Command (exact, runnable)

```bash
pnpm --filter @idea-radar/skillhub test
pnpm typecheck && pnpm lint && pnpm test
# live (needs GITHUB_TOKEN and DATABASE_URL): pnpm skillhub:scan
```

### Evidence (filled by reviewer at Stage 4/5)

> **Moved.** Filled by the reviewer at Stage 4/5 in `tasks/TASK_REVIEW_T046.md`.

---

## Demonstration

> **Moved.** See `tasks/TASK_REVIEW_T046.md`.

---

## Approach

**Pattern reference**: v1 `git show v1-scraper:packages/connectors/src/github-api.ts` — header-driven rate-limit handling; `packages/db/src/save.ts` — batch save.

**Vital slice**: repo entries end to end (config → tree → `SKILL.md` → score → save) with the limiter.
**Cut list**: GitHub code search for `filename:SKILL.md` (tight limits; topics + listed repos cover the first version); GraphQL; ETag caching; scanning non-default branches; cron config.

Put the HTTP client in `packages/skillhub/src/github.ts` with an injectable `fetch`, the scan in `scan.ts`, the CLI in `src/cli/scan.ts`; root script `skillhub:scan`. Use `yaml` (or an equally safe parser) with the core schema; add it as a pinned dependency.

---

## Edge Case Checklist

- [ ] `SKILL.md` case: only the exact name counts (`skill.md` ignored, logged once)
- [ ] Archived or disabled repos: skip and log
- [ ] Forks of a listed repo found via topic: kept, keyed by their own `repo_id`
- [ ] Repo renamed between scans: same `repo_id`, name updated (T044 AC 2)
- [ ] Empty repo / 409 on tree: skip, log, scan continues
- [ ] Frontmatter `description` over 1024 chars: truncated for storage, not rejected
- [ ] Non-UTF-8 bytes in `SKILL.md`: replaced, not crashing
- [ ] Pin-test pre-flight: `scripts/repo-hygiene.test.ts` (package scripts, CI) — run it
- [ ] Stale references: README "Environment" says which tokens exist — add `GITHUB_TOKEN`

---

## Files to Change (Predicted)

| File | Change |
|------|--------|
| `skill-hub/sources.json` | new: default sources |
| `packages/skillhub/src/github.ts`, `github.test.ts` | new: client + limiter |
| `packages/skillhub/src/sources.ts`, `sources.test.ts` | new: config load + validate |
| `packages/skillhub/src/scan.ts`, `scan.test.ts` | new: scan flow |
| `packages/skillhub/src/cli/scan.ts` | new: CLI entry |
| `packages/skillhub/package.json`, root `package.json` | `skillhub:scan` script, `yaml` + `@idea-radar/db` deps |
| `README.md` | env + develop lines |
| Pre-existing pin tests | `scripts/repo-hygiene.test.ts`: run; repoint only if it pins root scripts |

## Files Must NOT Touch

| File | Reason |
|------|--------|
| `.claude/settings*.json`, `.claude/hooks/` | owner rule |
| `skills/`, `.claude/skills` | kit skill folder |
| `.env.example` | deny rule; report the line for the user |
| `apps/mcp/**` | the hosted service holds no `GITHUB_TOKEN` |

---

## Test Plan

Tests first with a fake `fetch` (red), then the code. Full suite with the PGlite server (0 skipped). Live check in verify needs `GITHUB_TOKEN`; if absent, verify reports `blocked` and the board says so (as T025 did).

---

## Completion Checklist

- [ ] Implementation done
- [ ] Self-review: `Skill({ skill: "code-review" })` run
- [ ] Security review: `Skill({ skill: "security-review" })` run (Risk High)
- [ ] Lint passes
- [ ] Tests written AND pass — output pasted into `tasks/TASK_REVIEW_T046.md` (Hard-Stop Gate 5)
- [ ] Auto verify run passes
- [ ] Supervisor notified: task ready for Stage 4 review
