import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import { fakeClient, fakeGitHub, sha, type Fake, type FakeRepo } from "./fake-github.js";
import { PullError, pullSkill, skillSlug, type PullSkill } from "./pull.js";

const SKILL_MD = "---\nname: demo\ndescription: A demo skill for the pull tests.\n---\nBody\n";
const NOW = new Date("2026-12-11T10:00:00.000Z");
const bases: string[] = [];
after(async () => {
  for (const b of bases) await rm(b, { recursive: true, force: true });
});

/** Every path under `dir` (relative, sorted); [] when it does not exist. */
async function tree(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { recursive: true })).map((p) => p.split(path.sep).join("/")).sort();
  } catch {
    return [];
  }
}

const DEMO_FILES: Record<string, string> = {
  "skills/demo/SKILL.md": SKILL_MD,
  "skills/demo/scripts/run.sh": "#!/bin/sh\necho hi\n",
  "skills/demo/notes.md": "notes\n",
  "README.md": "repo readme, outside the skill folder\n",
};

interface Env {
  fake: Fake;
  base: string;
  repoRoot: string;
  root: string;
  skill: PullSkill;
  pull: (over?: Partial<PullSkill>, root?: string) => ReturnType<typeof pullSkill>;
}

async function env(repo: Partial<FakeRepo> = {}, skillPath = "skills/demo"): Promise<Env> {
  const base = await mkdtemp(path.join(tmpdir(), "t047-"));
  bases.push(base);
  const repoRoot = path.join(base, "repo");
  await mkdir(repoRoot);
  const root = path.join(repoRoot, "skill-hub", "pulled");
  const fake = fakeGitHub([
    {
      id: 5,
      fullName: "Acme/Tools",
      gitShas: true,
      files: DEMO_FILES,
      modes: { "skills/demo/scripts/run.sh": "100755" },
      ...repo,
    },
  ]);
  const { client } = fakeClient(fake);
  const skill: PullSkill = { repo_id: 5, repo_full_name: "Acme/Tools", path: skillPath, commit_sha: sha(5001) };
  return {
    fake,
    base,
    repoRoot,
    root,
    skill,
    pull: (over = {}, r = root) => pullSkill(client, { ...skill, ...over }, { root: r, repoRoot, now: () => NOW }),
  };
}

/** The pull must refuse with a PullError that matches, and leave the disk exactly as it was. */
async function refuses(e: Env, message: RegExp, over: Partial<PullSkill> = {}): Promise<PullError> {
  const before = await tree(e.base);
  let caught: unknown;
  try {
    await e.pull(over);
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof PullError, `expected a PullError, got ${String(caught)}`);
  assert.match(caught.message, message);
  assert.deepEqual(await tree(e.base), before, "the refused pull wrote something");
  return caught;
}

const target = (e: Env, slug = "demo") => path.join(e.root, "acme__tools", slug);

describe("pull: happy path (AC 2, 3, 7)", () => {
  test("copies the skill folder at the pinned commit with PROVENANCE.json and LICENSE.source", async () => {
    const e = await env();
    const result = await e.pull();
    assert.equal(result.dir, target(e));
    assert.deepEqual(await tree(target(e)), [
      "LICENSE.source",
      "PROVENANCE.json",
      "SKILL.md",
      "notes.md",
      "scripts",
      "scripts/run.sh",
    ]);
    assert.equal(await readFile(path.join(target(e), "SKILL.md"), "utf8"), SKILL_MD);
    assert.equal(await readFile(path.join(target(e), "scripts/run.sh"), "utf8"), "#!/bin/sh\necho hi\n");
    assert.equal(await readFile(path.join(target(e), "LICENSE.source"), "utf8"), "MIT license text\n");
    // only the skill folder: nothing else of the repository, nothing but skill-hub/pulled in the repo
    assert.deepEqual(await tree(e.repoRoot), [
      "skill-hub",
      "skill-hub/pulled",
      "skill-hub/pulled/acme__tools",
      "skill-hub/pulled/acme__tools/demo",
      ...(await tree(target(e))).map((p) => `skill-hub/pulled/acme__tools/demo/${p}`),
    ]);
  });

  test("lists the tree at the row's commit and fetches only blobs under the skill folder (never the default branch)", async () => {
    const e = await env();
    await e.pull();
    const urls = e.fake.calls.map((c) => new URL(c.url));
    const treeCall = urls.filter((u) => u.pathname.includes("/git/trees/"));
    assert.equal(treeCall.length, 1);
    assert.equal(treeCall[0].pathname, `/repos/Acme/Tools/git/trees/${sha(5001)}`);
    assert.equal(treeCall[0].search, "?recursive=1");
    assert.equal(urls.filter((u) => u.pathname.includes("/git/blobs/")).length, 3, "README.md is outside the folder");
    assert.ok(!urls.some((u) => u.pathname.includes("/git/ref/") || u.pathname.includes("/branches")));
    assert.equal(urls.find((u) => u.pathname.endsWith("/license"))?.searchParams.get("ref"), sha(5001));
  });

  test("PROVENANCE.json holds the repository, ids, commit, license, source URL, time, reviewed:false and the file list", async () => {
    const e = await env();
    await e.pull();
    const prov = JSON.parse(await readFile(path.join(target(e), "PROVENANCE.json"), "utf8"));
    assert.deepEqual(Object.keys(prov).sort(), [
      "commit_sha",
      "files",
      "license_spdx",
      "path",
      "pulled_at",
      "repo_full_name",
      "repo_id",
      "reviewed",
      "skipped",
      "source_url",
    ]);
    assert.equal(prov.repo_full_name, "Acme/Tools");
    assert.equal(prov.repo_id, 5);
    assert.equal(prov.path, "skills/demo");
    assert.equal(prov.commit_sha, sha(5001));
    assert.equal(prov.license_spdx, "MIT");
    assert.equal(prov.source_url, `https://github.com/Acme/Tools/tree/${sha(5001)}/skills/demo`);
    assert.equal(prov.pulled_at, NOW.toISOString());
    assert.equal(prov.reviewed, false);
    assert.deepEqual(
      prov.files.map((f: { path: string }) => f.path),
      ["SKILL.md", "notes.md", "scripts/run.sh"],
    );
    for (const f of prov.files) assert.match(f.sha, /^[0-9a-f]{40}$/);
    assert.deepEqual(prov.skipped, []);
  });

  test("an executable file (100755) is written as a plain file, no execute bit", async () => {
    const e = await env();
    await e.pull();
    const mode = (await stat(path.join(target(e), "scripts/run.sh"))).mode;
    assert.equal(mode & 0o111, 0);
  });

  test("a skill whose source path is skills/reviewer still pulls (AC 5a: the check is on the relative path)", async () => {
    const e = await env(
      { files: { "skills/reviewer/SKILL.md": SKILL_MD, "skills/reviewer/a.md": "a" } },
      "skills/reviewer",
    );
    await e.pull();
    assert.deepEqual(await tree(target(e, "reviewer")), ["LICENSE.source", "PROVENANCE.json", "SKILL.md", "a.md"]);
  });

  test("a skill under .claude/skills/<name> pulls too", async () => {
    const e = await env({ files: { ".claude/skills/x/SKILL.md": SKILL_MD } }, ".claude/skills/x");
    await e.pull();
    assert.ok((await tree(target(e, "x"))).includes("SKILL.md"));
  });

  test("a skill at the repository root goes to _root and the same caps apply", async () => {
    const e = await env({ files: { "SKILL.md": SKILL_MD, "docs/a.md": "a" } }, "");
    const result = await e.pull();
    assert.equal(result.dir, path.join(e.root, "acme__tools", "_root"));
    assert.deepEqual(result.files, ["SKILL.md", "docs/a.md"]);
    const prov = JSON.parse(await readFile(path.join(result.dir, "PROVENANCE.json"), "utf8"));
    assert.equal(prov.source_url, `https://github.com/Acme/Tools/tree/${sha(5001)}`);
  });

  test("two repositories with the same folder name get different <owner>__<repo> folders", async () => {
    const a = await env();
    const b = await env({ fullName: "Other/Tools" });
    await a.pull();
    await b.pull({ repo_full_name: "Other/Tools" });
    assert.ok((await tree(b.root)).includes("other__tools/demo/SKILL.md"));
    assert.ok((await tree(a.root)).includes("acme__tools/demo/SKILL.md"));
  });

  test("skillSlug: lower-case kebab of the last path segment, at most 64 characters, _root for the root", () => {
    assert.equal(skillSlug(""), "_root");
    assert.equal(skillSlug("skills/Code_Reviewer v2"), "code-reviewer-v2");
    assert.equal(skillSlug("a/--Weird!!Name--"), "weird-name");
    assert.equal(skillSlug(`x/${"a".repeat(80)}`), "a".repeat(64));
    assert.equal(skillSlug(`x/${"a".repeat(63)}-b`), "a".repeat(63));
    assert.match(skillSlug("技能"), /^[a-z0-9_-]+$/);
  });
});

describe("pull: the row and the repository (AC 1, 2)", () => {
  test("a commit_sha that is not 40 hex characters, or a bad repository name, is refused before any request", async () => {
    const e = await env();
    await refuses(e, /commit/i, { commit_sha: "main" });
    await refuses(e, /repository name/i, { repo_full_name: "../x/y" });
    assert.equal(e.fake.calls.length, 0);
  });

  test("the repository's id must be the row's repo_id (a renamed or re-created repository is refused)", async () => {
    const e = await env();
    await refuses(e, /repository id/i, { repo_id: 6 });
  });

  test("a commit GitHub does not know stops the pull and writes nothing", async () => {
    const e = await env();
    await assert.rejects(e.pull({ commit_sha: sha(9999) }), /HTTP 404/);
    assert.deepEqual(await tree(e.base), ["repo"]);
  });

  test("a truncated tree aborts instead of pulling part of the skill", async () => {
    const e = await env({ truncated: true });
    await refuses(e, /truncated/i);
  });

  test("a folder without SKILL.md at that commit is refused", async () => {
    const e = await env({ files: { "skills/demo/notes.md": "x" } });
    await refuses(e, /SKILL\.md/);
  });

  test("no license: license_spdx is null, no LICENSE.source, and a warning", async () => {
    const e = await env({ license: null });
    const result = await e.pull();
    assert.equal(result.licenseSpdx, null);
    assert.match(result.warnings.join("\n"), /no license/i);
    const files = await tree(target(e));
    assert.ok(!files.includes("LICENSE.source"));
    assert.equal(JSON.parse(await readFile(path.join(target(e), "PROVENANCE.json"), "utf8")).license_spdx, null);
  });
});

describe("pull: path guard (AC 3)", () => {
  const hostile: [string, string][] = [
    ["a .. part", "skills/demo/../../etc/passwd"],
    ["a .. part at the end", "skills/demo/a/.."],
    ["a . part", "skills/demo/./x"],
    ["an absolute path", "skills/demo//etc/passwd"],
    ["a NUL", "skills/demo/x\u0000y"],
    ["a backslash", "skills/demo/a\\..\\..\\b"],
    ["a drive letter", "skills/demo/C:/x"],
    ["a trailing dot", "skills/demo/.claude./x"],
  ];
  for (const [label, evil] of hostile) {
    test(`${label} aborts the whole pull and writes nothing`, async () => {
      const e = await env({ files: { ...DEMO_FILES, [evil]: "evil" } });
      await refuses(e, /refused/i);
      assert.ok(!e.fake.calls.some((c) => c.url.includes("/git/blobs/")), "no blob is fetched for a refused tree");
    });
  }

  test("the error text carries no control or format character from the repository", async () => {
    const e = await env({ files: { ...DEMO_FILES, "skills/demo/x\u001b[31my\u202Ez": "evil" } });
    const err = await refuses(e, /x\?\[31my\?z/);
    assert.doesNotMatch(err.message, /[\p{Cc}\p{Cf}]/u);
  });

  test("a symlink (120000) in the skill folder aborts", async () => {
    const e = await env({ modes: { "skills/demo/scripts/run.sh": "120000" } });
    await refuses(e, /symlink/i);
  });

  test("a submodule (160000) in the skill folder aborts", async () => {
    const e = await env({
      rawTree: [{ path: "skills/demo/vendor", mode: "160000", type: "commit", sha: sha(77) }],
    });
    await refuses(e, /submodule/i);
  });

  test("an unknown file mode aborts", async () => {
    const e = await env({ modes: { "skills/demo/notes.md": "100666" } });
    await refuses(e, /mode/i);
  });

  test("a symlink outside the skill folder is not our business", async () => {
    const e = await env({
      rawTree: [{ path: "skills/other/link", mode: "120000", type: "blob", sha: sha(78), size: 3 }],
    });
    await e.pull();
  });

  test("two names that differ only by case abort", async () => {
    const e = await env({ files: { ...DEMO_FILES, "skills/demo/Notes.md": "other" } });
    await refuses(e, /differ only by case/i);
  });

  for (const name of ["CON", "aux.txt", "docs/NUL.md", "com1", "LPT9.x"]) {
    test(`Windows-reserved name ${name} aborts`, async () => {
      const e = await env({ files: { ...DEMO_FILES, [`skills/demo/${name}`]: "x" } });
      await refuses(e, /reserved/i);
    });
  }

  test("a skill file named PROVENANCE.json or LICENSE.source would shadow ours: aborts", async () => {
    for (const name of ["PROVENANCE.json", "license.source"]) {
      const e = await env({ files: { ...DEMO_FILES, [`skills/demo/${name}`]: "fake" } });
      await refuses(e, /PROVENANCE\.json|LICENSE\.source/i);
    }
  });

  test("the target must stay out of this repository's skills/ and .claude/ (also case-folded, also through a symlink)", async () => {
    const e = await env();
    for (const sub of ["skills/pulled", ".claude/x", "Skills", ".CLAUDE/y/z"]) {
      const before = await tree(e.base);
      await assert.rejects(e.pull({}, path.join(e.repoRoot, sub)), /skills\/ or \.claude\//);
      assert.deepEqual(await tree(e.base), before);
    }
    // skill-hub/pulled is a symlink to .claude
    await mkdir(path.join(e.repoRoot, ".claude"));
    await mkdir(path.join(e.repoRoot, "skill-hub"));
    await symlink(path.join(e.repoRoot, ".claude"), e.root);
    await assert.rejects(e.pull(), /skills\/ or \.claude\//);
    assert.deepEqual(await tree(path.join(e.repoRoot, ".claude")), []);
  });
});

describe("pull: deny list (AC 5, 5a)", () => {
  test("a skill tree with .claude/settings.json and .claude/hooks/x.sh: those are skipped and listed, the rest is pulled", async () => {
    const e = await env({
      files: {
        ...DEMO_FILES,
        "skills/demo/.claude/settings.json": "{}",
        "skills/demo/.claude/hooks/x.sh": "echo",
      },
    });
    const result = await e.pull();
    assert.deepEqual(result.skipped.map((s) => s.path).sort(), [".claude/hooks/x.sh", ".claude/settings.json"]);
    const files = await tree(target(e));
    assert.ok(!files.some((p) => p.includes(".claude")), `a .claude path is on disk: ${files.join(", ")}`);
    assert.ok(files.includes("SKILL.md") && files.includes("notes.md"));
    const prov = JSON.parse(await readFile(path.join(target(e), "PROVENANCE.json"), "utf8"));
    assert.deepEqual(prov.skipped.map((s: { path: string }) => s.path).sort(), [
      ".claude/hooks/x.sh",
      ".claude/settings.json",
    ]);
  });

  test("skills/x/SKILL.md and .Claude/x inside the skill are skipped and listed (case-folded)", async () => {
    const e = await env({
      files: { ...DEMO_FILES, "skills/demo/skills/x/SKILL.md": SKILL_MD, "skills/demo/.Claude/x": "x" },
    });
    const result = await e.pull();
    assert.deepEqual(result.skipped.map((s) => s.path).sort(), [".Claude/x", "skills/x/SKILL.md"]);
    assert.deepEqual(await tree(target(e)), [
      "LICENSE.source",
      "PROVENANCE.json",
      "SKILL.md",
      "notes.md",
      "scripts",
      "scripts/run.sh",
    ]);
  });

  test("lookalike spellings that fold to the same name are skipped too (Kelvin sign, long s)", async () => {
    const e = await env({
      files: { ...DEMO_FILES, "skills/demo/\u017Fkills/a": "a", "skills/demo/sKills/b": "b" },
    });
    const result = await e.pull();
    assert.equal(result.skipped.length, 2);
  });

  test("a hooks folder beside a .claude entry is skipped; a lone hooks folder is copied", async () => {
    const e = await env({
      files: {
        ...DEMO_FILES,
        "skills/demo/.claude": "a file named .claude",
        "skills/demo/hooks/x.sh": "echo",
        "skills/demo/lib/hooks/y.sh": "echo",
      },
    });
    const result = await e.pull();
    assert.deepEqual(result.skipped.map((s) => s.path).sort(), [".claude", "hooks/x.sh"]);
    assert.ok((await tree(target(e))).includes("lib/hooks/y.sh"));
    assert.ok(!(await tree(target(e))).includes("hooks/x.sh"));
  });

  test("a skipped entry is still checked for a hostile name: the whole pull aborts", async () => {
    const e = await env({ files: { ...DEMO_FILES, "skills/demo/.claude/../../x": "x" } });
    await refuses(e, /refused/i);
  });
});

describe("pull: content checks (AC 2, 4)", () => {
  test("a blob whose bytes do not hash to its tree SHA aborts, and nothing is written (not even the good files)", async () => {
    const e = await env({ served: { "skills/demo/notes.md": "tampered\n" } });
    await refuses(e, /notes\.md.*does not match/i);
  });

  test("more than 200 files abort; exactly 200 pull", async () => {
    const many = (n: number): Record<string, string> => {
      const files: Record<string, string> = { "skills/demo/SKILL.md": SKILL_MD };
      for (let i = 1; i < n; i++) files[`skills/demo/f${i}.txt`] = String(i);
      return files;
    };
    await refuses(await env({ files: many(201) }), /more than 200 files/i);
    const ok = await env({ files: many(200) });
    assert.equal((await ok.pull()).files.length, 200);
  });

  test("a file over 1 MB aborts: on the size the tree declares before any download, and on the real size after it", async () => {
    const big = new Uint8Array(1024 * 1024 + 1).fill(97);
    const declared = await env({
      files: { ...DEMO_FILES, "skills/demo/big.bin": big },
      treeSizes: { "skills/demo/big.bin": big.length },
    });
    await refuses(declared, /1 MB/);
    assert.ok(!declared.fake.calls.some((c) => c.url.includes("/git/blobs/")), "declared size is checked first");
    const lying = await env({
      files: { ...DEMO_FILES, "skills/demo/big.bin": big },
      treeSizes: { "skills/demo/big.bin": 10 },
    });
    await refuses(lying, /1 MB/);
    assert.ok(
      lying.fake.calls.some((c) => c.url.includes("/git/blobs/")),
      "the lie got past the first check",
    );
  });

  test("a file of exactly 1 MB pulls", async () => {
    const exact = await env({ files: { ...DEMO_FILES, "skills/demo/one.bin": new Uint8Array(1024 * 1024).fill(97) } });
    await exact.pull();
  });

  test("a total over 5 MB aborts: on the declared sizes and on the real ones", async () => {
    const files: Record<string, Uint8Array | string> = { "skills/demo/SKILL.md": SKILL_MD };
    for (let i = 0; i < 6; i++) files[`skills/demo/b${i}.bin`] = new Uint8Array(900 * 1024).fill(i + 1);
    const declared = await env({ files });
    await refuses(declared, /5 MB/);
    assert.ok(!declared.fake.calls.some((c) => c.url.includes("/git/blobs/")));
    const treeSizes = Object.fromEntries(Object.keys(files).map((p) => [p, 1]));
    await refuses(await env({ files, treeSizes }), /5 MB/);
  });
});

describe("pull: temp folder, one rename, replace (AC 6, 7)", () => {
  test("a failure while writing leaves no partial folder and no leftover temp", async () => {
    // "a" is a file and a folder at once: the second write fails with ENOTDIR after the first succeeded
    const e = await env({ files: { ...DEMO_FILES, "skills/demo/a": "file", "skills/demo/a/b": "x" } });
    await assert.rejects(e.pull(), (err: NodeJS.ErrnoException) => err.code === "ENOTDIR" || err.code === "EEXIST");
    assert.deepEqual(await tree(e.root), [], "nothing is left under skill-hub/pulled");
  });

  test("re-pulling replaces the folder; skill-hub/pulled/README.md survives", async () => {
    const e = await env();
    await mkdir(e.root, { recursive: true });
    await writeFile(path.join(e.root, "README.md"), "Pulled skills are not reviewed yet.\n");
    await e.pull();
    await writeFile(path.join(target(e), "stale.txt"), "left over from before");
    await e.pull();
    assert.deepEqual(
      await tree(e.root),
      [
        "README.md",
        "acme__tools",
        "acme__tools/demo",
        ...(await tree(target(e))).map((p) => `acme__tools/demo/${p}`),
      ].sort(),
    );
    assert.ok(!(await tree(target(e))).includes("stale.txt"));
    assert.ok(!(await tree(e.root)).some((p) => p.startsWith(".tmp-")));
    assert.equal(await readFile(path.join(e.root, "README.md"), "utf8"), "Pulled skills are not reviewed yet.\n");
  });

  test("a different skill that maps to the same folder is not overwritten", async () => {
    const e = await env({
      files: { "a/reviewer/SKILL.md": SKILL_MD, "b/reviewer/SKILL.md": SKILL_MD.replace("demo", "other") },
    });
    await e.pull({ path: "a/reviewer" });
    const before = await readFile(path.join(target(e, "reviewer"), "SKILL.md"), "utf8");
    await assert.rejects(e.pull({ path: "b/reviewer" }), /different skill|not a pulled skill/i);
    assert.equal(await readFile(path.join(target(e, "reviewer"), "SKILL.md"), "utf8"), before);
    assert.ok(!(await tree(e.root)).some((p) => p.startsWith(".tmp-")));
  });

  test("an existing folder without PROVENANCE.json is not replaced", async () => {
    const e = await env();
    await mkdir(target(e), { recursive: true });
    await writeFile(path.join(target(e), "mine.txt"), "mine");
    await assert.rejects(e.pull(), /not a pulled skill/i);
    assert.deepEqual(await tree(target(e)), ["mine.txt"]);
  });
});

describe("pull: nothing is executed (AC 8)", () => {
  test("the pull code does not use child_process, eval, require or dynamic import", async () => {
    for (const file of ["pull.ts", "cli/pull.ts"]) {
      const source = await readFile(new URL(file, import.meta.url), "utf8");
      for (const banned of [
        /child_process/,
        /\beval\s*\(/,
        /new\s+Function\b/,
        /\brequire\s*\(/,
        /\bimport\s*\(/,
        /\bspawn|\bexec(Sync|File)?\s*\(/,
      ]) {
        assert.doesNotMatch(source, banned, `${file} matches ${banned}`);
      }
    }
  });
});
