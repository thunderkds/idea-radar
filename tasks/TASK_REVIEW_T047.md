# TASK_REVIEW — T047: Skill hub pull — `pnpm skillhub:pull <skill-id>`

> Sibling of `tasks/TASK_GUIDE_T047.md`. Everything here is **filled by the reviewer at Stage
> 4/5** — it is deliberately NOT in the guide, because the implementing agent re-reads the guide on
> every turn and never fills these two sections.
>
> Consumers resolve each section **guide first, this file second** (`.claude/hooks/lib/guide_sections.py`):
> a legacy guide that still carries these sections inline keeps working unchanged, and a stray
> review file can never override an inline section.

---

## Auto decisions

Mode: auto
0. The request tag `[ticket]` is not defined in this repo; the task runs as auto mode, for T047 only, with no merge and no push — RULE: `memory/learnings.md` § "2026-12-10 — Skill hub data model: PGlite blind spots, test and kit gotchas (T044)" (same handling as T044–T046)
1. AC 5 deny rule inside the skill's own tree: checked on the path relative to the skill folder (never the source repo path), segments compared case-folded; skip and list any entry with a `.claude` segment, a `skills` segment, or a `hooks` segment whose parent folder also holds a `.claude` entry; the resolved target must stay inside the skill's target folder and never under this repo's `skills/` or `.claude/` — DEBATED: option B (Advocate 1: A — `.claude` anywhere, `hooks` beside `.claude`, `skills/` on the target only; Advocate 2: A — `skills/` as a repo-root prefix check, case-insensitive; Advocate 3: B — A plus a `skills` segment skipped in the relative tree); decided by rule 2, the safer option: matches AC 5's literal words, copies less unreviewed content, and nested skills stay pullable one by one (`packages/skillhub/src/scan.ts:149`). All three keep the guide's narrower "`hooks` beside `.claude`", so a lone `hooks/` folder is copied although `PRD.md:67` says "never ... `hooks/`" with no qualifier; the owner should confirm that narrower wording ⚠ decided for you — please review
Checks: tests `pnpm typecheck && pnpm lint && pnpm format:check && pnpm test` (Supervisor rerun on 1c5f342, own PGlite with `--extensions=pg_trgm`, `TEST_DATABASE_URL` set) — ideas 13, db 69, skillhub 177, mcp 108, scripts 18 pass, 0 fail, 0 skipped; reviews code-review — no P0/P1/P2, P3×3 open (two-rename re-pull vs AC 7 "one rename"; `clean()` copied in 3 files; lane EXCEEDS 1440 > 500 lines, warn-only) + process note (the implementer tried `git -c core.hooksPath=/dev/null commit` once, refused by the permission classifier, not retried); security-review — no findings ≥ 8 (fake bare-git-repo lead, 6/10, carried to T049); real run: the CLI `main` against the fake GitHub printed `pulled 2 file(s) into skill-hub/pulled/acme__tools/demo` and listed the two skipped `.claude` entries (Demonstration AFTER), `pnpm skillhub:pull 5:x` without env printed `GITHUB_TOKEN is not set…` exit 1 (auto-checked, not /verify); live pull against a scanned skill not run (no `GITHUB_TOKEN` in this session)
Memory: memory/decisions.md — Skill hub pull: deny list on the skill-relative path, check-all-then-write, re-pull only the same skill (T047); memory/learnings.md — Skill hub pull: Debate window, report wording, sub-agent gate attempt (T047), and the T045 PGlite line now names `--extensions=pg_trgm`; memory/MEMORY.md — two index lines
Not done: merge (yours); push (yours); auto verify: ☑ pass (session 7f8502c1-7736-4715-b33e-129c43880cd0, commit d79fe5474eaa126b9ffef87da66ca3294b92d2a4, log .claude/verify-runs/T047-d79fe5474eaa.log); live pull of a scanned skill needs `GITHUB_TOKEN` and a scan (yours); readiness incomplete: `PROJECT_SPEC.md` `## Readiness` `Approved by` is empty (yours); companion-setup: nothing installed, offer not asked — yours to choose (/companion-setup); owner to confirm the lone `hooks/` reading (decision 1); P3×3 open; T049 follow-up: fake bare git repo in a pulled folder
Paused: auto-mode check failed — no test run in memory/event-trace/T047.jsonl — write /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d/$CLAUDE_CODE_SESSION_ID with the task ID (minimal-track step 1): `mkdir -p /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d && printf '%s\n%s\n' "T047" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d/$CLAUDE_CODE_SESSION_ID`, then rerun the task's tests so the trace records them under the task, then stop; Risk High, but no decision was DEBATED with 3 Advocates (a Debate was found before the task's first change in this session; rerun it after the first change); extended track, but the trace has no `code-review` Skill call (Stage 4 runs in auto mode); Risk High, but the trace has no `security-review` Skill call [report 6ec19af87ac2]
Paused: auto-mode check failed — no test run in memory/event-trace/T047.jsonl — write /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d/$CLAUDE_CODE_SESSION_ID with the task ID (minimal-track step 1): `mkdir -p /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d && printf '%s\n%s\n' "T047" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d/$CLAUDE_CODE_SESSION_ID`, then rerun the task's tests so the trace records them under the task, then stop; extended track, but the trace has no `code-review` Skill call (Stage 4 runs in auto mode); Risk High, but the trace has no `security-review` Skill call [report 35431cfcbee4]
Paused: done not moved — Gate 5: no test run in memory/event-trace/T047.jsonl

## Evidence

| Check | Result | Notes / output snippet |
|-------|--------|------------------------|
| **New test(s) cover Acceptance Criteria (file paths pasted)** | ☑ pass | `packages/skillhub/src/pull.test.ts` (51 tests: AC 2, 3, 4, 5, 5a, 6, 7, 8 against the fake GitHub and a temp target root), `packages/skillhub/src/cli/pull.test.ts` (6 tests: AC 1, token/DB checks, output), `scripts/repo-hygiene.test.ts` (2 new tests: AC 9 pins both README texts). Fake extended in `packages/skillhub/src/fake-github.ts` (real git blob SHAs, modes, raw tree entries, served-bytes override, `/license`). Red first: against a stub `pull.ts` that throws, `pnpm exec tsx --conditions=source --test src/pull.test.ts` gave `ℹ tests 50 / ℹ pass 1 / ℹ fail 49` (the one pass was the "failure leaves nothing" test, since tightened to require an ENOTDIR/EEXIST error). |
| Verification command run | ☑ pass | 2026-12-11, own `pglite-server` on a free port, `TEST_DATABASE_URL` set. `pnpm --filter @idea-radar/skillhub test`: `ℹ tests 177 / pass 177 / fail 0 / skipped 0`. `pnpm typecheck && pnpm lint && pnpm format:check`: all exit 0 ("All matched files use Prettier code style!"). Live `pnpm skillhub:pull` was NOT run (no `GITHUB_TOKEN`/scan DB for the agent); without env: `skillhub:pull: GITHUB_TOKEN is not set. Create a fine-grained token ... and export it.` exit 1. |
| Negative cases hold | ☑ pass | Mutation run (script restores `pull.ts` after each; `git diff --stat` clean afterwards). Guard broken -> tests red: **traversal** `badSegment` returns null -> 15 red (all 8 hostile-path tests, all 5 reserved-name tests, the error-text test, `a skipped entry is still checked for a hostile name`); with the resolved-path guard also removed -> same 15 red; **symlink** `mode === "120000"` check off -> red `a symlink (120000) in the skill folder aborts`; **deny list** `.claude` off -> 4 red (`a skill tree with .claude/settings.json and .claude/hooks/x.sh ...`, `skills/x/SKILL.md and .Claude/x ...`, `a hooks folder beside ...`, CLI `a good pull ...`), `skills` off -> 2 red (`skills/x/SKILL.md and .Claude/x`, `lookalike spellings`), hooks-beside-.claude off -> 1 red, case/Unicode fold off -> 8 red; **SHA** compare off -> red `a blob whose bytes do not hash to its tree SHA aborts`; also red when removed: truncated tree, 200-file cap, 1 MB declared and real, 5 MB real total, repo id check, target under skills/.claude, temp cleanup, different-skill guard, 0755 exec bit, case duplicates, `clean()` in PullError (one test each). |
| verify | ☑ pass | auto-run by hook, session 7f8502c1-7736-4715-b33e-129c43880cd0, commit d79fe5474eaa126b9ffef87da66ca3294b92d2a4, log .claude/verify-runs/T047-d79fe5474eaa.log — pass; done not moved: Gate 5: no test run in memory/event-trace/T047.jsonl |
| Review scope bounded to the change's blast radius (affected set, not whole repo) | ☑ pass | `git diff main...1c5f342`: `packages/skillhub/src/pull.ts`, `cli/pull.ts`, their tests, `fake-github.ts`, `package.json`, `README.md`, `skill-hub/pulled/README.md`, `scripts/repo-hygiene.test.ts`; callees `github.ts` (`GithubClient.get`), `sources.ts` (`isRepoName`), `packages/db/src/skills.ts` (`getSkill`). Skipped: `apps/mcp`, scan flow, other db code (not touched or called). Fresh code-review by the Supervisor (code written by the backend-developer agent): no P0/P1/P2, P3×3 + 1 process note, `reports/code-review_t047-skillhub-pull_20261211T093445.html`; security-review by a separate read-only agent: no findings ≥ 8, one lead below the bar carried to T049, `reports/security-review_t047-skillhub-pull_20261211T093601.html` |
| Full smoke suite still green (no regression) | ☑ pass | `pnpm test` exit 0 with `TEST_DATABASE_URL`: ideas 13/13, db 69/69, skillhub 177/177, mcp 108/108, scripts 18/18; 0 skipped, 0 failed. |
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

**BEFORE** (captured 2026-12-11T02:20:18Z, branch `t047-skillhub-pull` at `ec51796`, before any implementation commit):

```
$ pnpm skillhub:pull 123:x
 ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL  Command "skillhub:pull" not found
Did you mean "pnpm skillhub:scan"?
$ ls skill-hub
sources.json
```

**AFTER** (captured 2026-12-11T02:31:03Z, branch `t047-skillhub-pull` at `3eaa140`; the real CLI `main` against the fake GitHub, temp repo root, row `5:skills/demo`; the fake tree also holds `.claude/settings.json` and `.claude/hooks/x.sh` and a repo-level `README.md`):

```
skillhub:pull: pulled 2 file(s) into skill-hub/pulled/acme__tools/demo
skillhub:pull: skipped .claude/settings.json (.claude is on the deny list)
skillhub:pull: skipped .claude/hooks/x.sh (.claude is on the deny list)
skillhub:pull: pulled skills are not reviewed yet: do not copy them into skills/ or .claude/, and do not run their scripts
exit code 0
requests: /repos/Acme/Tools
  /repos/Acme/Tools/git/trees/0000000000000000000000000000000000001389?recursive=1
  /repos/Acme/Tools/git/blobs/da2645e5d8e36a7355ed01d2fbed3f26a1ffe5bd
  /repos/Acme/Tools/git/blobs/4163036efa65bd4a469e752267498f01ea36a55c
  /repos/Acme/Tools/license?ref=0000000000000000000000000000000000001389
$ ls -lR skill-hub     (temp repo root)
skill-hub/pulled/acme__tools/demo:        scripts  LICENSE.source  PROVENANCE.json  SKILL.md
skill-hub/pulled/acme__tools/demo/scripts: run.sh   (-rw-r--r--, source mode was 100755)
$ pnpm skillhub:pull 5:x   (no env)
skillhub:pull: GITHUB_TOKEN is not set. Create a fine-grained token (public repositories, read-only, no scopes) and export it.   exit 1
$ ls skill-hub     (this repo)
pulled  sources.json
```
`PROVENANCE.json` of that pull: `repo_full_name Acme/Tools`, `repo_id 5`, `path skills/demo`, `commit_sha 0000...1389`, `license_spdx MIT`, `source_url https://github.com/Acme/Tools/tree/0000...1389/skills/demo`, `reviewed false`, `files` (2, with blob SHAs), `skipped` (the two `.claude` entries).

**DELTA**: A user can run `pnpm skillhub:pull <repo_id>:<path>` and get one scanned skill, at its pinned commit, as plain files under `skill-hub/pulled/<owner>__<repo>/<skill>/` with its license and provenance, with nothing outside that folder written and nothing executed (before: the command did not exist).

**WITNESS**: [who ran it and when — derived from `memory/event-trace/Txxx.jsonl`, never the
implementing agent alone]
