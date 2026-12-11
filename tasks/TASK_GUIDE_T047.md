# TASK_GUIDE — T047: Skill hub pull — `pnpm skillhub:pull <skill-id>` with pinned commit and license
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

Also read `PRD.md` (FR-014, FR-016, NFR-006), `BRAINSTORMING_LOG.md` (Addendum 2026-12-08 — Skill hub), T046's `packages/skillhub/src/github.ts` (reuse its client and limiter), T044's `getSkill`.

---

## Requirement (Pillar 1 — Adapt the requirement)

Owner (2026-12-08): "'Pull' copies a chosen skill straight into our source. Keep the pinned source commit and the license with it. Pulling only copies files: it never runs or installs a skill's scripts." "Add a visible note … in the README that pulled skills are not reviewed yet." "never write any repo's .claude/settings*.json or .claude/hooks/." Owner choices: pull is a local CLI; files land in `skill-hub/pulled/`.

**Restated intent**:
> `pnpm skillhub:pull <skill-id>` copies exactly one skill folder, at the commit the scan pinned, into `skill-hub/pulled/<owner>__<repo>/<skill>/` with a `PROVENANCE.json` and the source license text, writes nothing anywhere else, and runs nothing it copied. The README says pulled skills are not reviewed yet.

**Out of scope**:
- Any dashboard button or hosted write path (owner choice: local CLI).
- Committing the files (the user commits).
- License or content checks and use confirmation (T049).
- Updating an already pulled skill to a newer commit (re-pull replaces it; see AC 7).

**Requirement Refs**:
- FR-014: pull at pinned commit, provenance, license, never run, write only under `skill-hub/pulled/`
- FR-016: README "not reviewed yet" note
- NFR-006: untrusted content, token handling

### Requirement Fidelity Gate (sign off BEFORE implementation)

- [x] Restated intent confirmed to match the user's request — Supervisor, 2026-12-08
- [x] Domain terms align with `PROJECT_SPEC.md` glossary (pull, pinned commit)
- [x] Every Acceptance Criterion below traces to a line in the Requirement
- [x] All Requirement Refs exist in `PRD.md` and are fully covered

---

## Dependencies & Reachability

**Depends on**: T046, T044

**Dependency notes**: T046 — scanned skill rows with a pinned `commit_sha`, the GitHub client and limiter; T044 — `getSkill`

**Entry point**: `skillhub:pull` (root `package.json` script)

---

## Acceptance Criteria

| # | Criterion (testable) | Traces to requirement |
|---|----------------------|-----------------------|
| 1 | `pnpm skillhub:pull <repo_id>:<path>` reads the skill with `getSkill`; an unknown id exits non-zero with "not found, run skillhub:scan first" and writes nothing | FR-014 |
| 2 | It lists the tree at the row's `commit_sha` and downloads only blobs under the skill folder, by blob SHA, at that commit (never the default branch). Each blob's git SHA is checked against the tree entry before writing | FR-014 |
| 3 | Target is `skill-hub/pulled/<owner>__<repo>/<skill-slug>/` (repo-root skill → `_root`). Every output path is resolved and must stay inside that folder; `..`, absolute paths, NUL, and names that resolve outside are refused and the whole pull aborts with nothing written | FR-014 |
| 4 | Refused entries abort the pull: symlinks (mode 120000), submodules (160000), more than 200 files, a file over 1 MB, total over 5 MB. Executable mode (100755) is written as a plain non-executable file (0644) | FR-014, NFR-006 |
| 5 | Hard deny list, checked on the resolved target and on every path segment: the pull never writes a path that contains a `.claude` segment, a `hooks` folder beside `.claude`, any `settings*.json` under `.claude`, or anything under `skills/`. A test pulls a skill whose own tree holds `.claude/settings.json` and `.claude/hooks/x.sh`: those entries are skipped and listed in the output, the rest is pulled | owner rule, FR-014 |
| 5a | AC 5 read as (Debate 2026-12-11, `## Questions Log`): the segment check runs on the path relative to the skill folder (never the source repo path, so a skill at `skills/<name>` still pulls), compared case-folded; an entry is skipped and listed when it has a `.claude` segment, a `skills` segment, or a `hooks` segment whose parent folder also holds a `.claude` entry. The resolved target must also never fall under this repo's `skills/` or `.claude/`. Tests: a skill tree with `skills/x/SKILL.md` and `.Claude/x` → both skipped and listed; a skill at source path `skills/reviewer` → pulled | owner rule, FR-014 |
| 6 | Writes go to a temp folder inside `skill-hub/pulled/.tmp-*` and move into place with one rename at the end; a failure leaves no partial folder | FR-014 |
| 7 | `PROVENANCE.json` holds `repo_full_name`, `repo_id`, `path`, `commit_sha`, `license_spdx`, `source_url` (`https://github.com/<o>/<r>/tree/<sha>/<path>`), `pulled_at`, `reviewed: false`, and the file list with blob SHAs. The repository's license text (`GET /repos/{o}/{r}/license` at that ref, or the LICENSE file at the SHA) is written as `LICENSE.source`; no license → `license_spdx: null` and a warning line. Re-pulling the same id replaces the folder in one rename | FR-014 |
| 8 | Nothing copied is executed, imported, `require`d, installed, or passed to a shell. No `child_process` use in the pull code (a test greps the module) | FR-014, NFR-006 |
| 9 | `skill-hub/pulled/README.md` and the root `README.md` (new "Skill hub" section) say: "Pulled skills are not reviewed yet. Do not copy them into `skills/` or `.claude/`, and do not run their scripts, until the review gate (T049) passes." A hygiene test pins both texts | FR-016 |
| 10 | Tests with a fake GitHub (no network) and a temp target root cover AC 1–8 | all |

---

## Evaluation & Acceptance (How we know the agent worked correctly)

### Success Criteria (observable, pass/fail)

| # | Given (input/state) | Expect (output/behavior) | How it's checked |
|---|---------------------|--------------------------|------------------|
| 1 | Fake skill with 3 files at SHA X | 3 files + `PROVENANCE.json` (commit X) + `LICENSE.source` in the target | automated test |
| 2 | Tree entry `../../etc/passwd` or a symlink | pull aborts, no folder created | automated test |
| 3 | Skill tree holds `.claude/settings.json` | entry skipped and reported; no `.claude` path on disk | automated test |
| 4 | Blob content does not match its SHA | pull aborts, nothing written | automated test |
| 5 | Real pull of one scanned skill | folder on disk; `git status` shows only `skill-hub/pulled/...` | verify run (needs `GITHUB_TOKEN`) |

### Verification Command (exact, runnable)

```bash
pnpm --filter @idea-radar/skillhub test
pnpm typecheck && pnpm lint && pnpm test
# live (needs GITHUB_TOKEN, DATABASE_URL, a prior scan): pnpm skillhub:pull <repo_id>:<path> && git status --short
```

### Evidence (filled by reviewer at Stage 4/5)

> **Moved.** Filled by the reviewer at Stage 4/5 in `tasks/TASK_REVIEW_T047.md`.

---

## Demonstration

> **Moved.** See `tasks/TASK_REVIEW_T047.md`.

---

## Approach

**Pattern reference**: T046's `packages/skillhub/src/github.ts` (client, limiter, host guard) — reuse it, do not write a second client.

**Vital slice**: fetch at pinned SHA → path guard → temp write → rename → provenance.
**Cut list**: `--dry-run` flag; diff against a previous pull; pulling several skills in one call; git LFS files (refused as unknown blob, reported).

Fetch blobs with `GET /repos/{o}/{r}/git/blobs/{sha}` (base64), verify with `sha1("blob <len>\0" + bytes)`. Slug: lower-case kebab of the last path segment, max 64 chars.

---

## Edge Case Checklist

- [ ] Two skills in different repos with the same folder name → different `<owner>__<repo>` folders
- [ ] Case-insensitive file systems: two entries differing only by case → abort
- [ ] Windows-reserved names (`CON`, `aux.txt`) → refused
- [ ] Skill folder that is the repo root (`path = ''`) → `_root`, and repo-level `.github/` is still copied only if inside the skill folder (it is the whole repo: apply the same caps)
- [ ] `skill-hub/pulled/` missing → created
- [ ] Pin-test pre-flight: `scripts/repo-hygiene.test.ts` README checks — run; repoint if it pins README section lists
- [ ] Stale references: README "Layout" and "Develop" — add `skill-hub/` and `pnpm skillhub:pull`

---

## Files to Change (Predicted)

| File | Change |
|------|--------|
| `packages/skillhub/src/pull.ts`, `pull.test.ts` | new: pull flow and guards |
| `packages/skillhub/src/cli/pull.ts` | new: CLI entry |
| root `package.json` | `skillhub:pull` script |
| `skill-hub/pulled/README.md` | new: not-reviewed note |
| `README.md` | "Skill hub" section, layout, develop |
| `scripts/repo-hygiene.test.ts` | pin the README notes (AC 9) |
| Pre-existing pin tests | `scripts/repo-hygiene.test.ts`: README assertions — repoint if needed |

## Files Must NOT Touch

| File | Reason |
|------|--------|
| `.claude/settings*.json`, `.claude/hooks/` | owner rule |
| `skills/`, `.claude/skills` | kit skill folder; pulled skills never go there |
| `.env.example` | deny rule |
| `apps/mcp/**` | T048 |

---

## Test Plan

Write `pull.test.ts` first (red) for the traversal, symlink, deny-list and SHA-mismatch cases, then the happy path. Full suite after. Live pull in verify needs `GITHUB_TOKEN`; without it verify is `blocked`.

---

## Completion Checklist

- [ ] Implementation done
- [ ] Self-review: `Skill({ skill: "code-review" })` run
- [ ] Security review: `Skill({ skill: "security-review" })` run (Risk High)
- [ ] Lint passes
- [ ] Tests written AND pass — output pasted into `tasks/TASK_REVIEW_T047.md` (Hard-Stop Gate 5)
- [ ] Auto verify run passes
- [ ] Supervisor notified: task ready for Stage 4 review

---

## Questions Log

- 2026-12-11 DEBATE How does AC 5's deny rule apply to entries inside the pulled skill's own tree? → Option B: on the path relative to the skill folder (never the source repo path), compared case-folded, skip and list any entry with a `.claude` segment, a `skills` segment, or a `hooks` segment whose parent folder also holds a `.claude` entry; the resolved target must also stay inside the skill's target folder and never under this repo's `skills/` or `.claude/` (Advocate 1: A — `.claude` anywhere, `hooks` beside `.claude`, `skills/` on the target only; Advocate 2: A — `skills/` as a repo-root prefix check, case-insensitive; Advocate 3: B — A plus a `skills` segment skipped in the relative tree) ⚠ decided for you — please review (reports/question_T047_20261211T092239.html)

