# TASK_REVIEW — T046: Skill hub scan — GitHub skill source and `pnpm skillhub:scan`

> Sibling of `tasks/TASK_GUIDE_T046.md`. Everything here is **filled by the reviewer at Stage
> 4/5** — it is deliberately NOT in the guide, because the implementing agent re-reads the guide on
> every turn and never fills these two sections.
>
> Consumers resolve each section **guide first, this file second** (`.claude/hooks/lib/guide_sections.py`):
> a legacy guide that still carries these sections inline keeps working unchanged, and a stray
> review file can never override an inline section.

---

<!-- Optional: the final report, only for a task run in auto mode (the user's `[auto]` or `[admin]` tag; with `[admin]`, the `Not done:` line names `merge (admin: after the auto verify pass)`,
`docs/claude-md/tracks.md` `## Auto mode`). To use it, copy the block below out of this comment, to this
place, and replace every <...>. Keep `Mode: auto` as its first line, exactly as written: T182's hook reads
it. Write it to this file before the run ends; the chat message is a copy, not the report. The same
block is the Supervisor's final chat message. It is not the `delivery-report` page and not
Evidence. A taste decision (what the user wants) also ends with the flag. Write `DEBATED` only when ≥2
Advocate `Agent` calls ran for that question, naming each Advocate's option. A decision with no Advocates is
labelled `RULE`, `FACT` or `SAFER OPTION`, never `DEBATED`. A decision flagged `⚠ decided for you` is a choice, and is never labelled `FACT`. A
safety action a rule requires (for example the backup before a delete) is `RULE` without the flag.
At Risk Medium or High, a `RULE:` counts only when it names a written rule (`path:line`,
`path § <heading>`, or `docs/claude-md/tracks.md` `### <section>`), and a `FACT:` needs a Citation
(`path:line "quoted text"`); without one it is a choice and must be `DEBATED`. Good: `2. backed up the CSV
— RULE: `docs/claude-md/tracks.md` `### Stops that stay``. Bad: `1. kept recurring.csv — RULE: Surgical Changes`.
`Memory:` records the diff-driven memory pass you run before you stop: each entry written, or `nothing new`.
After an auto verify pass the hook, never you, adds `Closed: row moved to Done <date> — …` and moves the row,
or adds `Paused: done not moved — <reason>`. It moves the row only when this block holds `Mode: auto`, a
numbered decision, `Checks:`, `Memory:`, the `Not done:` auto verify slot with its result, and `Not done:`
naming the merge — no `<...>` left (`docs/claude-md/tracks.md` `### Auto close-out`).

## Auto decisions

Mode: auto
1. <what was decided> — RULE: <the rule>
2. <what was decided> — FACT: <path>:<line> "<quoted text>"
3. <what was decided> — DEBATED: <option> (Advocate 1: <its proposal>; Advocate 2: <its proposal>) ⚠ decided for you — please review
4. <what was decided> — SAFER OPTION: <why> ⚠ decided for you — please review
Paused: <only when a stop that stays paused the task: which one, and why>
Checks: tests `<command>` — <result>; reviews <skill — result>; real run `<command>` — printed `<what it printed>` (auto-checked, not /verify)
Memory: <each entry the memory pass wrote, as `file — entry` | nothing new>
Not done: merge (yours); <auto verify: running (T182) | auto verify: <result> | /verify (yours)>

-->

## Auto decisions

Mode: auto
1. AC 7 vs time-decaying score (code-review P1, R-T046-k7q2): `runScan` floors `options.now()` to UTC midnight, a test proves two same-day runs save the same `score`, and AC 7 is reworded to "same UTC day" — DEBATED: floor the clock to the UTC day (Advocate 1: floor inside `runScan` plus a same-day test and decision note; Advocate 2: no code change, reword AC 7 to exempt `score` as a derived time-decaying value; Advocate 3: floor in the CLI only and reword AC 7) ⚠ decided for you — please review

Checks: tests `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` (own PGlite, `TEST_DATABASE_URL` set) — ideas 13, db 69, skillhub 120, mcp 108, scripts 16 pass, 0 fail, 0 skipped; reviews code-review — R-T046-k7q2 on a1e563a (P1×1, P2×1, P3×1 fixed in 9313468), fresh R-T046-K7Q2 on 48bc249: no P0/P1/P2, P3×2 open; security-review — no findings on main...48bc249; real run `env -u GITHUB_TOKEN pnpm skillhub:scan` — printed `skillhub:scan: GITHUB_TOKEN is not set…` exit 1 (auto-checked, not /verify); live scan with a token not run (no `GITHUB_TOKEN` in this session)
Memory: memory/decisions.md — Skill hub scan: score clock floored to the UTC day; token only to api.github.com (T046); memory/learnings.md — Skill hub scan: Debate trace format, missing v1 tag, review-fix gotchas (T046); memory/MEMORY.md — two index lines
Not done: merge (yours); push (yours); auto verify: ☑ pass (session 60d525e5-2601-4a17-a34b-b4ead685363e, commit 5861b6fc6387f5611430f9d6aef63119dfe846b2, log .claude/verify-runs/T046-5861b6fc6387.log); live scan against `anthropics/skills` needs `GITHUB_TOKEN` (yours); `.env.example` line `GITHUB_TOKEN=` (deny rule, yours); companion-setup: nothing installed, offer not asked — yours to choose (/companion-setup); open P3×2 (stale `clean` doc comment `scan.ts:41`; reset header 0/past `github.ts:215`) and T044 P2 (µs vs ms) carried
Paused: done not moved — Gate 5: no test run in memory/event-trace/T046.jsonl

## Evidence

| Check | Result | Notes / output snippet |
|-------|--------|------------------------|
| **New test(s) cover Acceptance Criteria (file paths pasted)** | ☑ pass | `packages/skillhub/src/sources.test.ts` (AC 1), `packages/skillhub/src/github.test.ts` (AC 5, 6: limiter, retry, budget, host guard, redaction), `packages/skillhub/src/scan.test.ts` (AC 2, 3, 4, 7, 8, 9: repo and topic entries, root and nested `SKILL.md`, `skill.md` ignored, oversize, bad frontmatter, 403 secondary then success, budget stop to `partial`, truncated tree, archived/empty/missing repos, 401, `runScan` store flow, identical rows on a re-scan), `packages/skillhub/src/cli/scan.test.ts` (AC 6: missing `GITHUB_TOKEN`, zero requests). Helper (not a test): `packages/skillhub/src/fake-github.ts`. Stage 4 fix round (commit `9313468`): three tests written first and run red against `10d3d3a` code (`ℹ tests 120 ℹ pass 117 ℹ fail 3`): `two scans on the same UTC day, at 00:05 and 23:55, save the same score ...` (`runScan`, AC 7), `a remaining header with no reset header still arms the reserve stop` (`github.test.ts`), `log lines drop control characters from repository text ...` (now also U+202E, a format character, and the hostile name must reach the log); then green after the fix, full suite on PGlite: ideas 13, db 69, skillhub 120, mcp 108, scripts 16, all pass, 0 skipped; typecheck, lint, format:check clean. Original: tests were written first; the first run failed with `ERR_MODULE_NOT_FOUND ... github.js` / `scan.js`. |
| Verification command run | ☑ pass | Agent, 2026-12-10, branch `t046-skillhub-scan`, PGlite on a free port with `TEST_DATABASE_URL` set. `pnpm typecheck` → `packages/skillhub typecheck: Done`, `apps/mcp typecheck: Done`; `pnpm lint` → `apps/mcp lint: Done`; `pnpm format:check` → `All matched files use Prettier code style!`; `pnpm test` → `packages/ideas test: ℹ tests 13 ℹ pass 13 ℹ fail 0 ℹ skipped 0`, `packages/db test: ℹ tests 69 ℹ pass 69 ℹ fail 0 ℹ skipped 0`, `packages/skillhub test: ℹ tests 120 ℹ pass 120 ℹ fail 0 ℹ skipped 0` (before the task: 22; 118 at a1e563a), `apps/mcp test: ℹ tests 108 ℹ pass 108 ℹ fail 0 ℹ skipped 0`, scripts (includes `scripts/repo-hygiene.test.ts`) `ℹ tests 16 ℹ pass 16 ℹ fail 0 ℹ skipped 0`. Extra, not committed: a script ran `runScan` twice against the PGlite database with the fake GitHub; the rows `skills` held 2 and 2, and the only column that changed on the second scan was `last_seen`; `skill_scans` held two rows, both `ok`, `skill_count 2`, finished. Not run: a live scan with a real `GITHUB_TOKEN` (no token in this session). |
| Negative cases hold | ☑ pass | Tests written first: first run `ERR_MODULE_NOT_FOUND` (github.js, scan.js); 8 mutations each turned exactly one test red (listed below); fix round red run on 10d3d3a: `ℹ tests 120 ℹ pass 117 ℹ fail 3` (same-UTC-day score, missing reset header, Cf in logs), then 120/120 |
| verify | ☑ pass | auto-run by hook, session 60d525e5-2601-4a17-a34b-b4ead685363e, commit 5861b6fc6387f5611430f9d6aef63119dfe846b2, log .claude/verify-runs/T046-5861b6fc6387.log — pass; done not moved: Gate 5: no test run in memory/event-trace/T046.jsonl |
| Review scope bounded to the change's blast radius (affected set, not whole repo) | ☑ pass | `git diff main...48bc249` (skillhub src, cli, tests, sources.json, package.json, lockfile, README) plus callees `packages/db/src/skills.ts` (upsertSkills, recordScan) and `packages/skillhub/src/scoring.ts`; `apps/mcp`, dashboard and other db code skipped (not touched or called) |
| Full smoke suite still green (no regression) | ☑ pass | `pnpm test` on 48bc249 with own PGlite: ideas 13, db 69, skillhub 120, mcp 108, scripts 16 (incl. `scripts/repo-hygiene.test.ts`) — all pass, 0 skipped |
| **Companion score (easy-verifier)** | ☑ N/A | not run: easy-verifier cannot read a worktree under `~/.easy-brain/worktrees/` (memory/learnings.md, T045) |
| **UI: Visual regression (diff or verdict pasted)** | ☑ N/A | no UI change (CLI and library only) |
| **UI: Design-system compliance (tokens/colors/typography verified)** | ☑ N/A | no UI change |
| **UI: Responsiveness at target viewports** | ☑ N/A | no UI change |

---

## Demonstration

> Anchors what this task delivered to an observable before/after pair. BEFORE has no `N/A` path:
> if the task changes executable code, BEFORE is a pasted, timestamped terminal capture taken
> **before any implementation commit exists**; if it does not (docs, templates, skill-instruction
> text), BEFORE is the **verbatim prior content** of what changed — a quoted excerpt, not a command.

**BEFORE** (captured 2026-12-10T16:01:07Z, branch `t046-skillhub-scan` at `f82cb5e`, before any implementation commit):

```
$ date -u; pnpm skillhub:scan
Thu Dec 10 04:01:07 PM UTC 2026
undefined
 ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL  Command "skillhub:scan" not found
$ ls skill-hub
"skill-hub": No such file or directory (os error 2)
$ ls packages/skillhub/src
index.ts  scoring.test.ts  scoring.ts  types.ts
$ pnpm --filter @idea-radar/skillhub test
ℹ tests 22
ℹ pass 22
ℹ fail 0
ℹ skipped 0
```

**AFTER** (agent, 2026-12-10, commit `8b90afd`):

```
$ env -u GITHUB_TOKEN pnpm skillhub:scan
skillhub:scan: GITHUB_TOKEN is not set. Create a fine-grained token (public repositories, read-only, no scopes) and export it.
exit=1
$ pnpm --filter @idea-radar/skillhub test
ℹ tests 118
ℹ pass 118
ℹ fail 0
ℹ skipped 0
```

**DELTA**: [one sentence — what a user can now do that they could not before]

**WITNESS**: [who ran it and when — derived from `memory/event-trace/Txxx.jsonl`, never the
implementing agent alone]

---

## Notes (implementing agent)

**For the user, add this line to `.env.example` (the deny rule keeps the agent out of that file):**

```
# Only for `pnpm skillhub:scan` on your machine; never set on the Railway service. Fine-grained token: public repositories, read-only, no scopes.
GITHUB_TOKEN=
```

- Negative cases (mutation, each run red then restored with `git checkout`): host guard origin check removed → `a redirect inside api.github.com is followed; one to another host is refused ...` fails; `redact` removed → `an error never carries the token ...`; exact-name check removed → `only the exact name SKILL.md counts ...`; YAML warnings check removed → `YAML is data: custom tags ...`; concurrency 10 → 11 → `at most 10 requests are in flight`; Search 30 → 31 → `at most 30 Search calls ...`; 64 KB check removed → `SKILL.md over 64 KB ...`; token check made lenient in the CLI → `without GITHUB_TOKEN: exit 1 ...`.
- The T044 P2 note (`skill_scans.started_at` microseconds, `last_seen` milliseconds): the scan never asks "which skills did this scan see" and `packages/db` is unchanged.
- The `v1-scraper` tag is not in this clone. The v1 connector was read read-only from `f4570a0^:packages/connectors/src/github-api.ts` (the commit before T030 removed it).
- Cut list kept: code search for `filename:SKILL.md`, GraphQL, ETag caching, non-default branches, cron, running `migrate` from the CLI (the server migrates at boot; the README line says so).
