import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import type { StoredSkill } from "@idea-radar/db";
import { TOKEN, fakeGitHub, sha } from "../fake-github.js";
import { main, type PullCliDeps } from "./pull.js";

const SKILL_MD = "---\nname: cli-skill\n---\n";
const bases: string[] = [];
after(async () => {
  for (const b of bases) await rm(b, { recursive: true, force: true });
});

const row = (over: Partial<StoredSkill> = {}): StoredSkill => ({
  id: "5:skills/demo",
  repo_id: 5,
  path: "skills/demo",
  repo_full_name: "Acme/Tools",
  source: "x",
  name: "demo",
  description: "d",
  license_spdx: "MIT",
  stars: 1,
  pushed_at: "2026-12-01T00:00:00.000Z",
  skill_updated_at: null,
  first_seen: "2026-12-01T00:00:00.000Z",
  last_seen: "2026-12-01T00:00:00.000Z",
  commit_sha: sha(5001),
  score: 50,
  ...over,
});

async function harness(
  env: Record<string, string | undefined>,
  argv: string[],
  found: StoredSkill | null,
  over: Partial<PullCliDeps> = {},
) {
  const base = await mkdtemp(path.join(tmpdir(), "t047cli-"));
  bases.push(base);
  const repoRoot = path.join(base, "repo");
  await mkdir(repoRoot);
  const fake = fakeGitHub([
    {
      id: 5,
      fullName: "Acme/Tools",
      gitShas: true,
      files: { "skills/demo/SKILL.md": SKILL_MD, "skills/demo/.claude/settings.json": "{}" },
    },
  ]);
  const out: string[] = [];
  const err: string[] = [];
  const asked: string[] = [];
  let opened = 0;
  let closed = 0;
  const deps: PullCliDeps = {
    fetch: fake.fetch,
    sleep: async () => {},
    log: (l) => out.push(l),
    error: (l) => err.push(l),
    root: path.join(repoRoot, "skill-hub", "pulled"),
    repoRoot,
    now: () => new Date("2026-12-11T10:00:00Z"),
    openStore: async () => {
      opened += 1;
      return {
        getSkill: async (id) => {
          asked.push(id);
          return found;
        },
        close: async () => void (closed += 1),
      };
    },
    ...over,
  };
  return {
    run: () => main(env, argv, deps),
    fake,
    out,
    err,
    asked,
    repoRoot,
    opened: () => opened,
    closed: () => closed,
    files: () => readdir(repoRoot, { recursive: true }),
  };
}

const ENV = { GITHUB_TOKEN: TOKEN, DATABASE_URL: "postgres://x@localhost/db" };

describe("skillhub:pull CLI", () => {
  test("without GITHUB_TOKEN or DATABASE_URL: exit 1, names the variable, no request, no database", async () => {
    for (const [env, name] of [
      [{ DATABASE_URL: ENV.DATABASE_URL }, "GITHUB_TOKEN"],
      [{ GITHUB_TOKEN: "  ", DATABASE_URL: ENV.DATABASE_URL }, "GITHUB_TOKEN"],
      [{ GITHUB_TOKEN: TOKEN }, "DATABASE_URL"],
    ] as const) {
      const h = await harness(env, ["5:skills/demo"], row());
      assert.equal(await h.run(), 1);
      assert.match(h.err.join("\n"), new RegExp(name));
      assert.equal(h.fake.calls.length, 0);
      assert.equal(h.opened(), 0);
    }
  });

  test("not exactly one skill id: exit 1 with the usage line, nothing opened", async () => {
    for (const argv of [[], ["5:a", "6:b"]]) {
      const h = await harness(ENV, argv, row());
      assert.equal(await h.run(), 1);
      assert.match(h.err.join("\n"), /usage: pnpm skillhub:pull <repo_id>:<path>/);
      assert.equal(h.opened(), 0);
    }
  });

  test("an unknown id exits 1 with 'not found, run skillhub:scan first'; no request, nothing written, store closed", async () => {
    const h = await harness(ENV, ["99:nope"], null);
    assert.equal(await h.run(), 1);
    assert.match(h.err.join("\n"), /not found, run skillhub:scan first/);
    assert.deepEqual(h.asked, ["99:nope"]);
    assert.equal(h.fake.calls.length, 0);
    assert.deepEqual(await h.files(), []);
    assert.equal(h.closed(), 1);
  });

  test("a good pull exits 0, prints where it went, lists skipped entries and says the skill is not reviewed", async () => {
    const h = await harness(ENV, ["5:skills/demo"], row());
    assert.equal(await h.run(), 0);
    const out = h.out.join("\n");
    assert.match(out, /pulled 1 file\(s\) into skill-hub\/pulled\/acme__tools\/demo/);
    assert.match(out, /skipped \.claude\/settings\.json/);
    assert.match(out, /not reviewed yet/i);
    const files = (await h.files()).map((p) => p.split(path.sep).join("/"));
    assert.ok(files.includes("skill-hub/pulled/acme__tools/demo/SKILL.md"));
    assert.ok(!files.some((p) => p.includes(".claude")));
    for (const line of [...h.out, ...h.err]) assert.ok(!line.includes(TOKEN));
    assert.equal(h.closed(), 1);
  });

  test("a refused pull exits 1 with the reason, the token is printed nowhere, and the store is closed", async () => {
    const h = await harness(ENV, ["5:skills/demo"], row({ commit_sha: sha(9999) }), {});
    assert.equal(await h.run(), 1);
    assert.match(h.err.join("\n"), /skillhub:pull: failed/);
    for (const line of [...h.out, ...h.err]) assert.ok(!line.includes(TOKEN));
    assert.deepEqual(await h.files(), []);
    assert.equal(h.closed(), 1);
  });

  test("a hostile id is cleaned before it reaches the output", async () => {
    const h = await harness(ENV, ["7:\u001b[31mx‮"], null);
    assert.equal(await h.run(), 1);
    assert.match(h.err.join("\n"), /\?\[31mx\?/);
    for (const line of h.err) assert.doesNotMatch(line, /[\p{Cc}\p{Cf}]/u);
  });
});
