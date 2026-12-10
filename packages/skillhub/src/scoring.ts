import type { SkillCandidate } from "./types.js";

/** Share of the score each input carries. Must sum to 1. */
export const WEIGHTS = {
  stars: 0.3,
  recency: 0.3,
  license: 0.2,
  description: 0.1,
  name: 0.1,
} as const;

/** Cut-offs and scales the inputs use. */
export const THRESHOLDS = {
  /** Stars at (and above) this count give the full stars component; scaled by log10(1 + stars). */
  starsCap: 10_000,
  /** Updated this many days ago or less: full recency. */
  recencyFullDays: 30,
  /** Updated this many days ago or more: zero recency. Linear in between. */
  recencyZeroDays: 365,
  /** Description length (trimmed) that counts as a real description. */
  descriptionMinLength: 20,
  descriptionMaxLength: 1024,
  /** Share of the license component for a known permissive license, other SPDX id, or none. */
  licensePermissive: 1,
  licenseOther: 0.5,
  licenseNone: 0,
  /** SPDX ids counted as permissive (compared case-insensitively). */
  permissiveLicenses: [
    "MIT",
    "Apache-2.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "ISC",
    "Unlicense",
    "0BSD",
    "CC0-1.0",
    "Zlib",
  ],
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Each component returns a value in [0, 1]. */

function starsComponent(stars: number): number {
  if (typeof stars !== "number" || !(stars > 0)) return 0; // 0, negative, NaN, non-number
  return Math.min(1, Math.log10(1 + stars) / Math.log10(1 + THRESHOLDS.starsCap));
}

function recencyComponent(candidate: SkillCandidate, now: Date): number {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) return 0;
  const skillUpdatedAt = typeof candidate.skillUpdatedAt === "string" ? candidate.skillUpdatedAt.trim() : "";
  const updated = Date.parse(skillUpdatedAt !== "" ? skillUpdatedAt : candidate.pushedAt);
  if (Number.isNaN(updated)) return 0;
  const ageDays = (now.getTime() - updated) / DAY_MS;
  if (ageDays <= THRESHOLDS.recencyFullDays) return 1;
  if (ageDays >= THRESHOLDS.recencyZeroDays) return 0;
  return (THRESHOLDS.recencyZeroDays - ageDays) / (THRESHOLDS.recencyZeroDays - THRESHOLDS.recencyFullDays);
}

function licenseComponent(licenseSpdx: string | null): number {
  const id = typeof licenseSpdx === "string" ? licenseSpdx.trim() : "";
  if (id === "") return THRESHOLDS.licenseNone;
  const lower = id.toLowerCase();
  if (THRESHOLDS.permissiveLicenses.some((permissive) => permissive.toLowerCase() === lower)) {
    return THRESHOLDS.licensePermissive;
  }
  return THRESHOLDS.licenseOther;
}

function descriptionComponent(description: string): number {
  const length = typeof description === "string" ? description.trim().length : 0;
  return length >= THRESHOLDS.descriptionMinLength && length <= THRESHOLDS.descriptionMaxLength ? 1 : 0;
}

function nameComponent(name: string): number {
  return typeof name === "string" && name.trim() !== "" ? 1 : 0;
}

/**
 * Quality score of a skill, 0 to 100. Pure: the result depends only on the arguments;
 * `now` is passed in so the caller owns the clock. Never throws for a candidate object of JSON
 * values (string, number, null, missing fields) and any `now`; an invalid `now` gives zero recency.
 */
export function scoreSkill(candidate: SkillCandidate, now: Date): number {
  const total =
    WEIGHTS.stars * starsComponent(candidate.stars) +
    WEIGHTS.recency * recencyComponent(candidate, now) +
    WEIGHTS.license * licenseComponent(candidate.licenseSpdx) +
    WEIGHTS.description * descriptionComponent(candidate.description) +
    WEIGHTS.name * nameComponent(candidate.name);
  return Math.min(100, Math.max(0, total * 100));
}
