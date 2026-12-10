import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import type pg from "pg";
import {
  createPool,
  getSkill,
  listSkills,
  migrate,
  recordScan,
  saveSubmission,
  upsertSkills,
  type ListSkillsOptions,
  type SkillInput,
} from "./index.js";
import { TEST_TABLES, assertLoopbackDatabaseUrl } from "./util.js";

const url = process.env.TEST_DATABASE_URL;
if (url) assertLoopbackDatabaseUrl(url);
const skip = url
  ? false
  : "TEST_DATABASE_URL is not set: run `pnpm --filter @idea-radar/db test:server` and set TEST_DATABASE_URL=postgres://postgres:pg@localhost:55432/postgres";

const SHA = "a".repeat(40);
const T1 = new Date("2026-12-01T10:00:00.000Z");
const T2 = new Date("2026-12-05T10:00:00.000Z");

const skill = (repoId: number, path: string, over: Partial<SkillInput> = {}): SkillInput => ({
  repo_id: repoId,
  path,
  repo_full_name: `owner${repoId}/repo${repoId}`,
  source: "anthropics-skills",
  name: `Skill ${repoId}:${path}`,
  description: `Description of ${repoId}:${path}`,
  license_spdx: "MIT",
  stars: 10,
  pushed_at: new Date("2026-11-30T00:00:00.000Z"),
  skill_updated_at: new Date("2026-11-20T00:00:00.000Z"),
  commit_sha: SHA,
  score: 50,
  ...over,
});

/** A scan handle with a chosen start time, so first_seen / last_seen are predictable. */
const scanAt = (startedAt: Date) => ({ id: 0, startedAt });

describe("skills (needs TEST_DATABASE_URL)", { skip }, () => {
  let pool: pg.Pool;

  const reset = async () => {
    await pool.query(`DROP TABLE IF EXISTS ${TEST_TABLES.join(", ")}`);
    await migrate(pool);
  };
  const rows = async () => (await pool.query("SELECT * FROM skills ORDER BY repo_id, path")).rows;

  before(async () => {
    pool = createPool(url!);
    await reset();
  });
  after(async () => {
    await pool.end();
  });

  describe("migration 002", () => {
    test("fresh database: skills and skill_scans exist and schema_migrations lists 002_skills.sql", async () => {
      await pool.query(`DROP TABLE IF EXISTS ${TEST_TABLES.join(", ")}`);
      assert.deepEqual(await migrate(pool), ["001_ideas.sql", "002_skills.sql"]);
      const t = await pool.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('skills','skill_scans') ORDER BY 1",
      );
      assert.deepEqual(
        t.rows.map((r) => r.table_name),
        ["skill_scans", "skills"],
      );
      const m = await pool.query("SELECT name FROM schema_migrations ORDER BY name");
      assert.deepEqual(
        m.rows.map((r) => r.name),
        ["001_ideas.sql", "002_skills.sql"],
      );
    });

    test("up, the manual rollback from the header, up again; existing ideas data survives", async () => {
      await reset();
      await saveSubmission(pool, {
        schema_version: 1,
        date: "2026-11-10",
        routine: "daily",
        ideas: [{ id: "keep-me", title: "t", summary: "s", tags: ["x"], signals: [], related_repos: [] }],
      });
      // The rollback is the one documented in the migration header: take it from there, not from a copy.
      const header = await readFile(new URL("../migrations/002_skills.sql", import.meta.url), "utf8");
      const rollback = header.match(/^-- Rollback: (.+)$/m)?.[1];
      assert.ok(rollback, "the migration header documents the manual rollback on a line starting '-- Rollback: '");
      assert.equal(
        rollback,
        "DROP TABLE skills, skill_scans; DELETE FROM schema_migrations WHERE name = '002_skills.sql'",
      );
      await pool.query(rollback);
      const gone = await pool.query("SELECT to_regclass('skills') AS s, to_regclass('skill_scans') AS c");
      assert.deepEqual(gone.rows[0], { s: null, c: null });
      assert.equal((await pool.query("SELECT 1 FROM ideas WHERE id = 'keep-me'")).rowCount, 1);
      assert.deepEqual(await migrate(pool), ["002_skills.sql"]);
      assert.equal((await pool.query("SELECT 1 FROM ideas WHERE id = 'keep-me'")).rowCount, 1);
      assert.equal((await pool.query("SELECT count(*) FROM skills")).rows[0].count, "0");
    });

    test("columns and the (score DESC, repo_id, path) index exist as specified", async () => {
      await reset();
      const cols = await pool.query(
        "SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_name = 'skills' ORDER BY column_name",
      );
      const byName = Object.fromEntries(cols.rows.map((r) => [r.column_name, [r.data_type, r.is_nullable]]));
      assert.deepEqual(byName, {
        commit_sha: ["text", "NO"],
        description: ["text", "NO"],
        first_seen: ["timestamp with time zone", "NO"],
        last_seen: ["timestamp with time zone", "NO"],
        license_spdx: ["text", "YES"],
        name: ["text", "NO"],
        path: ["text", "NO"],
        pushed_at: ["timestamp with time zone", "NO"],
        repo_full_name: ["text", "NO"],
        repo_id: ["bigint", "NO"],
        score: ["real", "NO"],
        skill_updated_at: ["timestamp with time zone", "YES"],
        source: ["text", "NO"],
        stars: ["integer", "NO"],
      });
      const idx = await pool.query("SELECT indexdef FROM pg_indexes WHERE tablename = 'skills' ORDER BY indexname");
      assert.ok(idx.rows.some((r) => /\(score DESC, repo_id, path\)/.test(r.indexdef)));
      const pk = await pool.query(
        "SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey) WHERE i.indrelid = 'skills'::regclass AND i.indisprimary ORDER BY a.attname",
      );
      assert.deepEqual(
        pk.rows.map((r) => r.attname),
        ["path", "repo_id"],
      );
    });
  });

  describe("upsertSkills", () => {
    test("a new skill is stored; first_seen = last_seen = the scan's start", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "skills/a")], scanAt(T1));
      const got = await getSkill(pool, "1:skills/a");
      assert.deepEqual(got, {
        id: "1:skills/a",
        repo_id: 1,
        path: "skills/a",
        repo_full_name: "owner1/repo1",
        source: "anthropics-skills",
        name: "Skill 1:skills/a",
        description: "Description of 1:skills/a",
        license_spdx: "MIT",
        stars: 10,
        pushed_at: "2026-11-30T00:00:00.000Z",
        skill_updated_at: "2026-11-20T00:00:00.000Z",
        commit_sha: SHA,
        score: 50,
        first_seen: T1.toISOString(),
        last_seen: T1.toISOString(),
      });
    });

    test("second upsert of the same skill: one row, new stars and repo name, first_seen unchanged", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "skills/a", { stars: 10 })], scanAt(T1));
      await upsertSkills(
        pool,
        [
          skill(1, "skills/a", {
            stars: 99,
            repo_full_name: "renamed/repo",
            name: "New name",
            description: "New text",
            license_spdx: "Apache-2.0",
            commit_sha: "b".repeat(40),
            score: 77.5,
            pushed_at: new Date("2026-12-04T00:00:00.000Z"),
            skill_updated_at: null,
          }),
        ],
        scanAt(T2),
      );
      const all = await rows();
      assert.equal(all.length, 1, "a renamed repo is the same row, not a new one");
      const got = await getSkill(pool, "1:skills/a");
      assert.equal(got?.stars, 99);
      assert.equal(got?.repo_full_name, "renamed/repo");
      assert.equal(got?.name, "New name");
      assert.equal(got?.description, "New text");
      assert.equal(got?.license_spdx, "Apache-2.0");
      assert.equal(got?.commit_sha, "b".repeat(40));
      assert.equal(got?.score, 77.5);
      assert.equal(got?.pushed_at, "2026-12-04T00:00:00.000Z");
      assert.equal(got?.skill_updated_at, null);
      assert.equal(got?.first_seen, T1.toISOString());
      assert.equal(got?.last_seen, T2.toISOString());
    });

    test("a scan that started earlier than the stored times widens first_seen and keeps last_seen", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a")], scanAt(T2));
      await upsertSkills(pool, [skill(1, "a")], scanAt(T1));
      const got = await getSkill(pool, "1:a");
      assert.equal(got?.first_seen, T1.toISOString());
      assert.equal(got?.last_seen, T2.toISOString());
    });

    test("the same key twice in one batch gives one row; the later entry wins", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a", { stars: 1 }), skill(2, "b"), skill(1, "a", { stars: 2 })], scanAt(T1));
      const all = await rows();
      assert.equal(all.length, 2);
      assert.equal((await getSkill(pool, "1:a"))?.stars, 2);
    });

    test("an empty batch writes nothing and does not fail", async () => {
      await reset();
      await upsertSkills(pool, [], scanAt(T1));
      assert.equal((await rows()).length, 0);
    });

    test("one invalid row (commit_sha not 40 lowercase hex) refuses the batch and writes nothing", async () => {
      await reset();
      const batch = [skill(1, "a"), skill(2, "b", { commit_sha: "abc123" }), skill(3, "c")];
      await assert.rejects(upsertSkills(pool, batch, scanAt(T1)), /skills_commit_sha_check|check constraint/i);
      assert.equal((await rows()).length, 0);
    });

    test("the CHECK refuses 39 hex, 41 hex, non-hex and upper-case sha; 40 lowercase hex is accepted", async () => {
      await reset();
      for (const bad of ["a".repeat(39), "a".repeat(41), "g".repeat(40), "A".repeat(40), "", ` ${"a".repeat(39)}`]) {
        await assert.rejects(upsertSkills(pool, [skill(1, "a", { commit_sha: bad })], scanAt(T1)), /check constraint/i);
      }
      assert.equal((await rows()).length, 0);
      await upsertSkills(pool, [skill(1, "a", { commit_sha: "0123456789abcdef".repeat(2) + "01234567" })], scanAt(T1));
      assert.equal((await rows()).length, 1);
    });

    test("a failing second batch leaves the first batch's rows untouched", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a", { stars: 5 })], scanAt(T1));
      await assert.rejects(
        upsertSkills(pool, [skill(1, "a", { stars: 500 }), skill(2, "b", { commit_sha: "x" })], scanAt(T2)),
      );
      assert.equal((await getSkill(pool, "1:a"))?.stars, 5);
      assert.equal((await rows()).length, 1);
    });

    test("NUL: Postgres refuses it, so it is stripped from text fields instead of aborting the whole batch", async () => {
      await reset();
      await assert.rejects(pool.query("SELECT $1::text", ["a\u0000b"]), "Postgres text cannot hold NUL");
      await upsertSkills(
        pool,
        [
          skill(1, "a", {
            name: "na\u0000me",
            description: "de\u0000sc",
            repo_full_name: "o/r\u0000",
            source: "so\u0000urce",
            license_spdx: "MI\u0000T",
          }),
          skill(2, "b"),
        ],
        scanAt(T1),
      );
      const got = await getSkill(pool, "1:a");
      assert.equal(got?.name, "name");
      assert.equal(got?.description, "desc");
      assert.equal(got?.repo_full_name, "o/r");
      assert.equal(got?.source, "source");
      assert.equal(got?.license_spdx, "MIT");
      assert.equal((await rows()).length, 2);
    });

    test("NUL in path (not stripped: it is a key) fails the batch and writes nothing", async () => {
      await reset();
      await assert.rejects(upsertSkills(pool, [skill(1, "a"), skill(2, "b\u0000c")], scanAt(T1)));
      assert.equal((await rows()).length, 0);
    });

    test("NUL in commit_sha (not stripped) fails the batch and writes nothing", async () => {
      await reset();
      await assert.rejects(
        upsertSkills(pool, [skill(1, "a"), skill(2, "b", { commit_sha: `${"a".repeat(39)}\u0000` })], scanAt(T1)),
      );
      assert.equal((await rows()).length, 0);
    });

    test("a non-finite score (NaN, Infinity, -Infinity) is refused by skills_score_finite_check; the batch writes nothing", async () => {
      await reset();
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        await assert.rejects(
          upsertSkills(pool, [skill(1, "a"), skill(2, "b", { score: bad })], scanAt(T1)),
          /skills_score_finite_check/,
          String(bad),
        );
      }
      assert.equal((await rows()).length, 0);
      await upsertSkills(pool, [skill(1, "a", { score: -3.5 }), skill(2, "b", { score: 1e6 })], scanAt(T1));
      assert.equal(
        (await rows()).length,
        2,
        "negative and large finite scores are allowed: the scale is not this layer's",
      );
    });

    test("negative stars are refused by skills_stars_check; the batch writes nothing", async () => {
      await reset();
      await assert.rejects(
        upsertSkills(pool, [skill(1, "a"), skill(2, "b", { stars: -1 })], scanAt(T1)),
        /skills_stars_check/,
      );
      assert.equal((await rows()).length, 0);
      await upsertSkills(pool, [skill(1, "a", { stars: 0 })], scanAt(T1));
      assert.equal((await rows()).length, 1);
    });

    test("a negative repo_id is refused by skills_repo_id_check; the batch writes nothing", async () => {
      await reset();
      await assert.rejects(upsertSkills(pool, [skill(1, "a"), skill(-5, "b")], scanAt(T1)), /skills_repo_id_check/);
      assert.equal((await rows()).length, 0);
      await upsertSkills(pool, [skill(0, "a")], scanAt(T1));
      assert.equal((await rows()).length, 1);
    });

    test("hostile text is stored as is (quotes, SQL, markup, newlines), never interpreted", async () => {
      await reset();
      const nasty = "'; DROP TABLE skills; --\n<script>alert(1)</script> $1 %s ${x}\r\n";
      await upsertSkills(pool, [skill(1, "a", { name: nasty, description: nasty })], scanAt(T1));
      const got = await getSkill(pool, "1:a");
      assert.equal(got?.name, nasty);
      assert.equal(got?.description, nasty);
    });

    test("repo-root skill: path '' is stored and its public id is '<repo_id>:'", async () => {
      await reset();
      await upsertSkills(pool, [skill(42, "")], scanAt(T1));
      const got = await getSkill(pool, "42:");
      assert.equal(got?.id, "42:");
      assert.equal(got?.path, "");
      assert.equal((await listSkills(pool, { limit: 10, offset: 0 }))[0].id, "42:");
    });

    test("a path with spaces, unicode and mixed case stays exact (no trim, no lower-case)", async () => {
      await reset();
      const path = " Skills/Mon Skill é 日本 /SKILL ";
      await upsertSkills(pool, [skill(7, path), skill(7, path.trim())], scanAt(T1));
      assert.equal((await rows()).length, 2, "the padded and the trimmed path are different skills");
      const got = await getSkill(pool, `7:${path}`);
      assert.equal(got?.path, path);
      assert.equal(got?.id, `7:${path}`);
    });

    test("a skill without a license (NULL) is stored and listed, not dropped", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a", { license_spdx: null })], scanAt(T1));
      const list = await listSkills(pool, { limit: 10, offset: 0 });
      assert.equal(list.length, 1);
      assert.equal(list[0].license_spdx, null);
    });

    test("a large repo_id (beyond 32 bits) round-trips as a number", async () => {
      await reset();
      await upsertSkills(pool, [skill(1_234_567_890_123, "a")], scanAt(T1));
      const got = await getSkill(pool, "1234567890123:a");
      assert.equal(got?.repo_id, 1_234_567_890_123);
      assert.equal(typeof got?.repo_id, "number");
    });

    test("it writes no skill_scans row", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a")], scanAt(T1));
      assert.equal((await pool.query("SELECT count(*) FROM skill_scans")).rows[0].count, "0");
    });

    // This proves the property only on real Postgres: PGlite runs one query at a time and does not interleave
    // the two transactions, so here it passes even without the sorted lock order.
    test("concurrent batches of the same keys in opposite order do not deadlock", async () => {
      await reset();
      const fwd = Array.from({ length: 30 }, (_, i) => skill(1, `p${String(i).padStart(2, "0")}`, { stars: 1 }));
      const rev = [...fwd].reverse().map((s) => ({ ...s, stars: 2 }));
      await Promise.all([upsertSkills(pool, fwd, scanAt(T1)), upsertSkills(pool, rev, scanAt(T2))]);
      const got = await rows();
      assert.equal(got.length, 30);
      assert.equal(new Set(got.map((r) => r.stars)).size, 1, "each batch lands whole, never interleaved");
    });
  });

  describe("listSkills", () => {
    before(async () => {
      await reset();
      await upsertSkills(
        pool,
        [
          skill(1, "z-low", { score: 10, name: "Low", repo_full_name: "b/low" }),
          skill(2, "top", {
            score: 90,
            name: "Top Skill",
            description: "Does 100% of the work_a",
            repo_full_name: "c/top",
          }),
          skill(3, "tie-b", { score: 50, repo_full_name: "a/tie", name: "Tie B" }),
          skill(3, "tie-a", { score: 50, repo_full_name: "a/tie", name: "Tie A" }),
          skill(4, "tie-c", { score: 50, repo_full_name: "0/first", name: "Tie C", license_spdx: null }),
          skill(5, "q", { score: 5, name: 'O\'Brien "quoted"', description: "plain" }),
        ],
        scanAt(T1),
      );
    });

    test("sorted by score DESC, ties by repo_full_name then path", async () => {
      const all = await listSkills(pool, { limit: 10, offset: 0 });
      assert.deepEqual(
        all.map((s) => s.id),
        ["2:top", "4:tie-c", "3:tie-a", "3:tie-b", "1:z-low", "5:q"],
      );
    });

    test("limit and offset page through the list", async () => {
      assert.deepEqual(
        (await listSkills(pool, { limit: 2, offset: 0 })).map((s) => s.id),
        ["2:top", "4:tie-c"],
      );
      assert.deepEqual(
        (await listSkills(pool, { limit: 2, offset: 2 })).map((s) => s.id),
        ["3:tie-a", "3:tie-b"],
      );
      assert.deepEqual(await listSkills(pool, { limit: 2, offset: 100 }), []);
    });

    test("limit above 100 is capped at 100; limit 0 or negative becomes 1; NaN becomes the default", async () => {
      await reset();
      await upsertSkills(
        pool,
        Array.from({ length: 130 }, (_, i) => skill(1, `p${String(i).padStart(3, "0")}`, { score: i })),
        scanAt(T1),
      );
      assert.equal((await listSkills(pool, { limit: 1_000_000, offset: 0 })).length, 100);
      assert.equal((await listSkills(pool, { limit: 101, offset: 0 })).length, 100);
      assert.equal((await listSkills(pool, { limit: 0, offset: 0 })).length, 1);
      assert.equal((await listSkills(pool, { limit: -5, offset: 0 })).length, 1);
      assert.equal((await listSkills(pool, { limit: Number.NaN, offset: 0 })).length, 20);
      assert.equal((await listSkills(pool, { limit: 3.9, offset: 0 })).length, 3);
    });

    test("a negative or non-numeric offset is clamped to 0, not passed to SQL", async () => {
      const first = (await listSkills(pool, { limit: 3, offset: 0 })).map((s) => s.id);
      assert.deepEqual(
        (await listSkills(pool, { limit: 3, offset: -10 })).map((s) => s.id),
        first,
      );
      assert.deepEqual(
        (await listSkills(pool, { limit: 3, offset: Number.NaN })).map((s) => s.id),
        first,
      );
      assert.deepEqual(
        (await listSkills(pool, { limit: 3, offset: 1.9 })).map((s) => s.id),
        (await listSkills(pool, { limit: 4, offset: 0 })).slice(1).map((s) => s.id),
      );
    });

    test("a huge offset (1e21, 2**63, Infinity) is clamped and returns an empty page, not a Postgres error", async () => {
      for (const offset of [1e21, 2 ** 63, Number.MAX_SAFE_INTEGER, Number.POSITIVE_INFINITY]) {
        assert.deepEqual(await listSkills(pool, { limit: 5, offset }), [], String(offset));
      }
    });

    test("an offset that is missing, undefined, null, a string, an object or a bigint is 0, not an error", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a", { score: 2 }), skill(2, "b", { score: 1 })], scanAt(T1));
      const first = (await listSkills(pool, { limit: 5, offset: 0 })).map((s) => s.id);
      assert.equal(first.length, 2);
      const list = (opts: unknown) => listSkills(pool, opts as ListSkillsOptions);
      for (const offset of [undefined, null, "abc", "1", {}, [], 1n, true]) {
        assert.deepEqual(
          (await list({ limit: 5, offset })).map((s) => s.id),
          first,
          String(typeof offset),
        );
      }
      assert.deepEqual(
        (await list({ limit: 5 })).map((s) => s.id),
        first,
        "no offset key",
      );
      for (const offset of [-0, 1.9, Number.NEGATIVE_INFINITY, Number.NaN]) {
        assert.equal((await list({ limit: 5, offset })).length, offset === 1.9 ? 1 : 2, String(offset));
      }
    });

    test("a q that is null or a number is no filter, not an error", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a"), skill(2, "b")], scanAt(T1));
      const list = (opts: unknown) => listSkills(pool, opts as ListSkillsOptions);
      assert.equal((await list({ limit: 5, offset: 0, q: null })).length, 2);
      assert.equal((await list({ limit: 5, offset: 0, q: 5 })).length, 2);
    });

    test("a NUL in q does not throw (it is stripped before the match)", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "a", { name: "ab" }), skill(2, "b", { name: "zz" })], scanAt(T1));
      assert.deepEqual(
        (await listSkills(pool, { limit: 10, offset: 0, q: "a\u0000b" })).map((s) => s.id),
        ["1:a"],
      );
      assert.equal(
        (await listSkills(pool, { limit: 10, offset: 0, q: "\u0000" })).length,
        2,
        "only NUL = blank = no filter",
      );
    });

    test("ties on score, repo_full_name and path are ordered by repo_id, so paging is deterministic", async () => {
      await reset();
      await upsertSkills(
        pool,
        [9, 3, 7, 1].map((id) => skill(id, "same", { repo_full_name: "same/name", score: 1 })),
        scanAt(T1),
      );
      // With skills_score_idx the planner already returns equal scores in repo_id order, which would hide a missing
      // `repo_id` key. Without the index the order is the table's physical order, and rewriting repo 1 moves its row
      // to the end, so only the explicit ORDER BY key keeps it first. (The next reset() recreates the index.)
      await pool.query("DROP INDEX skills_score_idx");
      await upsertSkills(pool, [skill(1, "same", { repo_full_name: "same/name", score: 1 })], scanAt(T2));
      assert.deepEqual(
        (await listSkills(pool, { limit: 10, offset: 0 })).map((s) => s.repo_id),
        [1, 3, 7, 9],
      );
    });

    test("q: case-insensitive over name, description and repo name; blank q lists everything", async () => {
      await reset();
      await upsertSkills(
        pool,
        [
          skill(1, "a", { name: "Alpha Tool", description: "x", repo_full_name: "o/r1" }),
          skill(2, "b", { name: "b", description: "mentions ALPHA here", repo_full_name: "o/r2" }),
          skill(3, "c", { name: "c", description: "x", repo_full_name: "AlphaOrg/repo" }),
          skill(4, "d", { name: "d", description: "x", repo_full_name: "o/r4" }),
        ],
        scanAt(T1),
      );
      const ids = async (q?: string) => (await listSkills(pool, { limit: 10, offset: 0, q })).map((s) => s.id).sort();
      assert.deepEqual(await ids("alpha"), ["1:a", "2:b", "3:c"]);
      assert.deepEqual(await ids("  ALPHA  "), ["1:a", "2:b", "3:c"]);
      assert.deepEqual(await ids("r4"), ["4:d"]);
      assert.deepEqual(await ids("nothing-like-this"), []);
      assert.deepEqual(await ids(""), ["1:a", "2:b", "3:c", "4:d"]);
      assert.deepEqual(await ids("   "), ["1:a", "2:b", "3:c", "4:d"]);
      assert.deepEqual(await ids(undefined), ["1:a", "2:b", "3:c", "4:d"]);
    });

    test("q: %, _, backslash, quotes and SQL are plain text", async () => {
      await reset();
      await upsertSkills(
        pool,
        [
          skill(1, "a", { name: "100% done", description: "snake_case name" }),
          skill(2, "b", { name: 'O\'Brien "q"', description: "back\\slash" }),
          skill(3, "c", { name: "plain", description: "plain" }),
        ],
        scanAt(T1),
      );
      const ids = async (q: string) => (await listSkills(pool, { limit: 10, offset: 0, q })).map((s) => s.id);
      assert.deepEqual(await ids("%"), ["1:a"], "a lone % is not 'match all'");
      assert.deepEqual(await ids("100%"), ["1:a"]);
      assert.deepEqual(await ids("snake_case"), ["1:a"]);
      assert.deepEqual(await ids("snake-case"), []);
      assert.deepEqual(await ids("snak_ case"), [], "_ is not a wildcard");
      assert.deepEqual(await ids("back\\slash"), ["2:b"]);
      assert.deepEqual(await ids("\\"), ["2:b"]);
      assert.deepEqual(await ids('o\'brien "q"'), ["2:b"]);
      assert.deepEqual(await ids("'; DROP TABLE skills; --"), []);
      assert.equal((await rows()).length, 3, "skills table intact");
    });
  });

  describe("getSkill", () => {
    const explodingPool = {
      query: () => {
        throw new Error("a query was sent");
      },
      connect: () => {
        throw new Error("a connection was taken");
      },
    } as unknown as pg.Pool;

    test("an id that does not parse returns null without a query", async () => {
      for (const id of [
        "abc",
        "",
        ":",
        ":x",
        "12",
        "-1:x",
        "1.5:x",
        "1e3:x",
        "0x10:x",
        "007:x",
        " 7:x",
        "99999999999999999999:x",
        "1:a\u0000b",
      ]) {
        assert.equal(await getSkill(explodingPool, id), null, JSON.stringify(id));
      }
    });

    test("a well-formed id that is not stored returns null", async () => {
      await reset();
      assert.equal(await getSkill(pool, "999:nope"), null);
      assert.equal(await getSkill(pool, "0:"), null);
    });

    test("the path may contain ':' (only the first ':' separates)", async () => {
      await reset();
      await upsertSkills(pool, [skill(5, "a:b:c")], scanAt(T1));
      assert.equal((await getSkill(pool, "5:a:b:c"))?.path, "a:b:c");
    });

    test("the same folder path in two repos are two skills", async () => {
      await reset();
      await upsertSkills(pool, [skill(1, "skills/x", { stars: 1 }), skill(2, "skills/x", { stars: 2 })], scanAt(T1));
      assert.equal((await getSkill(pool, "1:skills/x"))?.stars, 1);
      assert.equal((await getSkill(pool, "2:skills/x"))?.stars, 2);
    });
  });

  describe("recordScan", () => {
    const scans = async () => (await pool.query("SELECT * FROM skill_scans ORDER BY id")).rows;

    test("start returns { id, startedAt } and writes an open row (no status, no finish time)", async () => {
      await reset();
      const scan = await recordScan(pool);
      assert.equal(typeof scan.id, "number");
      assert.ok(scan.startedAt instanceof Date);
      const [row] = await scans();
      assert.equal(Number(row.id), scan.id);
      assert.equal(row.started_at.toISOString(), scan.startedAt.toISOString());
      assert.equal(row.finished_at, null);
      assert.equal(row.status, null);
      assert.equal(row.skill_count, 0);
      assert.equal(row.error, null);
    });

    test("finish records status, count and finish time", async () => {
      await reset();
      const scan = await recordScan(pool);
      await recordScan(pool, scan, { status: "ok", skillCount: 12 });
      const [row] = await scans();
      assert.equal(row.status, "ok");
      assert.equal(row.skill_count, 12);
      assert.equal(row.error, null);
      assert.ok(row.finished_at instanceof Date);
      assert.ok(row.finished_at >= row.started_at);
    });

    test("partial and failed carry an error text; NUL is stripped and the text is capped at 2000", async () => {
      await reset();
      const a = await recordScan(pool);
      const b = await recordScan(pool);
      assert.notEqual(a.id, b.id);
      await recordScan(pool, a, { status: "partial", skillCount: 3, error: "rate limited" });
      await recordScan(pool, b, { status: "failed", skillCount: 0, error: `bad\u0000${"x".repeat(10_000)}` });
      const [ra, rb] = await scans();
      assert.deepEqual([ra.status, ra.skill_count, ra.error], ["partial", 3, "rate limited"]);
      assert.equal(rb.status, "failed");
      assert.equal(rb.error.length, 2000);
      assert.ok(!rb.error.includes("\u0000"));
    });

    test("a half-supplied call throws TypeError and writes nothing (it does not start a scan)", async () => {
      await reset();
      const scan = await recordScan(pool);
      const before = (await scans()).length;
      const call = recordScan as unknown as (...a: unknown[]) => Promise<unknown>;
      await assert.rejects(call(pool, scan), TypeError);
      await assert.rejects(call(pool, undefined, { status: "ok", skillCount: 1 }), TypeError);
      assert.equal((await scans()).length, before);
      assert.equal((await scans())[0].status, null);
    });

    test("a status outside ok/partial/failed is refused by the DB", async () => {
      await reset();
      const scan = await recordScan(pool);
      await assert.rejects(
        recordScan(pool, scan, { status: "running" as unknown as "ok", skillCount: 0 }),
        /check constraint/i,
      );
      assert.equal((await scans())[0].status, null);
    });

    test("finish touches only its own scan row", async () => {
      await reset();
      const a = await recordScan(pool);
      await recordScan(pool);
      await recordScan(pool, a, { status: "ok", skillCount: 1 });
      const [ra, rb] = await scans();
      assert.equal(ra.status, "ok");
      assert.equal(rb.status, null);
    });

    test("a scan handle from recordScan drives upsertSkills timestamps end to end", async () => {
      await reset();
      const scan = await recordScan(pool);
      await upsertSkills(pool, [skill(1, "a")], scan);
      await recordScan(pool, scan, { status: "ok", skillCount: 1 });
      const got = await getSkill(pool, "1:a");
      assert.equal(got?.first_seen, scan.startedAt.toISOString());
      assert.equal(got?.last_seen, scan.startedAt.toISOString());
    });
  });
});
