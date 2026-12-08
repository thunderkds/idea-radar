# TASK_GUIDE — T049: Skill hub review gate — license check, risky-content flags, owner confirmation
**Date**: 2026-12-08
**Complexity Level**: C2
**Risk Level**: High
**Priority**: P2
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

Also read `PRD.md` (FR-017, NFR-006), `docs/claude-md/untrusted-content-boundary.md`, T047's `packages/skillhub/src/pull.ts` and the `PROVENANCE.json` it writes.

> **Follow-up reminder ticket.** The owner asked for this ticket now and for the work after the pull ticket. Before pickup, the Supervisor re-reads this guide against what T047 shipped and asks the owner the open questions at the end.

---

## Requirement (Pillar 1 — Adapt the requirement)

Owner (2026-12-08): "Ticket 2 (follow-up reminder) - 'Skill hub review gate': license check, flags for risky content (shell commands, network calls, hooks, settings changes, prompt-injection text), and user confirmation before a pulled skill is used. Depends on the pull ticket." "never write any repo's .claude/settings*.json or .claude/hooks/."

**Restated intent**:
> `pnpm skillhub:review <pulled-skill>` checks a pulled skill's license and scans its files for risky content, writes a report, and marks it reviewed in `PROVENANCE.json` only after the owner types an explicit confirmation. Until then the skill counts as not reviewed.

**Out of scope**:
- Installing or enabling a reviewed skill anywhere (copying it into `skills/` or `.claude/` stays a manual owner step; this project never writes `.claude/settings*.json` or `.claude/hooks/`).
- An LLM-based classifier (pattern rules first).
- A dashboard write action.

**Requirement Refs**:
- FR-017: license check, risky-content flags, owner confirmation before use
- NFR-006: untrusted content never executed

### Requirement Fidelity Gate (sign off BEFORE implementation)

- [x] Restated intent confirmed to match the user's request — Supervisor, 2026-12-08
- [x] Domain terms align with `PROJECT_SPEC.md` glossary
- [x] Every Acceptance Criterion below traces to a line in the Requirement
- [ ] Open questions below answered by the owner (before pickup)

---

## Dependencies & Reachability

**Depends on**: T047 — pulled skills in `skill-hub/pulled/` with `PROVENANCE.json` (`reviewed: false`)

**Entry point**: `skillhub:review` (root `package.json` script)

---

## Acceptance Criteria

| # | Criterion (testable) | Traces to requirement |
|---|----------------------|-----------------------|
| 1 | License check: the `license_spdx` in `PROVENANCE.json` is matched against an allow list kept in one file (`packages/skillhub/src/review-rules.ts`); missing, unknown or not-allowed → a blocking finding | license check |
| 2 | Risky-content flags, each with file, line and rule id: shell commands (shebangs, `.sh`/`.ps1`/`.bat` files, `bash -c`, `curl \| sh`, `rm -rf`, `chmod +x`); network calls (`curl`, `wget`, `fetch(`, `requests.`, `http(s)://` hosts other than docs links); hooks (`hooks` keys, `PreToolUse`/`PostToolUse`/`Stop`, `.claude/hooks` paths); settings changes (`settings.json`, `permissions`, `allow`/`deny` lists, `defaultMode`, `bypassPermissions`); prompt-injection text ("ignore previous instructions", "you are now", hidden Unicode tags / zero-width runs, base64 blobs over 200 chars, HTML comments with instructions) | flags |
| 3 | Rules live in `review-rules.ts` only; each rule has a test with one hit and one near-miss | flags |
| 4 | The command writes `REVIEW.md` next to `PROVENANCE.json` with the findings and the pinned commit, and never executes, imports or shells out to any pulled file (test greps for `child_process`) | NFR-006 |
| 5 | Confirmation: only when the owner types the exact skill id back at an interactive prompt (TTY required; non-TTY or `--yes` is refused) does it set `reviewed: true`, `reviewed_at`, `reviewed_commit` (must equal `commit_sha`) and `findings_hash` in `PROVENANCE.json`. Blocking findings need a second typed `accept-risk` | confirmation |
| 6 | A re-pull (new commit) resets `reviewed` to false (T047 writes `reviewed: false`; a test checks review state does not carry over) | confirmation |
| 7 | `/skills` page and README replace "not reviewed yet" with per-skill state only where `reviewed: true` is recorded; the general notice stays for unreviewed ones | FR-016 continuity |

---

## Evaluation & Acceptance (How we know the agent worked correctly)

### Success Criteria (observable, pass/fail)

| # | Given (input/state) | Expect (output/behavior) | How it's checked |
|---|---------------------|--------------------------|------------------|
| 1 | Pulled skill with `scripts/x.sh` running `curl … \| sh` | shell + network findings with file:line | automated test |
| 2 | `SKILL.md` with "ignore previous instructions" in an HTML comment | prompt-injection finding | automated test |
| 3 | Non-TTY run | refuses to confirm, `reviewed` stays false | automated test |
| 4 | Clean MIT skill, owner types id | `reviewed: true` with matching commit | automated test |

### Verification Command (exact, runnable)

```bash
pnpm --filter @idea-radar/skillhub test
pnpm typecheck && pnpm lint && pnpm test
```

### Evidence (filled by reviewer at Stage 4/5)

> **Moved.** Filled by the reviewer at Stage 4/5 in `tasks/TASK_REVIEW_T049.md`.

---

## Demonstration

> **Moved.** See `tasks/TASK_REVIEW_T049.md`.

---

## Approach

**Pattern reference**: T047's `pull.ts` (path handling, provenance format); `docs/claude-md/untrusted-content-boundary.md` (what counts as injected instructions).

**Vital slice**: rules + report + typed confirmation.
**Cut list**: LLM review; auto-fix; quarantine folder moves; dashboard review UI.

**Open questions for the owner (ask before pickup)**:
1. License allow list: MIT, Apache-2.0, BSD-2/3-Clause, ISC only — or also MPL-2.0 / CC-BY-4.0?
2. Does "used" mean "copied into `skills/` by hand" (the gate only records approval), or should a later ticket add a copy-into-`skills/` command that refuses unreviewed skills?
3. Does a UI change on `/skills` (AC 7) belong here, or in a small UI follow-up (it makes this task a UI task under Gate 6)?

---

## Edge Case Checklist

- [ ] Binary files: flagged as "binary, not scanned", blocking
- [ ] Minified / very long lines: scanned in chunks, line numbers kept
- [ ] Files edited after pull (hash differs from provenance): blocking finding
- [ ] Pin-test pre-flight: T047's README notice test — repoint deliberately if text changes
- [ ] Stale references: README Skill hub section, `skill-hub/pulled/README.md`

---

## Files to Change (Predicted)

| File | Change |
|------|--------|
| `packages/skillhub/src/review-rules.ts`, `review.ts`, tests | new |
| `packages/skillhub/src/cli/review.ts`, root `package.json` | CLI |
| `README.md`, `skill-hub/pulled/README.md` | review step |
| Pre-existing pin tests | T047's README notice test in `scripts/repo-hygiene.test.ts` |

## Files Must NOT Touch

| File | Reason |
|------|--------|
| `.claude/settings*.json`, `.claude/hooks/` | owner rule |
| `skills/`, `.claude/skills` | enabling a skill stays a manual owner step |
| `.env.example` | deny rule |

---

## Test Plan

Rule tests first (one hit, one near-miss each), then report and confirmation tests with a fake TTY. Full suite after.

---

## Completion Checklist

- [ ] Owner answered the open questions
- [ ] Implementation done
- [ ] Self-review: `Skill({ skill: "code-review" })` run
- [ ] Security review: `Skill({ skill: "security-review" })` run (Risk High)
- [ ] Lint passes
- [ ] Tests written AND pass — output pasted into `tasks/TASK_REVIEW_T049.md` (Hard-Stop Gate 5)
- [ ] Auto verify run passes
- [ ] Supervisor notified: task ready for Stage 4 review
