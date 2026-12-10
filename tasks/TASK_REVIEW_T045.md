# TASK_REVIEW — T045: Skill hub package and quality score (weights in one file)

> Sibling of `tasks/TASK_GUIDE_T045.md`. Everything here is **filled by the reviewer at Stage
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

## Evidence

| Check | Result | Notes / output snippet |
|-------|--------|------------------------|
| **New test(s) cover Acceptance Criteria (file paths pasted)** | ☑ pass | `packages/skillhub/src/scoring.test.ts` (new, 22 tests): weights sum to 1 (AC3), A beats B, best 100 / worst 0, pure and clock-free (AC4), stars log scale and cap, recency 30/365 days, `skillUpdatedAt` else `pushedAt`, license tiers with `NOASSERTION`/`other`, description 20–1024, name, boundary inputs incl. NaN stars, future date, invalid or non-Date `now` (AC5), no weight or threshold declared outside `scoring.ts` (AC6). Red first: `Error [ERR_MODULE_NOT_FOUND] … scoring.js` / `ℹ tests 1  ℹ pass 0  ℹ fail 1` before `scoring.ts` existed. Reviewer's run on `af26a53`: `ℹ tests 22` / `ℹ pass 22` / `ℹ fail 0` / `ℹ skipped 0`. |
| Verification command run | ☑ pass | Run by the reviewer (qa-expert, fresh context) on `af26a53` with its own in-memory PGlite (port 55448, stopped by PID): `TEST_DATABASE_URL=… pnpm install --frozen-lockfile && pnpm lint && pnpm typecheck && pnpm test && pnpm format:check && pnpm build` exit 0. Tests: skillhub 22/22, ideas 13/13, db 23/23, mcp 108/108, scripts 16/16; 0 failed, 0 skipped in every package. `All matched files use Prettier code style!` `pnpm --filter @idea-radar/skillhub test`: 22 pass. |
| Negative cases hold | ☑ pass | Mutation check by the reviewer on `af26a53`, one at a time, each `git diff --stat` = `packages/skillhub/src/scoring.ts`, 1 file changed, each restored with `git checkout`: (a) stars cap removed → `22 / 21 / 1 / 0`, `stars cap: on a weak candidate…`; (b) `typeof stars` guard removed → 1 fail, `stars: a non-number (numeric string) scores like 0 stars`; (c) `now` guard removed → 1 fail, `boundary: an invalid or non-Date now never throws…`; (d) blank `skillUpdatedAt` fallback back to `??` → 1 fail; (e) license compare case-sensitive → 1 fail; (f) stars weight 0.3→0.35 → 2 fail, `weights sum to exactly 1 (within 1e-9)`. AC6: temp `packages/ideas/src/tmp-weights.ts` with `export const starWeight = 0.3;` → 1 fail, `no other source file declares score weights or thresholds`; file deleted. Survivors (P3, open): compensating weights, outer clamp, `licenseOther`, `recencyFullDays`, `starsCap` values (tests read the constants). |
| verify | ☑ pass | auto-run by hook, session 3277b4ca-0f90-4980-9f7f-3ff4980ec948, commit 95a77a7c9a3171b6cfbc76f66b957f86507a9d81, log .claude/verify-runs/T045-95a77a7c9a31.log — pass |
| Review scope bounded to the change's blast radius (affected set, not whole repo) | ☑ pass | `git diff main...HEAD -- packages pnpm-lock.yaml`: the new package `packages/skillhub` (6 files) and one lockfile line. Nothing imports the package yet; read for shape: `packages/ideas/package.json`, `tsconfig.json`, `eslint.config.js`. `lane_check`: `lane: C1, 6 files, 412 lines, EXCEEDS (lines 412 > 250)` (warn only; about 266 lines are tests; the `unpredicted` list is a path-form mismatch with the guide's combined rows). Entry point `scoreSkill`: `packages/skillhub/src/scoring.ts:85`, exported at `src/index.ts:2`. |
| Full smoke suite still green (no regression) | ☑ pass | the full `pnpm test` above: 182 tests, 0 failed, 0 skipped |
| **Companion score (easy-verifier)** | ☑ N/A | Ladder stopped at rung 3: the MCP `score` call on this worktree failed (`target repository path does not exist: /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T045`), and `easy_verifier` is not importable (`ModuleNotFoundError`). Disclosure: one extra MCP run from the main checkout (`scope changes`, ref `main...t045-skillhub-score`) returned overall 60 from 4 of 13 dimensions with change-risk abstained (`all_metrics_abstained`: "no changed source file could be read"), because that checkout is on `main` and does not hold the changed files. It did not read this change, so it is not used as a score and no verifier report was written. |
| **UI: Visual regression (diff or verdict pasted)** | ☐ N/A | No UI change (a pure scoring package and its test) |
| **UI: Design-system compliance (tokens/colors/typography verified)** | ☐ N/A | No UI change (a pure scoring package and its test) |
| **UI: Responsiveness at target viewports** | ☐ N/A | No UI change (a pure scoring package and its test) |

---

## Demonstration

> Anchors what this task delivered to an observable before/after pair. BEFORE has no `N/A` path:
> if the task changes executable code, BEFORE is a pasted, timestamped terminal capture taken
> **before any implementation commit exists**; if it does not (docs, templates, skill-instruction
> text), BEFORE is the **verbatim prior content** of what changed — a quoted excerpt, not a command.

**BEFORE**: captured before any implementation commit, command `date -u; pnpm --filter @idea-radar/skillhub test`:

```
Thu Dec 10 11:32:55 AM UTC 2026
No projects matched the filters in "/home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T045"
```

**AFTER** (reviewer's run on `af26a53`, command `date -u; pnpm --filter @idea-radar/skillhub test`):

```
Thu Dec 10 01:51:49 PM UTC 2026
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

**DELTA**: the repo now has `@idea-radar/skillhub`, whose `scoreSkill(candidate, now)` gives any skill a 0–100 quality score, with every weight and threshold in `packages/skillhub/src/scoring.ts`.

**WITNESS**: the reviewer sub-agent (qa-expert, fresh context, not the implementing agent), 2026-12-10 13:51 UTC, on commit `af26a53`; the Supervisor read both commits' diffs. `memory/event-trace/T045.jsonl` was not consulted.


## Stage 4 reviews (2026-12-10)

- **Reviewer: qa-expert, fresh context, commit `af26a53`** (code-review personas, mutation check, full verification). No P0, P1 or P2. Four P3 notes stay open (optional): tests read `THRESHOLDS`/`WEIGHTS`, so the AC3 literals 30, 365, 20 and 1024 are not pinned; the outer clamp in `scoreSkill` is a defensive no-op under the current weights; the AC6 guard is a name-based heuristic (it could also flag an unrelated future `const thresholdMs`); `pushedAt` has no `typeof` guard before `Date.parse`. One lead for T048/T049: `name` and `description` are self-declared and carry 20% of the score, so the score must not be the only trust signal. Report: `reports/code-review_t045-skillhub-score_20261210T205416.html`.
- **Earlier round** (another qa-expert, commit `193a583`): no P0/P1; four P2 (stars cap untested, invalid `now` untested, AC6 guard too narrow, doc comment claimed more than the code did) and three P3 (license case and trim untested, blank `skillUpdatedAt` did not fall back, numeric-string `stars` mis-scored). All seven fixed test-first by the backend agent in `af26a53`; the review above is the fresh one on that commit.
- **Security review** (read-only sub-task, commit `af26a53`): no finding at confidence 8 or higher. Pure arithmetic and string checks, no I/O; private package with no dependencies and no install scripts. Report: `reports/security-review_t045-skillhub-score_20261210T205416.html`.
- **Startup-reads check**: the implementing agent read `PROJECT_SPEC.md`, the guide and `agents/backend.md` (pass). It did not open the `BRAINSTORMING_LOG.md` addendum the guide also names; the Supervisor read it and found no score rule there beyond FR-013.
- **Design choices by the agent, for the owner to tune** (all in `scoring.ts`): weights stars 0.30, recency 0.30, license 0.20, description 0.10, name 0.10; stars cap 10,000 (log10); `NOASSERTION`/`other` license = 0.5; permissive list MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, Unlicense, 0BSD, CC0-1.0, Zlib; dates are ISO strings; the score is an unrounded float (T044/T046 decide rounding).

## Stage 5 verify (2026-12-10)

- **Auto verify: pass** on `95a77a7` (hook-run headless session `3277b4ca-0f90-4980-9f7f-3ff4980ec948`, log `.claude/verify-runs/T045-95a77a7c9a31.log` in the main checkout). The run built the package and imported it by its package name: exports `THRESHOLDS`, `WEIGHTS`, `scoreSkill`; weights sum 1; A (5k stars, MIT, 5 days, good description) `97.74` vs B (3 stars, no license, 2 years, no description) `14.52`; NaN stars with a future date `70`; `{}` scores `0`; invalid `now` gives zero recency; no throw for any candidate object.
- **Notes from the run, not fixed here (follow-ups for T046 or the owner)**: `scoreSkill(null)` throws (outside the documented contract; the T046 scan must not pass a null row); `WEIGHTS` and `THRESHOLDS` are mutable at runtime (`as const` is compile-time only; `Object.freeze` would close it); `NOASSERTION` scores half the license share, so an unidentified license outranks none (the guide's edge case asks for "other"; the owner may want 0); an unparsable `skillUpdatedAt` gives zero recency instead of falling back to `pushedAt`; a future date gets full recency; `dist/` also holds the compiled test file (same `tsconfig.json` as `packages/ideas`).
- The run created an untracked `skills/verify/SKILL.md` (a verify recipe for library packages). It is not committed: `skills/` is on this guide's Files Must NOT Touch list. The owner decides whether to keep it.
