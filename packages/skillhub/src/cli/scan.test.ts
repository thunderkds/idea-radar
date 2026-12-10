import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ScanHandle, ScanResult, SkillInput } from "@idea-radar/db";
import { TOKEN, fakeGitHub } from "../fake-github.js";
import type { ScanStore } from "../scan.js";
import { main, type CliDeps } from "./scan.js";

const skillMd = "---\nname: cli-skill\ndescription: A skill that the CLI test finds.\n---\n";
const sourcesFile = (text: string) => ({ readSources: async () => text });

function harness(env: Record<string, string | undefined>, over: Partial<CliDeps> = {}) {
  const fake = fakeGitHub([{ id: 1, fullName: "anthropics/skills", files: { "a/SKILL.md": skillMd } }]);
  const out: string[] = [];
  const err: string[] = [];
  const saved: SkillInput[][] = [];
  const results: ScanResult[] = [];
  let opened = 0;
  const handle: ScanHandle = { id: 1, startedAt: new Date() };
  const store: ScanStore = {
    start: async () => handle,
    save: async (skills) => void saved.push(skills),
    finish: async (_scan, result) => void results.push(result),
  };
  const deps: CliDeps = {
    fetch: fake.fetch,
    sleep: async () => {},
    log: (l) => out.push(l),
    error: (l) => err.push(l),
    openStore: async () => {
      opened += 1;
      return { store, close: async () => {} };
    },
    ...sourcesFile(JSON.stringify([{ id: "x", kind: "repo", repo: "anthropics/skills" }])),
    ...over,
  };
  return { run: () => main(env, deps), fake, out, err, saved, results, opened: () => opened };
}

describe("skillhub:scan CLI", () => {
  test("without GITHUB_TOKEN: exit 1, the message names GITHUB_TOKEN, no request, no database", async () => {
    for (const value of [undefined, "", "   "]) {
      const h = harness({ DATABASE_URL: "postgres://x@localhost/db", GITHUB_TOKEN: value });
      assert.equal(await h.run(), 1);
      assert.match(h.err.join("\n"), /GITHUB_TOKEN/);
      assert.equal(h.fake.calls.length, 0);
      assert.equal(h.opened(), 0);
    }
  });

  test("without DATABASE_URL: exit 1, names DATABASE_URL, no request", async () => {
    const h = harness({ GITHUB_TOKEN: TOKEN });
    assert.equal(await h.run(), 1);
    assert.match(h.err.join("\n"), /DATABASE_URL/);
    assert.equal(h.fake.calls.length, 0);
  });

  test("a bad sources file stops the scan before any request, and says why", async () => {
    const h = harness(
      { GITHUB_TOKEN: TOKEN, DATABASE_URL: "postgres://x@localhost/db" },
      sourcesFile(JSON.stringify([{ id: "x", kind: "registry" }])),
    );
    assert.equal(await h.run(), 1);
    assert.match(h.err.join("\n"), /kind/);
    assert.equal(h.fake.calls.length, 0);
  });

  test("a good run saves the skills, exits 0 and prints the status; the token is printed nowhere", async () => {
    const h = harness({ GITHUB_TOKEN: TOKEN, DATABASE_URL: "postgres://x@localhost/db" });
    assert.equal(await h.run(), 0);
    assert.equal(h.saved[0].length, 1);
    assert.deepEqual(h.results, [{ status: "ok", skillCount: 1 }]);
    assert.match(h.out.join("\n"), /ok/);
    for (const line of [...h.out, ...h.err]) assert.ok(!line.includes(TOKEN));
  });

  test("a rejected token exits 1 with a message that does not hold the token", async () => {
    const fake = fakeGitHub([], {
      intercept: () => new Response(JSON.stringify({ message: `Bad credentials ${TOKEN}` }), { status: 401 }),
    });
    const h = harness({ GITHUB_TOKEN: TOKEN, DATABASE_URL: "postgres://x@localhost/db" }, { fetch: fake.fetch });
    assert.equal(await h.run(), 1);
    assert.equal(h.results[0].status, "failed");
    for (const line of [...h.out, ...h.err, ...h.results.map((r) => r.error ?? "")]) assert.ok(!line.includes(TOKEN));
  });

  test("the store is closed even when the scan fails", async () => {
    let closed = 0;
    const fake = fakeGitHub([], { intercept: () => new Response("{}", { status: 401 }) });
    const h = harness(
      { GITHUB_TOKEN: TOKEN, DATABASE_URL: "postgres://x@localhost/db" },
      {
        fetch: fake.fetch,
        openStore: async () => ({
          store: {
            start: async () => ({ id: 1, startedAt: new Date() }),
            save: async () => {},
            finish: async () => {},
          },
          close: async () => void (closed += 1),
        }),
      },
    );
    assert.equal(await h.run(), 1);
    assert.equal(closed, 1);
  });
});
