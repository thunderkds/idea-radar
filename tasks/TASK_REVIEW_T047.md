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
1. AC 5 deny rule inside the skill's own tree: checked on the path relative to the skill folder (never the source repo path), segments compared case-folded; skip and list any entry with a `.claude` segment, a `skills` segment, or a `hooks` segment whose parent folder also holds a `.claude` entry; the resolved target must stay inside the skill's target folder and never under this repo's `skills/` or `.claude/` — DEBATED: option B (Advocate 1: A — `.claude` anywhere, `hooks` beside `.claude`, `skills/` on the target only; Advocate 2: A — `skills/` as a repo-root prefix check, case-insensitive; Advocate 3: B — A plus a `skills` segment skipped in the relative tree); decided by rule 2, the safer option: matches AC 5's literal words, copies less unreviewed content, and nested skills stay pullable one by one (`packages/skillhub/src/scan.ts:149`). All three keep the guide's narrower "`hooks` beside `.claude`", so a lone `hooks/` folder is copied although `PRD.md:67` says "never ... `hooks/`" with no qualifier (Advocate 2: owner to confirm) ⚠ decided for you — please review
Checks: pending
Memory: pending
Not done: merge (yours); push (yours); auto verify: pending
Paused: auto-mode check failed — no test run in memory/event-trace/T047.jsonl — write /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d/$CLAUDE_CODE_SESSION_ID with the task ID (minimal-track step 1): `mkdir -p /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d && printf '%s\n%s\n' "T047" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > /home/hungnguyenhuu/.easy-brain/worktrees/idea-radar/T047/.claude/hooks/.state/active_task.d/$CLAUDE_CODE_SESSION_ID`, then rerun the task's tests so the trace records them under the task, then stop; Risk High, but no decision was DEBATED with 3 Advocates (a Debate was found before the task's first change in this session; rerun it after the first change); extended track, but the trace has no `code-review` Skill call (Stage 4 runs in auto mode); Risk High, but the trace has no `security-review` Skill call [report 6ec19af87ac2]

## Evidence

| Check | Result | Notes / output snippet |
|-------|--------|------------------------|
| **New test(s) cover Acceptance Criteria (file paths pasted)** | ☐ pass / ☐ fail | [test file path(s) — required before Done] |
| Verification command run | ☐ pass / ☐ fail | [paste actual output] |
| Negative cases hold | ☐ pass / ☐ fail | [paste the red run against the prior content, or the mutation diff (`git diff --stat`, non-empty) before each verdict] |
| verify | ☐ pass / ☐ fail / ☐ N/A | [what was observed — must literally state "pass" or "fail" here too, e.g. "skill run, feature confirmed working — pass": the merge gate scans this Notes column for the word "pass", not just the Result column] |
| Review scope bounded to the change's blast radius (affected set, not whole repo) | ☐ pass / ☐ fail | [what was reviewed vs. skipped, and why] |
| Full smoke suite still green (no regression) | ☐ pass / ☐ fail | |
| **Companion score (easy-verifier)** | ☐ pass / ☐ fail / ☐ N/A | [`overall` and `change_risk` as the tool returned them, the scope, the ref, and the absolute path of the verifier report after a literal `report:` label — e.g. "overall 86 (>= 80), change_risk pass, scope changes, ref `main...HEAD`, report: `/home/me/.easy-verifier-reports/kit/score_changes_20261028T0530Z.html`". The gate reads the path that follows `report:` and nothing else, so with no label, or a path that is absent, the row is unscored — write ☑ N/A instead. ☑ N/A with a reason when neither companion tool was run: the merge gate blocks on ☑ fail only, never on an absent or N/A row] |
| **UI: Visual regression (diff or verdict pasted)** | ☐ pass / ☐ fail / ☐ N/A | [screenshot path or LLM verdict — required for UI tasks, Hard-Stop Gate 6] |
| **UI: Design-system compliance (tokens/colors/typography verified)** | ☐ pass / ☐ fail / ☐ N/A | [method used + output] |
| **UI: Responsiveness at target viewports** | ☐ pass / ☐ fail / ☐ N/A | [viewports tested, any overflow findings] |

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

**AFTER**: [same command, post-change] OR [verbatim excerpt of the new content]

**DELTA**: [one sentence — what a user can now do that they could not before]

**WITNESS**: [who ran it and when — derived from `memory/event-trace/Txxx.jsonl`, never the
implementing agent alone]
