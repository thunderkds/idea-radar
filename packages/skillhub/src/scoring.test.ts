import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { scoreSkill, THRESHOLDS, WEIGHTS } from "./scoring.js";
import type { SkillCandidate } from "./types.js";

const NOW = new Date("2026-12-10T00:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(NOW.getTime() - days * DAY_MS).toISOString();
}

const GOOD_DESCRIPTION = "Reviews pull requests and writes a short summary of the risky changes.";

function candidate(overrides: Partial<SkillCandidate> = {}): SkillCandidate {
  return {
    repoId: 1,
    repoFullName: "owner/repo",
    path: "skills/reviewer",
    source: "owner/repo",
    name: "reviewer",
    description: GOOD_DESCRIPTION,
    licenseSpdx: "MIT",
    stars: 100,
    pushedAt: daysAgo(10),
    skillUpdatedAt: null,
    commitSha: "a".repeat(40),
    ...overrides,
  };
}

function score(overrides: Partial<SkillCandidate> = {}): number {
  return scoreSkill(candidate(overrides), NOW);
}

function closeTo(actual: number, expected: number, message?: string): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, message ?? `${actual} is not close to ${expected}`);
}

test("weights sum to exactly 1 (within 1e-9)", () => {
  const sum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  closeTo(sum, 1);
});

test("a popular, fresh, licensed, described skill beats a stale, unlicensed one", () => {
  const a = scoreSkill(candidate({ stars: 5000, licenseSpdx: "MIT", pushedAt: daysAgo(5) }), NOW);
  const b = scoreSkill(
    candidate({
      stars: 3,
      licenseSpdx: null,
      pushedAt: daysAgo(730),
      description: "",
    }),
    NOW,
  );
  assert.ok(a > b, `${a} should beat ${b}`);
  for (const s of [a, b]) assert.ok(s >= 0 && s <= 100);
});

test("a best-case candidate scores 100 and a worst-case candidate scores 0", () => {
  const best = scoreSkill(
    candidate({ stars: THRESHOLDS.starsCap * 10, pushedAt: daysAgo(0), licenseSpdx: "MIT" }),
    NOW,
  );
  const worst = scoreSkill(
    candidate({
      stars: 0,
      pushedAt: daysAgo(1000),
      licenseSpdx: null,
      description: "",
      name: "",
    }),
    NOW,
  );
  closeTo(best, 100);
  closeTo(worst, 0);
});

test("is pure: same input and now give the same score, input is not mutated", () => {
  const input = Object.freeze(candidate());
  const first = scoreSkill(input, NOW);
  const second = scoreSkill(input, NOW);
  assert.equal(first, second);
  assert.deepEqual(input, candidate());
});

test("depends on the passed now, not on the clock", () => {
  const input = candidate({ pushedAt: daysAgo(10) });
  const later = new Date(NOW.getTime() + 400 * DAY_MS);
  assert.ok(scoreSkill(input, later) < scoreSkill(input, NOW));
});

test("scoring.ts does not read the clock", () => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "scoring.ts"), "utf8");
  assert.doesNotMatch(source, /Date\.now\s*\(|new Date\(\s*\)/);
  assert.doesNotMatch(source, /from\s+["'](node:)?(fs|http|https|net|child_process)/);
});

test("stars: log-scaled, capped, and zero for 0", () => {
  const base = score({ stars: 0 });
  const at10 = score({ stars: 10 });
  const at100 = score({ stars: 100 });
  assert.ok(at10 > base && at100 > at10, "more stars scores higher");
  // log scale: the first 10 stars are worth more than going from 9990 to 10000
  const nearCap = score({ stars: THRESHOLDS.starsCap - 10 });
  const atCap = score({ stars: THRESHOLDS.starsCap });
  assert.ok(at10 - base > atCap - nearCap, "gain per star shrinks");
  // cap: stars above the cap add nothing
  closeTo(score({ stars: THRESHOLDS.starsCap * 100 }), atCap);
  closeTo(atCap - base, WEIGHTS.stars * 100);
});

test("stars cap: on a weak candidate, stars far above the cap score the same as stars at the cap", () => {
  const weak = { licenseSpdx: null, pushedAt: daysAgo(1000), description: "", name: "" };
  const atCap = score({ ...weak, stars: THRESHOLDS.starsCap });
  assert.ok(atCap < 50, "the weak candidate leaves headroom above the cap");
  closeTo(score({ ...weak, stars: THRESHOLDS.starsCap * 100 }), atCap);
  closeTo(score({ ...weak, stars: Number.POSITIVE_INFINITY }), atCap);
});

test("recency: full at 30 days or less, zero at 365 days or more, falling between", () => {
  const fresh = score({ pushedAt: daysAgo(0) });
  closeTo(score({ pushedAt: daysAgo(THRESHOLDS.recencyFullDays) }), fresh);
  const mid = score({ pushedAt: daysAgo(200) });
  const stale = score({ pushedAt: daysAgo(THRESHOLDS.recencyZeroDays) });
  assert.ok(fresh > mid && mid > stale);
  closeTo(score({ pushedAt: daysAgo(3000) }), stale);
  closeTo(fresh - stale, WEIGHTS.recency * 100);
});

test("recency uses skillUpdatedAt when present, else pushedAt", () => {
  const oldRepoFreshSkill = score({ pushedAt: daysAgo(900), skillUpdatedAt: daysAgo(2) });
  const oldBoth = score({ pushedAt: daysAgo(900), skillUpdatedAt: null });
  assert.ok(oldRepoFreshSkill > oldBoth);
  closeTo(oldRepoFreshSkill, score({ pushedAt: daysAgo(2), skillUpdatedAt: null }));
  // an old skillUpdatedAt wins over a fresh pushedAt
  closeTo(
    score({ pushedAt: daysAgo(1), skillUpdatedAt: daysAgo(900) }),
    score({ pushedAt: daysAgo(900), skillUpdatedAt: null }),
  );
});

test("recency: an empty or blank skillUpdatedAt falls back to pushedAt", () => {
  const expected = score({ pushedAt: daysAgo(200), skillUpdatedAt: null });
  assert.equal(score({ pushedAt: daysAgo(200), skillUpdatedAt: "" }), expected);
  assert.equal(score({ pushedAt: daysAgo(200), skillUpdatedAt: "   " }), expected);
});

test("stars: a non-number (numeric string) scores like 0 stars", () => {
  const zero = score({ stars: 0 });
  assert.equal(score({ stars: "5000" as unknown as number }), zero);
  assert.equal(score({ stars: null as unknown as number }), zero);
  assert.equal(score({ stars: undefined as unknown as number }), zero);
});

test("license: permissive > other SPDX > none", () => {
  const permissive = score({ licenseSpdx: "Apache-2.0" });
  const other = score({ licenseSpdx: "Custom-1.0" });
  const none = score({ licenseSpdx: null });
  assert.ok(permissive > other && other > none);
  closeTo(permissive - none, WEIGHTS.license * 100);
});

test("license: NOASSERTION and other count as other, not permissive", () => {
  const other = score({ licenseSpdx: "Custom-1.0" });
  assert.equal(score({ licenseSpdx: "NOASSERTION" }), other);
  assert.equal(score({ licenseSpdx: "other" }), other);
  assert.equal(score({ licenseSpdx: "OTHER" }), other);
  assert.ok(score({ licenseSpdx: "MIT" }) > other);
});

test("license: every permissive SPDX in the list scores like MIT; empty string is none", () => {
  const mit = score({ licenseSpdx: "MIT" });
  for (const id of THRESHOLDS.permissiveLicenses) {
    assert.equal(score({ licenseSpdx: id }), mit, id);
  }
  assert.equal(score({ licenseSpdx: "" }), score({ licenseSpdx: null }));
  // case and surrounding spaces do not matter
  assert.equal(score({ licenseSpdx: "mit" }), mit);
  assert.equal(score({ licenseSpdx: " MIT " }), mit);
  // copyleft is known but not in the permissive list
  assert.ok(score({ licenseSpdx: "GPL-3.0-only" }) < mit);
});

test("description: counts only at 20 to 1024 characters", () => {
  const none = score({ description: "" });
  const counted = (n: number) => score({ description: "x".repeat(n) });
  assert.equal(counted(THRESHOLDS.descriptionMinLength - 1), none);
  assert.equal(score({ description: " ".repeat(30) }), none);
  closeTo(counted(THRESHOLDS.descriptionMinLength) - none, WEIGHTS.description * 100);
  closeTo(counted(THRESHOLDS.descriptionMaxLength) - none, WEIGHTS.description * 100);
  assert.equal(counted(THRESHOLDS.descriptionMaxLength + 1), none);
});

test("name: present counts, empty or blank does not", () => {
  const withName = score({ name: "reviewer" });
  const noName = score({ name: "" });
  closeTo(withName - noName, WEIGHTS.name * 100);
  assert.equal(score({ name: "   " }), noName);
});

test("boundary: 0 stars, no license, empty description, future date, NaN stars never throw and stay in range", () => {
  const cases: Partial<SkillCandidate>[] = [
    { stars: 0, licenseSpdx: null, description: "" },
    { stars: Number.NaN, pushedAt: daysAgo(-30) },
    { stars: Number.POSITIVE_INFINITY },
    { stars: Number.NEGATIVE_INFINITY },
    { stars: -5 },
    { pushedAt: "not a date", skillUpdatedAt: "also not a date" },
    { pushedAt: "", skillUpdatedAt: "" },
    { skillUpdatedAt: daysAgo(-3650) },
    { pushedAt: daysAgo(-1) },
    { name: undefined as unknown as string, description: undefined as unknown as string },
  ];
  for (const overrides of cases) {
    const s = score(overrides);
    assert.ok(Number.isFinite(s) && s >= 0 && s <= 100, JSON.stringify(overrides) + " -> " + s);
  }
});

test("boundary: an invalid or non-Date now never throws and scores zero recency", () => {
  const noRecency = score({ pushedAt: daysAgo(3000) });
  const badNows: unknown[] = [new Date(Number.NaN), undefined, null, "2026-12-10", 1796860800000];
  for (const now of badNows) {
    const s = scoreSkill(candidate(), now as Date);
    assert.ok(Number.isFinite(s) && s >= 0 && s <= 100, String(now) + " -> " + s);
    closeTo(s, noRecency, String(now));
  }
});

test("boundary: a future date counts as fresh; an unparsable date counts as stale", () => {
  closeTo(score({ pushedAt: daysAgo(-30) }), score({ pushedAt: daysAgo(0) }));
  closeTo(score({ pushedAt: "not a date" }), score({ pushedAt: daysAgo(3000) }));
});

test("boundary: NaN stars scores like 0 stars", () => {
  assert.equal(score({ stars: Number.NaN }), score({ stars: 0 }));
});

// AC6: weights and thresholds are defined in scoring.ts only.
test("no other source file declares score weights or thresholds", () => {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  // a declaration whose identifier contains "weight" or "threshold", in any case
  const declaration = /\b(const|let|var)\s+[\w$]*(weight|threshold)[\w$]*/i;
  const offenders: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === "dist" || entry.startsWith(".")) continue;
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (/\.(ts|js|mjs|cjs)$/.test(full) && !/\.test\.(ts|js|mjs|cjs)$/.test(full)) {
        if (relative(repoRoot, full) === "packages/skillhub/src/scoring.ts") continue;
        if (declaration.test(readFileSync(full, "utf8"))) offenders.push(relative(repoRoot, full));
      }
    }
  };
  for (const top of ["packages", "apps", "scripts"]) walk(join(repoRoot, top));
  assert.deepEqual(offenders, []);
  const scoring = readFileSync(join(repoRoot, "packages/skillhub/src/scoring.ts"), "utf8");
  assert.match(scoring, /export const WEIGHTS\b/);
  assert.match(scoring, /export const THRESHOLDS\b/);
});
