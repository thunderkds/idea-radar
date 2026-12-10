import type pg from "pg";
import { withTransaction } from "./pool.js";
import { clampLimit, escapeLike } from "./util.js";

/** Most skills one `listSkills` call returns. */
const MAX_SKILL_LIMIT = 100;
const MAX_ERROR_CHARS = 2000;

/** A skill as the scanner hands it over. The DB row type is plain on purpose: the domain type belongs to packages/skillhub. */
export interface SkillInput {
  /** Numeric GitHub repository id (stable across renames). */
  repo_id: number;
  /** Folder that holds SKILL.md, exact; "" for the repository root. */
  path: string;
  repo_full_name: string;
  /** Id of the `skill-hub/sources.json` entry that found it. */
  source: string;
  name: string;
  description: string;
  license_spdx: string | null;
  stars: number;
  pushed_at: Date;
  /** Last commit that touched the folder. */
  skill_updated_at: Date | null;
  /** 40 lower-case hex characters; the database refuses anything else. */
  commit_sha: string;
  score: number;
}

/** A skill as stored: the input plus its public id `<repo_id>:<path>` and the bookkeeping times (ISO-8601). */
export interface StoredSkill extends Omit<SkillInput, "pushed_at" | "skill_updated_at"> {
  id: string;
  pushed_at: string;
  skill_updated_at: string | null;
  first_seen: string;
  last_seen: string;
}

export interface ListSkillsOptions {
  /** Clamped to 1..100. */
  limit: number;
  /** Clamped to 0 or more. */
  offset: number;
  /** Case-insensitive substring of name, description or repo_full_name; blank means no filter. */
  q?: string;
}

/** What `recordScan` returns at the start; `upsertSkills` takes it, and `recordScan` takes it again to finish. */
export interface ScanHandle {
  id: number;
  /** The database clock at the start of the scan. */
  startedAt: Date;
}

export interface ScanResult {
  status: "ok" | "partial" | "failed";
  skillCount: number;
  error?: string;
}

/**
 * Postgres text cannot hold NUL; strip it so one hostile skill cannot abort a whole batch. Applied to
 * repo_full_name, source, name, description, license_spdx (and the scan error). NOT applied to `path` (it is a key,
 * so stripping could merge two skills) or `commit_sha`: a NUL there fails the batch.
 */
const noNul = (text: string): string => text.replaceAll("\u0000", "");

/**
 * One statement per skill. A seen skill gets every field replaced; `first_seen` only ever moves earlier and
 * `last_seen` only later, so the order scans arrive in does not matter. Both come from the scan's start.
 */
const UPSERT_SKILL = `
INSERT INTO skills (repo_id, path, repo_full_name, source, name, description, license_spdx, stars,
                    pushed_at, skill_updated_at, commit_sha, score, first_seen, last_seen)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13)
ON CONFLICT (repo_id, path) DO UPDATE SET
  repo_full_name   = EXCLUDED.repo_full_name,
  source           = EXCLUDED.source,
  name             = EXCLUDED.name,
  description      = EXCLUDED.description,
  license_spdx     = EXCLUDED.license_spdx,
  stars            = EXCLUDED.stars,
  pushed_at        = EXCLUDED.pushed_at,
  skill_updated_at = EXCLUDED.skill_updated_at,
  commit_sha       = EXCLUDED.commit_sha,
  score            = EXCLUDED.score,
  first_seen       = LEAST(skills.first_seen, EXCLUDED.first_seen),
  last_seen        = GREATEST(skills.last_seen, EXCLUDED.last_seen)`;

/**
 * Save a batch of skills in ONE transaction: any error rolls the whole batch back and is rethrown. The database
 * refuses a bad `commit_sha`, a NaN or infinite `score`, and negative `stars` or `repo_id`. The same key twice in a
 * batch is one row (the later entry wins). Writes `skills` only; the scan log is `recordScan`'s.
 */
export async function upsertSkills(pool: pg.Pool, skills: SkillInput[], scan: ScanHandle): Promise<void> {
  // Stable sort by key so two concurrent batches lock rows in the same order and cannot deadlock.
  const sorted = [...skills].sort((a, b) => a.repo_id - b.repo_id || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  await withTransaction(pool, async (client) => {
    for (const s of sorted) {
      await client.query(UPSERT_SKILL, [
        s.repo_id,
        s.path,
        noNul(s.repo_full_name),
        noNul(s.source),
        noNul(s.name),
        noNul(s.description),
        s.license_spdx === null ? null : noNul(s.license_spdx),
        s.stars,
        s.pushed_at,
        s.skill_updated_at,
        s.commit_sha,
        s.score,
        scan.startedAt,
      ]);
    }
  });
}

const COLUMNS = `repo_id, path, repo_full_name, source, name, description, license_spdx, stars,
  pushed_at, skill_updated_at, commit_sha, score, first_seen, last_seen`;

interface Row {
  repo_id: string;
  path: string;
  repo_full_name: string;
  source: string;
  name: string;
  description: string;
  license_spdx: string | null;
  stars: number;
  pushed_at: Date;
  skill_updated_at: Date | null;
  commit_sha: string;
  score: number;
  first_seen: Date;
  last_seen: Date;
}

function toSkill(row: Row): StoredSkill {
  // bigint comes back from the pg driver as a string; GitHub repository ids are far below 2^53.
  const repo_id = Number(row.repo_id);
  return {
    id: `${repo_id}:${row.path}`,
    repo_id,
    path: row.path,
    repo_full_name: row.repo_full_name,
    source: row.source,
    name: row.name,
    description: row.description,
    license_spdx: row.license_spdx,
    stars: row.stars,
    pushed_at: row.pushed_at.toISOString(),
    skill_updated_at: row.skill_updated_at ? row.skill_updated_at.toISOString() : null,
    commit_sha: row.commit_sha,
    score: row.score,
    first_seen: row.first_seen.toISOString(),
    last_seen: row.last_seen.toISOString(),
  };
}

/** Highest score first, ties by repo_full_name, then path, then repo_id. `q` is plain text: `%`, `_` and `\` match literally. */
export async function listSkills(pool: pg.Pool, opts: ListSkillsOptions): Promise<StoredSkill[]> {
  const limit = Math.min(MAX_SKILL_LIMIT, clampLimit(opts.limit));
  // Anything that is not a number (or truncates to NaN) is 0; Infinity and huge values stop at the cap.
  const whole = typeof opts.offset === "number" ? Math.trunc(opts.offset) : Number.NaN;
  const offset = Number.isNaN(whole) ? 0 : Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, whole));
  const q = typeof opts.q === "string" ? noNul(opts.q).trim() : undefined;
  const res = await pool.query<Row>(
    `SELECT ${COLUMNS} FROM skills
      WHERE ($1::text IS NULL
             OR name ILIKE '%' || $1::text || '%'
             OR description ILIKE '%' || $1::text || '%'
             OR repo_full_name ILIKE '%' || $1::text || '%')
      ORDER BY score DESC, repo_full_name, path, repo_id
      LIMIT $2 OFFSET $3`,
    [q ? escapeLike(q) : null, limit, offset],
  );
  return res.rows.map(toSkill);
}

/** `<repo_id>:<path>`: a canonical positive-or-zero integer, then everything after the first ':' is the path. */
const SKILL_ID = /^(0|[1-9]\d{0,15}):([\s\S]*)$/;

/** The skill with this public id, or null. An id that does not parse (or whose path holds NUL) is null with no query. */
export async function getSkill(pool: pg.Pool, id: string): Promise<StoredSkill | null> {
  const m = SKILL_ID.exec(id);
  if (!m || !Number.isSafeInteger(Number(m[1])) || m[2].includes("\u0000")) return null;
  const res = await pool.query<Row>(`SELECT ${COLUMNS} FROM skills WHERE repo_id = $1 AND path = $2`, [m[1], m[2]]);
  return res.rows[0] ? toSkill(res.rows[0]) : null;
}

/**
 * Log a scan. `recordScan(pool)` starts one (insert, `started_at` from the database clock) and returns the handle
 * for `upsertSkills`; `recordScan(pool, scan, result)` finishes it. Both run on the pool, outside the skills
 * transaction, so a failed batch can still be logged as `failed`.
 */
export async function recordScan(pool: pg.Pool): Promise<ScanHandle>;
export async function recordScan(pool: pg.Pool, scan: ScanHandle, result: ScanResult): Promise<void>;
export async function recordScan(pool: pg.Pool, scan?: ScanHandle, result?: ScanResult): Promise<ScanHandle | void> {
  if (scan === undefined && result === undefined) {
    const res = await pool.query<{ id: string; started_at: Date }>(
      "INSERT INTO skill_scans DEFAULT VALUES RETURNING id, started_at",
    );
    return { id: Number(res.rows[0].id), startedAt: res.rows[0].started_at };
  }
  if (scan === undefined || result === undefined) {
    throw new TypeError(
      "recordScan: pass both the scan handle and the result to finish a scan, or neither to start one",
    );
  }
  await pool.query(
    "UPDATE skill_scans SET finished_at = now(), status = $2, skill_count = $3, error = $4 WHERE id = $1",
    [
      scan.id,
      result.status,
      result.skillCount,
      result.error === undefined ? null : noNul(result.error).slice(0, MAX_ERROR_CHARS),
    ],
  );
}
