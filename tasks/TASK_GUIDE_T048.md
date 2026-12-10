# TASK_GUIDE — T048: Skill hub dashboard page `/skills` (read-only, not-reviewed note)
**Date**: 2026-12-08
**Complexity Level**: C2
**Risk Level**: High
**Priority**: P1
**Assigned agent**: frontend-developer
**Agent guide**: `agents/frontend.md`

---

## Mandatory Startup (Do Not Skip)

Before writing any code:
1. Read `PROJECT_SPEC.md`
2. Read the memory slice in your spawn prompt (`<!-- memory-slice -->`). Read `memory/MEMORY.md` in full only if your work reaches a file, hook, skill or decision the slice does not cover
3. Read this file completely
4. Read `agents/frontend.md`
5. Note the **Complexity Level** above and apply the matching process from the Complexity matrix in `agents/frontend.md`
6. Read `memory/codebase-map.md`

Also read `PRD.md` (FR-015, FR-016, NFR-001, NFR-006), `apps/mcp/src/dashboard.ts`, `apps/mcp/src/html.ts`, `apps/mcp/src/dashboard.test.ts`, `apps/mcp/src/html.test.ts`, `docs/design-system/project/README.md`, `tasks/TASK_GUIDE_T039.md` (the last dashboard redesign and its CSP rules), and T044's `listSkills`.

---

## Requirement (Pillar 1 — Adapt the requirement)

Owner (2026-12-08): "Show each skill in the dashboard with: source, description, license, stars/activity, last update, and a quality score." "Add a visible note in the Skill hub UI … that pulled skills are not reviewed yet." Owner choice: pull is a local CLI, so the page shows the command, no button.

**Restated intent**:
> A logged-in user opens `/skills` and sees skills sorted by score, each with source, description, license, stars, last update and score, plus the exact `pnpm skillhub:pull <id>` command to copy, under a visible notice that pulled skills are not reviewed yet. The page reads only.

**Out of scope**:
- Any button or form that pulls, scans or writes (owner choice; NFR-001).
- MCP tools for skills.
- Showing pulled/review state (T049).

**Requirement Refs**:
- FR-015: `/skills` page, fields, sort, pull command, read-only, behind the cookie
- FR-016: visible not-reviewed note
- NFR-001, NFR-006: untrusted text escaped, `http(s)` links only

### Requirement Fidelity Gate (sign off BEFORE implementation)

- [x] Restated intent confirmed to match the user's request — Supervisor, 2026-12-08
- [x] Domain terms align with `PROJECT_SPEC.md` glossary
- [x] Every Acceptance Criterion below traces to a line in the Requirement
- [x] All Requirement Refs exist in `PRD.md` and are fully covered

---

## Dependencies & Reachability

**Depends on**: T044, T046, T047

**Dependency notes**: T044 — `listSkills`; T046 — real scanned rows for verify; T047 — the `skillhub:pull` command the page shows

**Entry point**: `/skills` (route in `apps/mcp/src/dashboard.ts`) and the `Skill hub` link in the dashboard header

---

## Acceptance Criteria

| # | Criterion (testable) | Traces to requirement |
|---|----------------------|-----------------------|
| 1 | `GET /skills` without the session cookie redirects to `/login`; with it, returns 200 HTML. Only GET/HEAD; other methods → 405 | FR-015 |
| 2 | Each row shows: skill name, repository (`owner/name` linked to `https://github.com/<o>/<r>/tree/<sha>/<path>`), source id, description, license (or "No license"), stars, last update (`skill_updated_at` or `pushed_at`, as a date), score (0–100, integer) | FR-015 |
| 3 | Rows are sorted by score, highest first; `?q=` filters by text; `?page=` pages by 50. Bad `page`/`q` values fall back to defaults, never 500 | FR-015 |
| 4 | Each row shows `pnpm skillhub:pull <repo_id>:<path>` in a `<code>` block (copy by selection; no inline script, CSP unchanged) | FR-015 |
| 5 | A notice at the top of the page, always visible, says: "Pulled skills are not reviewed yet. Do not use them until the review gate passes." It is not dismissible | FR-016 |
| 6 | All skill text is HTML-escaped; links are built only from `repo_full_name`, `commit_sha` and `path`, URL-encoded per segment, `https://github.com/` only. A test renders a description with `<script>` and a path with `"` and `../` and asserts escaped output | NFR-001, NFR-006 |
| 7 | Empty state: "No skills yet. Run `pnpm skillhub:scan`." DB error: the existing error page pattern, no stack trace | FR-015 |
| 8 | The header nav of every dashboard page has an "Ideas" and a "Skill hub" link; existing idea pages and their tests are unchanged otherwise | FR-015 |
| 9 | No new CSP directive, no external asset, no write route; `apps/mcp` gains no `GITHUB_TOKEN` | NFR-001, NFR-006 |

---

## Evaluation & Acceptance (How we know the agent worked correctly)

### Success Criteria (observable, pass/fail)

| # | Given (input/state) | Expect (output/behavior) | How it's checked |
|---|---------------------|--------------------------|------------------|
| 1 | No cookie, `GET /skills` | 302 to `/login` | automated test |
| 2 | 3 seeded skills with scores 10, 90, 50 | order 90, 50, 10; notice present | automated test |
| 3 | Description `<img src=x onerror=alert(1)>` | rendered as text | automated test |
| 4 | `POST /skills` | 405, nothing written | automated test |
| 5 | Real build, seeded DB, headless browser at 375 and 1280 px | page readable, notice visible, 0 CSP violations | verify run + easy-ui |

### Verification Command (exact, runnable)

```bash
pnpm --filter @idea-radar/mcp test
pnpm typecheck && pnpm lint && pnpm test && pnpm format:check
```

### Evidence (filled by reviewer at Stage 4/5)

> **Moved.** Filled by the reviewer at Stage 4/5 in `tasks/TASK_REVIEW_T048.md`.

---

## Demonstration

> **Moved.** See `tasks/TASK_REVIEW_T048.md`.

---

## UI / Design Acceptance Criteria

### 1. Visual Regression

| Screen / Component | Verification method | Expected result |
|-------------------|---------------------|-----------------|
| `/skills` list | easy-ui screenshot + LLM vision | matches the idea list style (T039): same header, cards/rows, tokens |
| Not-reviewed notice | easy-ui screenshot | visible above the list at every width |
| Idea pages `/`, `/ideas/:id` | easy-ui screenshot before/after | unchanged except the new nav link |

### 2. Design-System Compliance

| Criterion | Verification method | Expected result |
|-----------|---------------------|-----------------|
| Colors match design tokens | CSS audit against `apps/mcp/src/tokens-css.ts` | only existing tokens; notice uses the existing warning/caution token |
| Typography matches spec | computed style | same font stack and sizes as idea list |
| Spacing / layout matches spec | computed style | same spacing scale as idea list |

### 3. Layout / Responsiveness

| Viewport | Verification method | Expected result |
|----------|---------------------|-----------------|
| Mobile (320–480px) | easy-ui at 320 and 375 | one column; pull command wraps or scrolls inside its block; no page horizontal scroll |
| Tablet (768px) | easy-ui | readable rows |
| Desktop (1024px+) | easy-ui at 1280 | all fields on one card/row |

### 4. UX Acceptance Criteria

| User story | User goal | Flow / state | Pass condition (observable) |
|------------|-----------|--------------|-----------------------------|
| US-007 | find good skills | logged in → Skill hub link → list | skills sorted by score with all 6 fields at 375 and 1280 px |
| US-007 | empty | no scan yet | "No skills yet. Run `pnpm skillhub:scan`." shows |
| US-008 | pull one | read a row | the `pnpm skillhub:pull <id>` command is visible and selectable |
| US-008 | know the risk | any state | the not-reviewed notice shows above the list |
| US-007 | error | DB down | error page, no stack trace |

---

## Approach

**Pattern reference**: `apps/mcp/src/dashboard.ts` (route + cookie check, `ideaId` routing at line ~185) and `apps/mcp/src/html.ts` (escaping helpers, list layout from T039).

**Vital slice**: the list, the notice, the pull command, escaping.
**Cut list**: per-skill detail page; sort options; score breakdown; filters by license or source.

Reuse the existing `escapeHtml` and safe-URL helpers; do not add a second escaping function.

---

## Edge Case Checklist

- [ ] `path = ''` (repo-root skill): link to `/tree/<sha>` and command `pnpm skillhub:pull <repo_id>:`
- [ ] Very long description: clamp visually, full text escaped
- [ ] `license_spdx` NULL → "No license"
- [ ] `?page=999` beyond end → empty page with a link back, not 500
- [ ] Pin-test pre-flight: `apps/mcp/src/html.test.ts` and `dashboard.test.ts` pin header markup and the CSP hash — repoint where the nav changes
- [ ] Stale references: README "Docs"/dashboard description — mention `/skills`

---

## Files to Change (Predicted)

| File | Change |
|------|--------|
| `apps/mcp/src/dashboard.ts` | `/skills` route |
| `apps/mcp/src/html.ts` | skills page, notice, nav link |
| `apps/mcp/src/dashboard.test.ts`, `html.test.ts` | new tests |
| `apps/mcp/package.json` | none expected (`@idea-radar/db` already a dep) |
| `README.md` | mention `/skills` |
| Pre-existing pin tests | `html.test.ts` (header markup, CSP style hash in `tokens-css.test.ts`): repoint deliberately, list each |

## Files Must NOT Touch

| File | Reason |
|------|--------|
| `.claude/settings*.json`, `.claude/hooks/` | owner rule |
| `apps/mcp/src/auth.ts`, `session.ts` | auth unchanged |
| `apps/mcp/src/tools.ts` | no MCP changes |
| `.env.example` | deny rule |

---

## Test Plan

Route and render tests first (red), then the page. easy-ui screenshots for the three UI evidence rows. Full suite with the PGlite server (0 skipped).

---

## Completion Checklist

- [ ] Implementation done
- [ ] Self-review: `Skill({ skill: "code-review" })` run
- [ ] Security review: `Skill({ skill: "security-review" })` run (Risk High)
- [ ] Lint passes
- [ ] Tests written AND pass — output pasted into `tasks/TASK_REVIEW_T048.md` (Hard-Stop Gate 5)
- [ ] UI evidence rows filled (Hard-Stop Gate 6)
- [ ] Auto verify run passes
- [ ] Supervisor notified: task ready for Stage 4 review
