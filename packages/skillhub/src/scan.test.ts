import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ScanHandle, ScanResult, SkillInput } from "@idea-radar/db";
import { GithubError } from "./github.js";
import { COMMIT_DATE, TOKEN, fakeClient, fakeGitHub, sha, type FakeRepo } from "./fake-github.js";
import { runScan, scanSources, type ScanStore } from "./scan.js";
import type { Source } from "./sources.js";

const NOW = new Date("2026-12-10T12:00:00Z");
const skillMd = (name: string, description = "A useful skill for testing the scan flow.") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`;

const repoSource = (repo: string, id = "r"): Source => ({ id, kind: "repo", repo });
const topicSource = (topic: string, maxRepos = 10, id = "t"): Source => ({ id, kind: "topic", topic, maxRepos });

const repo = (over: Partial<FakeRepo> & { id: number; fullName: string }): FakeRepo => ({ stars: 120, ...over });

async function scan(
  repos: FakeRepo[],
  sources: Source[],
  options: Parameters<typeof fakeGitHub>[1] & { reserve?: number } = {},
) {
  const fake = fakeGitHub(repos, options);
  const { client, sleeps } = fakeClient(fake, { reserve: options.reserve });
  const logs: string[] = [];
  const outcome = await scanSources(client, sources, { log: (line) => logs.push(line) });
  return { outcome, fake, logs, sleeps };
}

describe("scanSources: repo entry", () => {
  test("two skills are found with the pinned SHA, license, stars, dates and source", async () => {
    const r = repo({
      id: 7,
      fullName: "owner/skills",
      stars: 321,
      license: "Apache-2.0",
      pushedAt: "2026-12-02T03:04:05Z",
      files: { "a/SKILL.md": skillMd("alpha"), "b/SKILL.md": skillMd("beta"), "README.md": "# readme" },
      commitDates: { a: "2026-11-01T00:00:00Z" },
    });
    const { outcome, fake } = await scan([r], [repoSource("owner/skills", "my-src")]);
    assert.equal(outcome.status, "ok");
    assert.deepEqual(
      outcome.skills.map((s) => s.path),
      ["a", "b"],
    );
    const a = outcome.skills[0];
    assert.deepEqual(a, {
      repoId: 7,
      repoFullName: "owner/skills",
      path: "a",
      source: "my-src",
      name: "alpha",
      description: "A useful skill for testing the scan flow.",
      licenseSpdx: "Apache-2.0",
      stars: 321,
      pushedAt: "2026-12-02T03:04:05Z",
      skillUpdatedAt: "2026-11-01T00:00:00Z",
      commitSha: sha(7001),
    });
    assert.equal(outcome.skills[1].skillUpdatedAt, COMMIT_DATE);
    // SKILL.md is read once per skill, never the README
    assert.equal(fake.calls.filter((c) => c.url.includes("/git/blobs/")).length, 2);
  });

  test("a license of null stays null; NOASSERTION is kept as GitHub reports it", async () => {
    const files = { "a/SKILL.md": skillMd("a") };
    const { outcome } = await scan(
      [
        repo({ id: 1, fullName: "o/none", license: null, files }),
        repo({ id: 2, fullName: "o/other", license: "NOASSERTION", files }),
      ],
      [repoSource("o/none", "x"), repoSource("o/other", "y")],
    );
    assert.deepEqual(
      outcome.skills.map((s) => s.licenseSpdx),
      [null, "NOASSERTION"],
    );
  });

  test("nested and root SKILL.md: path is the folder, '' for the root; the root's name falls back to the repo name", async () => {
    const r = repo({
      id: 3,
      fullName: "o/mono",
      files: {
        "SKILL.md": "no frontmatter at all",
        "tools/deep/er/SKILL.md": skillMd("deep"),
        "tools/deep/er/helper.md": "x",
      },
    });
    const { outcome } = await scan([r], [repoSource("o/mono")]);
    assert.deepEqual(
      outcome.skills.map((s) => [s.path, s.name]),
      [
        ["", "mono"],
        ["tools/deep/er", "deep"],
      ],
    );
  });

  test("only the exact name SKILL.md counts; other spellings are ignored and logged once per repo", async () => {
    const r = repo({
      id: 4,
      fullName: "o/case",
      files: {
        "a/SKILL.md": skillMd("a"),
        "b/skill.md": skillMd("b"),
        "c/Skill.md": skillMd("c"),
        "d/SKILL.md.bak": "x",
        "e/SKILL.mdx": "x",
      },
    });
    const { outcome, logs } = await scan([r], [repoSource("o/case")]);
    assert.deepEqual(
      outcome.skills.map((s) => s.path),
      ["a"],
    );
    assert.equal(logs.filter((l) => /ignored/i.test(l)).length, 1);
    assert.match(logs.filter((l) => /ignored/i.test(l))[0], /o\/case/);
  });

  test("a SKILL.md symlink is skipped", async () => {
    const fake = fakeGitHub([repo({ id: 5, fullName: "o/link", files: { "a/SKILL.md": "x" } })], {
      intercept: (url) => {
        if (!url.pathname.includes("/git/trees/")) return undefined;
        return new Response(
          JSON.stringify({
            truncated: false,
            tree: [{ path: "a/SKILL.md", mode: "120000", type: "blob", sha: sha(9), size: 5 }],
          }),
        );
      },
    });
    const { client } = fakeClient(fake);
    const logs: string[] = [];
    const out = await scanSources(client, [repoSource("o/link")], { log: (l) => logs.push(l) });
    assert.deepEqual(out.skills, []);
    assert.ok(logs.some((l) => /symlink/i.test(l)));
  });

  test("SKILL.md over 64 KB (as the tree reports it) is skipped, logged, and never downloaded", async () => {
    const r = repo({
      id: 6,
      fullName: "o/big",
      files: { "big/SKILL.md": skillMd("big"), "ok/SKILL.md": skillMd("ok") },
      treeSizes: { "big/SKILL.md": 64 * 1024 + 1 },
    });
    const { outcome, fake, logs } = await scan([r], [repoSource("o/big")]);
    assert.deepEqual(
      outcome.skills.map((s) => s.path),
      ["ok"],
    );
    assert.equal(outcome.status, "ok");
    assert.equal(fake.calls.filter((c) => c.url.includes("/git/blobs/")).length, 1);
    assert.ok(logs.some((l) => /big/.test(l) && /64 KB|too large|over/i.test(l)));
  });

  test("SKILL.md over 64 KB in the bytes, though the tree said small, is skipped too", async () => {
    const r = repo({
      id: 6,
      fullName: "o/liar",
      files: { "x/SKILL.md": skillMd("x") + "a".repeat(70_000) },
      treeSizes: { "x/SKILL.md": 10 },
    });
    const { outcome } = await scan([r], [repoSource("o/liar")]);
    assert.deepEqual(outcome.skills, []);
  });

  for (const [label, text] of [
    ["no frontmatter", "# just a heading\n"],
    ["frontmatter never closed", "---\nname: x\ndescription: y\n"],
    ["invalid YAML", "---\nname: [unclosed\n  : :\n---\nbody"],
    ["frontmatter that is a list", "---\n- a\n- b\n---\n"],
    ["name and description that are not text", "---\nname: [1, 2]\ndescription: {a: 1}\n---\n"],
    ["an empty file", ""],
  ] as const) {
    test(`bad frontmatter (${label}): the skill is kept, name = folder name, description empty`, async () => {
      const r = repo({ id: 8, fullName: "o/bad", files: { "my-skill/SKILL.md": text } });
      const { outcome } = await scan([r], [repoSource("o/bad")]);
      assert.equal(outcome.skills.length, 1);
      assert.equal(outcome.skills[0].name, "my-skill");
      assert.equal(outcome.skills[0].description, "");
    });
  }

  test("CRLF line endings and a BOM still parse", async () => {
    const r = repo({
      id: 9,
      fullName: "o/crlf",
      files: { "s/SKILL.md": "﻿---\r\nname: crlf-skill\r\ndescription: fine\r\n---\r\nbody" },
    });
    const { outcome } = await scan([r], [repoSource("o/crlf")]);
    assert.equal(outcome.skills[0].name, "crlf-skill");
    assert.equal(outcome.skills[0].description, "fine");
  });

  test("name present but description missing: name kept, description empty", async () => {
    const r = repo({ id: 10, fullName: "o/half", files: { "s/SKILL.md": "---\nname: only-name\n---\n" } });
    const { outcome } = await scan([r], [repoSource("o/half")]);
    assert.equal(outcome.skills[0].name, "only-name");
    assert.equal(outcome.skills[0].description, "");
  });

  test("a description over 1024 characters is cut to 1024, not rejected", async () => {
    const r = repo({ id: 11, fullName: "o/long", files: { "s/SKILL.md": skillMd("s", "d".repeat(5000)) } });
    const { outcome } = await scan([r], [repoSource("o/long")]);
    assert.equal(outcome.skills[0].description.length, 1024);
  });

  test("non-UTF-8 bytes are replaced, not fatal", async () => {
    const head = new TextEncoder().encode("---\nname: bytes\ndescription: caf");
    const tail = new TextEncoder().encode("\n---\n");
    const bytes = new Uint8Array([...head, 0xff, 0xfe, 0xc3, ...tail]);
    const r = repo({ id: 12, fullName: "o/bytes", files: { "s/SKILL.md": bytes } });
    const { outcome } = await scan([r], [repoSource("o/bytes")]);
    assert.equal(outcome.skills[0].name, "bytes");
    assert.ok(outcome.skills[0].description.includes("�"));
  });

  test("YAML is data: custom tags, anchors and an alias bomb never run code or blow up", async () => {
    const bomb = [
      "a: &a [x, x, x, x, x, x, x, x, x]",
      "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]",
      "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]",
      "d: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c]",
      "e: &e [*d, *d, *d, *d, *d, *d, *d, *d, *d]",
    ].join("\n");
    const files = {
      "tag/SKILL.md":
        '---\nname: !!js/function "function(){ globalThis.pwned = 1 }"\ndescription: !!python/object/apply:os.system ["echo hi"]\n---\n',
      "anchor/SKILL.md": "---\nname: &n shared\ndescription: *n\n---\n",
      "bomb/SKILL.md": `---\n${bomb}\nname: bomb\n---\n`,
    };
    const { outcome } = await scan([repo({ id: 13, fullName: "o/yaml", files })], [repoSource("o/yaml")]);
    assert.equal((globalThis as Record<string, unknown>).pwned, undefined);
    assert.equal(outcome.skills.length, 3);
    for (const s of outcome.skills) {
      assert.equal(typeof s.name, "string");
      assert.equal(typeof s.description, "string");
    }
    const byPath = Object.fromEntries(outcome.skills.map((s) => [s.path, s]));
    assert.equal(byPath.tag.name, "tag"); // a tagged value is not text we trust: fall back to the folder name
    assert.equal(byPath.anchor.name, "shared");
  });

  test("a skill whose last-commit lookup fails keeps skillUpdatedAt null", async () => {
    const r = repo({ id: 14, fullName: "o/nocommit", files: { "s/SKILL.md": skillMd("s") } });
    const { outcome } = await scan([r], [repoSource("o/nocommit")], {
      intercept: (url) => (url.pathname.endsWith("/commits") ? new Response("{}", { status: 500 }) : undefined),
    });
    assert.equal(outcome.skills.length, 1);
    assert.equal(outcome.skills[0].skillUpdatedAt, null);
  });
});

describe("scanSources: skipped repositories", () => {
  test("archived, disabled, missing and empty repositories are skipped and logged; the scan goes on", async () => {
    const good = repo({ id: 20, fullName: "o/good", files: { "s/SKILL.md": skillMd("s") } });
    const repos = [
      repo({ id: 21, fullName: "o/archived", archived: true, files: { "s/SKILL.md": skillMd("x") } }),
      repo({ id: 22, fullName: "o/disabled", disabled: true, files: { "s/SKILL.md": skillMd("x") } }),
      repo({ id: 23, fullName: "o/missing", missing: true }),
      repo({ id: 24, fullName: "o/empty", empty: true }),
      good,
    ];
    const sources = ["o/archived", "o/disabled", "o/missing", "o/empty", "o/good"].map((r) =>
      repoSource(r, r.replace("/", "-")),
    );
    const { outcome, logs } = await scan(repos, sources);
    assert.deepEqual(
      outcome.skills.map((s) => s.repoFullName),
      ["o/good"],
    );
    assert.equal(outcome.status, "ok");
    for (const name of ["o/archived", "o/disabled", "o/missing", "o/empty"]) {
      assert.ok(
        logs.some((l) => l.includes(name) && /skip/i.test(l)),
        `no skip log for ${name}`,
      );
    }
  });

  test("an unexpected error on one repository (HTTP 500) is logged, the scan goes on, and the status is partial", async () => {
    const repos = [
      repo({ id: 30, fullName: "o/broken", files: { "s/SKILL.md": skillMd("x") } }),
      repo({ id: 31, fullName: "o/fine", files: { "s/SKILL.md": skillMd("y") } }),
    ];
    const { outcome } = await scan(repos, [repoSource("o/broken", "a"), repoSource("o/fine", "b")], {
      intercept: (url) => (url.pathname === "/repos/o/broken" ? new Response("{}", { status: 500 }) : undefined),
    });
    assert.deepEqual(
      outcome.skills.map((s) => s.repoFullName),
      ["o/fine"],
    );
    assert.equal(outcome.status, "partial");
  });

  test("a truncated tree is logged and makes the scan partial; the skills seen are kept", async () => {
    const r = repo({ id: 32, fullName: "o/trunc", truncated: true, files: { "s/SKILL.md": skillMd("s") } });
    const { outcome, logs } = await scan([r], [repoSource("o/trunc")]);
    assert.equal(outcome.status, "partial");
    assert.equal(outcome.skills.length, 1);
    assert.ok(logs.some((l) => /truncated/i.test(l) && l.includes("o/trunc")));
  });

  test("a rejected token (401) ends the scan with an error", async () => {
    const r = repo({ id: 33, fullName: "o/auth", files: { "s/SKILL.md": skillMd("s") } });
    await assert.rejects(
      scan([r], [repoSource("o/auth")], {
        intercept: () => new Response(JSON.stringify({ message: `Bad credentials ${TOKEN}` }), { status: 401 }),
      }),
      (err: unknown) => err instanceof GithubError && err.status === 401 && !err.message.includes(TOKEN),
    );
  });
});

describe("scanSources: topic entry", () => {
  test("searches by topic sorted by stars, capped at maxRepos, and scans each repository; forks keep their own repo_id", async () => {
    const files = { "s/SKILL.md": skillMd("s") };
    const repos = [
      repo({ id: 40, fullName: "a/one", files }),
      repo({ id: 41, fullName: "b/fork-of-one", fork: true, files }),
      repo({ id: 42, fullName: "c/three", files }),
    ];
    const { outcome, fake } = await scan(repos, [topicSource("claude-skills", 2, "topic-1")], {
      topics: { "claude-skills": ["a/one", "b/fork-of-one", "c/three"] },
    });
    const search = fake.calls.map((c) => new URL(c.url)).find((u) => u.pathname === "/search/repositories");
    assert.ok(search);
    assert.equal(search.searchParams.get("q"), "topic:claude-skills");
    assert.equal(search.searchParams.get("sort"), "stars");
    assert.equal(search.searchParams.get("order"), "desc");
    assert.equal(search.searchParams.get("per_page"), "2");
    assert.deepEqual(
      outcome.skills.map((s) => [s.repoId, s.source]),
      [
        [40, "topic-1"],
        [41, "topic-1"],
      ],
    );
  });

  test("a repository listed twice (repo entry and topic) is scanned once; the first source wins", async () => {
    const r = repo({ id: 50, fullName: "o/dup", files: { "s/SKILL.md": skillMd("s") } });
    const { outcome } = await scan([r], [repoSource("o/dup", "first"), topicSource("x", 5, "second")], {
      topics: { x: ["o/dup"] },
    });
    assert.equal(outcome.skills.length, 1);
    assert.equal(outcome.skills[0].source, "first");
  });

  test("the same repository under two names (rename) is scanned once, keyed by repo_id", async () => {
    const r = repo({ id: 51, fullName: "o/new-name", files: { "s/SKILL.md": skillMd("s") } });
    const { outcome } = await scan([r], [repoSource("o/new-name", "a"), topicSource("x", 5, "b")], {
      topics: { x: ["O/New-Name"] },
    });
    assert.equal(outcome.skills.length, 1);
  });

  test("a search result with an unsafe name is ignored without a request", async () => {
    const { outcome, fake } = await scan([], [topicSource("x", 5)], { topics: { x: ["../../etc/passwd", "a/b?x=1"] } });
    assert.deepEqual(outcome.skills, []);
    assert.equal(fake.calls.length, 1);
  });

  test("a failed topic search is logged and makes the scan partial; later sources still run", async () => {
    const r = repo({ id: 52, fullName: "o/after", files: { "s/SKILL.md": skillMd("s") } });
    const { outcome } = await scan([r], [topicSource("x", 5, "bad"), repoSource("o/after", "ok")], {
      intercept: (url) => (url.pathname === "/search/repositories" ? new Response("{}", { status: 503 }) : undefined),
    });
    assert.equal(outcome.status, "partial");
    assert.equal(outcome.skills.length, 1);
  });
});

describe("scanSources: limits, secrets and safety", () => {
  test("a 403 secondary limit once: the client waits, retries, and the scan finishes ok", async () => {
    const r = repo({ id: 60, fullName: "o/slow", files: { "s/SKILL.md": skillMd("s") } });
    let tripped = false;
    const { outcome, sleeps } = await scan([r], [repoSource("o/slow")], {
      intercept: (url) => {
        if (tripped || !url.pathname.includes("/git/trees/")) return undefined;
        tripped = true;
        return new Response(JSON.stringify({ message: "You have exceeded a secondary rate limit." }), {
          status: 403,
          headers: { "retry-after": "5" },
        });
      },
    });
    assert.deepEqual(sleeps, [5000]);
    assert.equal(outcome.status, "ok");
    assert.equal(outcome.skills.length, 1);
  });

  test("budget stop: the skills found so far are returned and the status is partial", async () => {
    const files = { "s/SKILL.md": skillMd("s") };
    const repos = [repo({ id: 61, fullName: "o/first", files }), repo({ id: 62, fullName: "o/second", files })];
    // repo 1 takes 5 calls (repo, ref, tree, blob, commits); the 6th call brings `remaining` to the reserve
    const { outcome, logs } = await scan(repos, [repoSource("o/first", "a"), repoSource("o/second", "b")], {
      budgetStart: 106,
      reserve: 100,
    });
    assert.equal(outcome.status, "partial");
    assert.deepEqual(
      outcome.skills.map((s) => s.repoFullName),
      ["o/first"],
    );
    assert.ok(logs.some((l) => /budget|rate limit/i.test(l)));
  });

  test("every request goes to https://api.github.com with the token only in Authorization; the token is in no log line", async () => {
    const files = { "s/SKILL.md": skillMd("s") };
    const { fake, logs } = await scan(
      [repo({ id: 63, fullName: "o/a", files }), repo({ id: 64, fullName: "o/b", missing: true })],
      [repoSource("o/a", "a"), repoSource("o/b", "b"), topicSource("t", 3, "c")],
      { topics: { t: ["o/a"] } },
    );
    assert.ok(fake.calls.length > 5);
    for (const call of fake.calls) {
      assert.ok(call.url.startsWith("https://api.github.com/"), call.url);
      assert.ok(!call.url.includes(TOKEN));
      assert.equal(call.headers.get("authorization"), `Bearer ${TOKEN}`);
      assert.equal(call.headers.get("user-agent"), "idea-radar-skillhub");
      for (const [name, value] of call.headers) if (name !== "authorization") assert.ok(!value.includes(TOKEN), name);
    }
    for (const line of logs) assert.ok(!line.includes(TOKEN), line);
  });

  test("log lines drop control characters from repository text (no terminal escapes from a hostile repo)", async () => {
    const r = repo({
      id: 65,
      fullName: "o/ctl",
      truncated: true,
      files: { "a/SKILL.md": skillMd("s"), "b\u001b[31mred\u202Eevil/skill.md": "x" },
    });
    const { logs } = await scan([r], [repoSource("o/ctl")]);
    assert.ok(
      logs.some((l) => l.includes("red") && l.includes("evil")),
      "the hostile name must reach the log",
    );
    for (const line of logs) assert.doesNotMatch(line, /[\p{Cc}\p{Cf}]/u);
  });

  test("fetched text is never turned into code: the scan source has no eval, Function, import() of data or file writes", async () => {
    const { readFile } = await import("node:fs/promises");
    for (const file of ["scan.ts", "github.ts", "sources.ts"]) {
      const src = await readFile(new URL(`./${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(
        src,
        /\beval\s*\(|new Function\s*\(|child_process|\bimport\s*\(|writeFile|appendFile|createWriteStream|mkdir/,
        file,
      );
    }
  });
});

/** A store that records what the scan did to it. */
function fakeStore(over: Partial<ScanStore> = {}) {
  const events: string[] = [];
  const saved: SkillInput[][] = [];
  let finished: ScanResult | undefined;
  const handle: ScanHandle = { id: 7, startedAt: new Date("2026-12-10T11:59:00Z") };
  const store: ScanStore = {
    start: async () => {
      events.push("start");
      return handle;
    },
    save: async (skills, scan) => {
      assert.equal(scan, handle);
      events.push("save");
      saved.push(skills);
    },
    finish: async (scan, result) => {
      assert.equal(scan, handle);
      events.push("finish");
      finished = result;
    },
    ...over,
  };
  return { store, events, saved, finished: () => finished };
}

describe("runScan", () => {
  const twoSkills = () =>
    repo({
      id: 70,
      fullName: "o/save",
      stars: 50,
      files: { "a/SKILL.md": skillMd("alpha"), "b/SKILL.md": skillMd("beta") },
    });

  test("scores each skill, saves the batch once, and logs start and finish as ok with the count", async () => {
    const { client } = fakeClient(fakeGitHub([twoSkills()]));
    const s = fakeStore();
    const result = await runScan(client, [repoSource("o/save", "src")], s.store, { now: () => NOW, log: () => {} });
    assert.deepEqual(s.events, ["start", "save", "finish"]);
    assert.deepEqual(result, { status: "ok", skillCount: 2 });
    assert.deepEqual(s.finished(), { status: "ok", skillCount: 2 });
    const [row] = s.saved[0];
    assert.equal(row.repo_id, 70);
    assert.equal(row.path, "a");
    assert.equal(row.repo_full_name, "o/save");
    assert.equal(row.source, "src");
    assert.equal(row.commit_sha, sha(70001));
    assert.equal(row.stars, 50);
    assert.ok(row.pushed_at instanceof Date && row.skill_updated_at instanceof Date);
    assert.ok(row.score > 0 && row.score <= 100 && Number.isFinite(row.score));
  });

  test("a second scan with nothing changed upstream gives identical rows (so only last_seen moves)", async () => {
    const run = async () => {
      const { client } = fakeClient(fakeGitHub([twoSkills()]));
      const s = fakeStore();
      await runScan(client, [repoSource("o/save", "src")], s.store, { now: () => NOW, log: () => {} });
      return s.saved[0];
    };
    assert.deepEqual(await run(), await run());
  });

  test("two scans on the same UTC day, at 00:05 and 23:55, save the same score (the clock is floored to the UTC day)", async () => {
    const scoreAt = async (now: string) => {
      const r = repo({
        id: 73,
        fullName: "o/day",
        pushedAt: "2026-09-01T00:00:00Z",
        commitDates: { a: "2026-09-01T00:00:00Z" },
        files: { "a/SKILL.md": skillMd("a") },
      });
      const { client } = fakeClient(fakeGitHub([r]));
      const s = fakeStore();
      await runScan(client, [repoSource("o/day")], s.store, { now: () => new Date(now), log: () => {} });
      return s.saved[0][0].score;
    };
    const early = await scoreAt("2026-12-10T00:05:00Z");
    const late = await scoreAt("2026-12-10T23:55:00Z");
    assert.ok(early > 0 && early < 100);
    assert.equal(early, late);
    assert.notEqual(early, await scoreAt("2026-12-12T00:05:00Z"), "a later day still moves the recency term");
  });

  test("a partial scan saves what it has and logs partial", async () => {
    const repos = [
      twoSkills(),
      repo({ id: 71, fullName: "o/trunc", truncated: true, files: { "c/SKILL.md": skillMd("c") } }),
    ];
    const { client } = fakeClient(fakeGitHub(repos));
    const s = fakeStore();
    const result = await runScan(client, [repoSource("o/save", "a"), repoSource("o/trunc", "b")], s.store, {
      now: () => NOW,
      log: () => {},
    });
    assert.deepEqual(result, { status: "partial", skillCount: 3 });
    assert.equal(s.finished()?.status, "partial");
    assert.equal(s.saved[0].length, 3);
  });

  test("a fatal error is logged as failed (without the token) and rethrown; nothing is saved", async () => {
    const { client } = fakeClient(
      fakeGitHub([twoSkills()], {
        intercept: () => new Response(JSON.stringify({ message: `Bad credentials ${TOKEN}` }), { status: 401 }),
      }),
    );
    const s = fakeStore();
    await assert.rejects(
      runScan(client, [repoSource("o/save")], s.store, { now: () => NOW, log: () => {} }),
      GithubError,
    );
    assert.deepEqual(s.events, ["start", "finish"]);
    assert.equal(s.finished()?.status, "failed");
    assert.ok(!JSON.stringify(s.finished()).includes(TOKEN));
    assert.match(s.finished()?.error ?? "", /401/);
  });

  test("a failed save is logged as failed and rethrown", async () => {
    const { client } = fakeClient(fakeGitHub([twoSkills()]));
    const s = fakeStore({
      save: async () => {
        throw new Error("db down");
      },
    });
    await assert.rejects(
      runScan(client, [repoSource("o/save")], s.store, { now: () => NOW, log: () => {} }),
      /db down/,
    );
    assert.equal(s.finished()?.status, "failed");
  });

  test("a skill with an unusable date is dropped from the batch and logged, not saved with a bad value", async () => {
    const r = repo({ id: 72, fullName: "o/date", pushedAt: "not a date", files: { "a/SKILL.md": skillMd("a") } });
    const { client } = fakeClient(fakeGitHub([r]));
    const s = fakeStore();
    const logs: string[] = [];
    const result = await runScan(client, [repoSource("o/date")], s.store, { now: () => NOW, log: (l) => logs.push(l) });
    assert.equal(result.skillCount, 0);
    assert.ok(logs.some((l) => /date/i.test(l)));
  });
});
