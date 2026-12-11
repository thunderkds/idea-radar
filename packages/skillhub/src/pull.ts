/**
 * `skillhub:pull`: copy one skill folder, at the commit a scan pinned, into `skill-hub/pulled/<owner>__<repo>/<skill>/`.
 * Everything fetched is untrusted. It is only ever written to disk as bytes: never run, imported, installed or
 * passed to a shell. Every check and every download happens before the first byte is written; the files then go
 * into a temp folder under `skill-hub/pulled/` and move into place with one rename.
 */
import { createHash, randomBytes } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { GithubError, type GithubClient } from "./github.js";
import { isRepoName } from "./sources.js";

const MAX_FILES = 200;
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_TOTAL_BYTES = 5 * 1024 * 1024;
const HEX40 = /^[0-9a-f]{40}$/;
/** Names of files this command writes itself; a skill cannot carry one. */
const OWN_FILES = new Set(["provenance.json", "license.source"]);
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/;

/** What the pull needs from a stored skill row. */
export interface PullSkill {
  repo_id: number;
  /** Folder of the skill in the repository; "" for the repository root. */
  path: string;
  repo_full_name: string;
  /** The commit the scan pinned. */
  commit_sha: string;
}

export interface PullOptions {
  /** The `skill-hub/pulled` folder (injected in tests). */
  root: string;
  /** This repository's root: the target may never fall under its `skills/` or `.claude/`. */
  repoRoot: string;
  now?: () => Date;
}

export interface PullResult {
  /** The folder the skill now lives in. */
  dir: string;
  /** Paths of the copied files, relative to the skill folder. */
  files: string[];
  /** Entries left out by the deny list. */
  skipped: { path: string; reason: string }[];
  warnings: string[];
  licenseSpdx: string | null;
}

/** Every refusal. The text may hold names from a remote repository, so control and format characters are removed. */
export class PullError extends Error {
  constructor(message: string) {
    super(clean(message));
    this.name = "PullError";
  }
}

/** Repository text is untrusted: no control or format character (terminal escape, bidi override) may reach output. */
const clean = (text: string): string => text.replace(/[\p{Cc}\p{Cf}]/gu, "?");
/** Names compare the way a case-insensitive, Unicode-folding file system sees them. */
const fold = (name: string): string => name.normalize("NFKC").toLowerCase();
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const gitBlobSha = (bytes: Uint8Array): string =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

function inside(base: string, p: string): boolean {
  const rel = path.relative(base, p);
  return rel === "" || !(rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}

/** Lower-case kebab of the last path segment, at most 64 characters; `_root` for the repository root. */
export function skillSlug(skillPath: string): string {
  if (skillPath === "") return "_root";
  const last = skillPath.split("/").pop() ?? "";
  const kebab = last
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 64)
    .replace(/-+$/, "");
  return kebab === "" ? "_skill" : kebab;
}

/** Why a path segment cannot be written safely on any common file system; null when it can. */
function badSegment(seg: string): string | null {
  if (seg === "") return "an empty name part (absolute path or //)";
  if (seg === "." || seg === "..") return "a . or .. part";
  if (/[\p{Cc}\p{Cf}\\:*?"<>|]/u.test(seg)) return "a character that is not allowed in a file name";
  if (/[ .]$/.test(seg)) return "a name ending in a dot or space";
  if (WINDOWS_DEVICE.test(fold(seg).split(".")[0].trimEnd())) return "a Windows-reserved name";
  return null;
}

interface Entry {
  rel: string;
  sha: string;
  size: number;
}

interface Plan {
  kept: Entry[];
  skipped: { path: string; reason: string }[];
}

/** Sort the tree entries under `dir` into files to copy and files the deny list leaves out; refuse anything unsafe. */
function plan(tree: unknown[], dir: string): Plan {
  const prefix = dir === "" ? "" : `${dir}/`;
  const inFolder: { rel: string; entry: Record<string, unknown> }[] = [];
  for (const entry of tree) {
    if (!isObject(entry) || typeof entry.path !== "string") throw new PullError("refused: unexpected tree entry");
    if (!entry.path.startsWith(prefix) || entry.path.length === prefix.length) continue;
    inFolder.push({ rel: entry.path.slice(prefix.length), entry });
  }

  // Folders that directly hold a `.claude` entry (any kind): a `hooks` folder beside one is left out.
  const holdsClaude = new Set<string>();
  for (const { rel } of inFolder) {
    const segs = rel.split("/").map(fold);
    segs.forEach((seg, i) => seg === ".claude" && holdsClaude.add(segs.slice(0, i).join("/")));
  }

  const kept: Entry[] = [];
  const skipped: Plan["skipped"] = [];
  for (const { rel, entry } of inFolder) {
    if (entry.type === "tree") continue; // folders carry no content; their files have their own entries
    if (entry.mode === "120000") throw new PullError(`refused: ${rel} is a symlink`);
    if (entry.type === "commit" || entry.mode === "160000") throw new PullError(`refused: ${rel} is a submodule`);
    if (entry.type !== "blob" || (entry.mode !== "100644" && entry.mode !== "100755")) {
      throw new PullError(`refused: ${rel} has an unknown type or mode`);
    }
    const segs = rel.split("/");
    for (const seg of segs) {
      const why = badSegment(seg);
      if (why) throw new PullError(`refused: ${rel} has ${why}`);
    }
    const blobSha = text(entry.sha);
    const size = entry.size;
    if (!blobSha || !HEX40.test(blobSha) || typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) {
      throw new PullError(`refused: ${rel} has no usable blob SHA or size`);
    }

    const folded = segs.map(fold);
    const i = folded.findIndex(
      (seg, j) =>
        seg === ".claude" || seg === "skills" || (seg === "hooks" && holdsClaude.has(folded.slice(0, j).join("/"))),
    );
    if (i >= 0) {
      skipped.push({ path: clean(rel), reason: `${clean(segs[i])} is on the deny list` });
      continue;
    }
    kept.push({ rel, sha: blobSha, size });
  }

  if (!kept.some((f) => f.rel === "SKILL.md"))
    throw new PullError("refused: SKILL.md is not in this folder at that commit");
  if (kept.length > MAX_FILES) throw new PullError(`refused: more than ${MAX_FILES} files`);
  const seen = new Map<string, string>();
  for (const f of kept) {
    const key = fold(f.rel);
    if (OWN_FILES.has(key)) throw new PullError(`refused: ${f.rel} would shadow a file this command writes`);
    const other = seen.get(key);
    if (other !== undefined) throw new PullError(`refused: ${other} and ${f.rel} differ only by case`);
    seen.set(key, f.rel);
    if (f.size > MAX_FILE_BYTES) throw new PullError(`refused: ${f.rel} is over 1 MB`);
  }
  if (kept.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES)
    throw new PullError("refused: the files total over 5 MB");
  kept.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return { kept, skipped };
}

function decode(blob: unknown, what: string): Buffer {
  const content = isObject(blob) && blob.encoding === "base64" ? text(blob.content) : undefined;
  // base64 is 4 characters per 3 bytes (plus line breaks): refuse before decoding something huge
  if (content === undefined) throw new PullError(`refused: ${what} could not be read`);
  if (content.length > MAX_FILE_BYTES * 2) throw new PullError(`refused: ${what} is over 1 MB`);
  const bytes = Buffer.from(content, "base64");
  if (bytes.length > MAX_FILE_BYTES) throw new PullError(`refused: ${what} is over 1 MB`);
  return bytes;
}

/** The repository's license at the pinned commit: text and SPDX id, or nulls when there is none. */
async function readLicense(
  github: Pick<GithubClient, "get">,
  name: string,
  commit: string,
): Promise<{ text: Buffer | null; spdx: string | null }> {
  let answer: unknown;
  try {
    answer = await github.get(`/repos/${name}/license?ref=${commit}`);
  } catch (err) {
    if (err instanceof GithubError && err.status === 404) return { text: null, spdx: null };
    throw err;
  }
  const license = isObject(answer) && isObject(answer.license) ? text(answer.license.spdx_id) : undefined;
  return { text: decode(answer, "the license file"), spdx: license ? license : null };
}

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException)?.code === "ENOENT";

/** "none": nothing there; "same": an earlier pull of this skill; "other": anything else (never replaced). */
async function existing(dir: string, skill: PullSkill): Promise<"none" | "same" | "other"> {
  try {
    if (!(await lstat(dir)).isDirectory()) return "other";
  } catch (err) {
    if (isMissing(err)) return "none";
    throw err;
  }
  try {
    const prov: unknown = JSON.parse(await readFile(path.join(dir, "PROVENANCE.json"), "utf8"));
    return isObject(prov) && prov.repo_id === skill.repo_id && prov.path === skill.path ? "same" : "other";
  } catch {
    return "other";
  }
}

/**
 * Pull one skill. Throws `PullError` (or a `GithubError`) and leaves the disk untouched when anything is wrong.
 * Only a successful pull changes the disk, and only under `options.root`.
 */
export async function pullSkill(
  github: Pick<GithubClient, "get">,
  skill: PullSkill,
  options: PullOptions,
): Promise<PullResult> {
  const { repoRoot } = options;
  const root = path.resolve(options.root);
  const name = skill.repo_full_name;
  if (!isRepoName(name)) throw new PullError("refused: the repository name is not owner/name");
  if (!HEX40.test(skill.commit_sha)) throw new PullError("refused: the pinned commit is not a 40-character SHA");

  const assertAllowed = (p: string, base: string): void => {
    if (["skills", ".claude"].some((d) => inside(fold(path.resolve(base, d)), fold(p))))
      throw new PullError("refused: the target falls under skills/ or .claude/");
  };
  const ownerDir = path.join(root, name.toLowerCase().replace("/", "__"));
  const dir = path.join(ownerDir, skillSlug(skill.path));
  if (!inside(root, dir)) throw new PullError("refused: the target is outside skill-hub/pulled");
  assertAllowed(dir, repoRoot);

  // 1. Read and check everything. Nothing is written yet.
  const repo = await github.get(`/repos/${name}`);
  if (!isObject(repo) || repo.id !== skill.repo_id)
    throw new PullError("refused: the repository id is not the scanned one");
  const listing = await github.get(`/repos/${name}/git/trees/${skill.commit_sha}?recursive=1`);
  if (!isObject(listing) || !Array.isArray(listing.tree)) throw new PullError("refused: unexpected tree answer");
  if (listing.truncated === true)
    throw new PullError("refused: GitHub truncated the file tree, so the pull would be partial");
  const { kept, skipped } = plan(listing.tree, skill.path);

  const files = await Promise.all(
    kept.map(async (f) => {
      const bytes = decode(await github.get(`/repos/${name}/git/blobs/${f.sha}`), f.rel);
      if (gitBlobSha(bytes) !== f.sha) throw new PullError(`refused: ${f.rel} does not match its git SHA`);
      return { ...f, bytes };
    }),
  );
  if (files.reduce((sum, f) => sum + f.bytes.length, 0) > MAX_TOTAL_BYTES)
    throw new PullError("refused: the files total over 5 MB");
  const license = await readLicense(github, name, skill.commit_sha);
  const warnings = license.text ? [] : [`no license found for ${name} at ${skill.commit_sha}`];
  const state = await existing(dir, skill);
  if (state === "other")
    throw new PullError(`refused: ${path.relative(root, dir)} is not a pulled skill, or a different skill`);

  const provenance = {
    repo_full_name: name,
    repo_id: skill.repo_id,
    path: skill.path,
    commit_sha: skill.commit_sha,
    license_spdx: license.spdx,
    source_url: `https://github.com/${name}/tree/${skill.commit_sha}${skill.path === "" ? "" : `/${skill.path.split("/").map(encodeURIComponent).join("/")}`}`,
    pulled_at: (options.now ?? (() => new Date()))().toISOString(),
    reviewed: false,
    files: files.map((f) => ({ path: f.rel, sha: f.sha, size: f.bytes.length })),
    skipped,
  };

  // 2. Write into a temp folder, then move it into place.
  await mkdir(root, { recursive: true });
  const realRoot = await realpath(root);
  assertAllowed(realRoot, await realpath(repoRoot)); // skill-hub/pulled may itself be a symlink
  const tmp = await mkdtemp(path.join(root, ".tmp-"));
  let old: string | null = null;
  try {
    await chmod(tmp, 0o755);
    for (const f of files) {
      const dest = path.resolve(tmp, ...f.rel.split("/"));
      if (!inside(tmp, dest) || dest === tmp)
        throw new PullError(`refused: ${f.rel} resolves outside the skill folder`);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, f.bytes, { mode: 0o644, flag: "wx" });
    }
    if (license.text) await writeFile(path.join(tmp, "LICENSE.source"), license.text, { mode: 0o644, flag: "wx" });
    await writeFile(path.join(tmp, "PROVENANCE.json"), `${JSON.stringify(provenance, null, 2)}\n`, {
      mode: 0o644,
      flag: "wx",
    });

    await mkdir(ownerDir, { recursive: true });
    if (!inside(realRoot, await realpath(ownerDir)))
      throw new PullError("refused: the owner folder leads outside skill-hub/pulled");
    if (state === "same") {
      old = path.join(root, `.tmp-old-${randomBytes(6).toString("hex")}`);
      await rename(dir, old);
    }
    try {
      await rename(tmp, dir);
    } catch (err) {
      if (old) await rename(old, dir).catch(() => {});
      throw err;
    }
  } catch (err) {
    await rm(tmp, { recursive: true, force: true });
    throw err;
  }
  if (old) await rm(old, { recursive: true, force: true }).catch(() => {});

  return { dir, files: files.map((f) => f.rel), skipped, warnings, licenseSpdx: license.spdx };
}
