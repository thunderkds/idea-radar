import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { loadSources, parseSources } from "./sources.js";

const repo = (over: Record<string, unknown> = {}) => ({ id: "r1", kind: "repo", repo: "anthropics/skills", ...over });
const topic = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  kind: "topic",
  topic: "claude-skills",
  maxRepos: 10,
  ...over,
});

describe("sources.json", () => {
  test("the shipped file lists anthropics/skills and the topics claude-skills and agent-skills", async () => {
    const sources = await loadSources(new URL("../../../skill-hub/sources.json", import.meta.url));
    assert.ok(sources.some((s) => s.kind === "repo" && s.repo === "anthropics/skills"));
    for (const t of ["claude-skills", "agent-skills"]) {
      assert.ok(
        sources.some((s) => s.kind === "topic" && s.topic === t),
        `missing topic ${t}`,
      );
    }
    for (const s of sources) if (s.kind === "topic") assert.ok(s.maxRepos >= 1 && s.maxRepos <= 50);
  });

  test("a valid list comes back as typed entries", () => {
    assert.deepEqual(parseSources([repo(), topic()]), [
      { id: "r1", kind: "repo", repo: "anthropics/skills" },
      { id: "t1", kind: "topic", topic: "claude-skills", maxRepos: 10 },
    ]);
  });

  test("an empty list is valid (nothing to scan)", () => {
    assert.deepEqual(parseSources([]), []);
  });

  for (const [label, value, message] of [
    ["not a list", { sources: [] }, /list/],
    ["an entry that is not an object", [null], /entry 0/],
    ["an unknown kind", [repo({ kind: "registry" })], /kind/],
    ["a missing kind", [{ id: "x", repo: "a/b" }], /kind/],
    ["an empty id", [repo({ id: "" })], /id/],
    ["an id with a space", [repo({ id: "a b" })], /id/],
    ["a numeric id", [repo({ id: 7 })], /id/],
    ["a duplicate id", [repo(), topic({ id: "r1" })], /duplicate id "r1"/],
    ["a repo without a slash", [repo({ repo: "skills" })], /repo/],
    ["a repo with two slashes", [repo({ repo: "a/b/c" })], /repo/],
    ["a repo that climbs", [repo({ repo: "../etc" })], /repo/],
    ["a repo name of dots", [repo({ repo: "a/.." })], /repo/],
    ["a repo with a space", [repo({ repo: "a/b c" })], /repo/],
    ["a repo with a query", [repo({ repo: "a/b?x=1" })], /repo/],
    ["a repo that is a URL", [repo({ repo: "https://github.com/a/b" })], /repo/],
    ["an owner that starts with a hyphen", [repo({ repo: "-a/b" })], /repo/],
    ["a topic in capitals", [topic({ topic: "Claude" })], /topic/],
    ["a topic with a colon", [topic({ topic: "a:b" })], /topic/],
    ["a topic with a space", [topic({ topic: "a b" })], /topic/],
    ["an empty topic", [topic({ topic: "" })], /topic/],
    ["maxRepos 0", [topic({ maxRepos: 0 })], /maxRepos/],
    ["maxRepos 51", [topic({ maxRepos: 51 })], /maxRepos/],
    ["maxRepos 1.5", [topic({ maxRepos: 1.5 })], /maxRepos/],
    ["maxRepos as text", [topic({ maxRepos: "5" })], /maxRepos/],
    ["maxRepos missing", [topic({ maxRepos: undefined })], /maxRepos/],
  ] as const) {
    test(`refuses ${label}`, () => {
      assert.throws(() => parseSources(value), message);
    });
  }

  test("maxRepos 1 and 50 are accepted", () => {
    assert.equal(parseSources([topic({ maxRepos: 1 }), topic({ id: "t2", maxRepos: 50 })]).length, 2);
  });

  test("loadSources names the file when the JSON is broken", async () => {
    const folder = await mkdtemp(join(tmpdir(), "sources-"));
    const file = join(folder, "sources.json");
    await writeFile(file, "[ not json");
    await assert.rejects(loadSources(file), /sources\.json/);
  });
});
