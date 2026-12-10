import type { ScanHandle, ScanResult, SkillInput } from "@idea-radar/db";
import { parseDocument } from "yaml";
import { BudgetExhaustedError, GithubError, type GithubClient } from "./github.js";
import { isRepoName, type Source } from "./sources.js";
import { scoreSkill, THRESHOLDS } from "./scoring.js";
import type { SkillCandidate } from "./types.js";

/** Largest SKILL.md the scan reads. */
const MAX_SKILL_MD_BYTES = 64 * 1024;
const MAX_NAME_CHARS = 200;
const MAX_YAML_ALIASES = 10;
const HEX40 = /^[0-9a-f]{40}$/;

/** What a scan needs from GitHub: one method. */
type Github = Pick<GithubClient, "get">;

export interface ScanOptions {
  /** Progress lines; the scan strips control characters from them. */
  log?: (line: string) => void;
}

export interface ScanOutcome {
  /** `partial`: the scan did not see everything (truncated tree, budget stop, a repository that failed). */
  status: "ok" | "partial";
  skills: SkillCandidate[];
}

/** A repository response, narrowed to what the scan uses. Every field is untrusted until checked. */
interface Repo {
  id: number;
  fullName: string;
  stars: number;
  pushedAt: string;
  license: string | null;
  branch: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
/** Repository text is untrusted: no control or format character (terminal escape, bidi override) may reach the log. */
/** Repository text is untrusted: no control character (terminal escape) may reach the log. */
const clean = (line: string): string => line.replace(/[\p{Cc}\p{Cf}]/gu, "?");

/** name and description from the YAML frontmatter; empty strings when the block is missing or not plain YAML. */
function parseFrontmatter(source: string): { name: string; description: string } {
  const lines = (source.startsWith("\uFEFF") ? source.slice(1) : source).split(/\r?\n/);
  if (lines[0]?.trimEnd() !== "---") return { name: "", description: "" };
  const end = lines.findIndex((line, i) => i > 0 && (line.trimEnd() === "---" || line.trimEnd() === "..."));
  if (end < 0) return { name: "", description: "" };
  try {
    // Core schema: plain strings, numbers, booleans, null, lists, maps. A custom tag is a warning here and is refused.
    const doc = parseDocument(lines.slice(1, end).join("\n"), { schema: "core" });
    if (doc.errors.length > 0 || doc.warnings.length > 0) return { name: "", description: "" };
    const data: unknown = doc.toJS({ maxAliasCount: MAX_YAML_ALIASES });
    if (!isObject(data)) return { name: "", description: "" };
    return { name: text(data.name)?.trim() ?? "", description: text(data.description)?.trim() ?? "" };
  } catch {
    return { name: "", description: "" };
  }
}

/** True for errors that end the whole scan instead of one repository. */
const isFatal = (err: unknown): boolean =>
  err instanceof BudgetExhaustedError || (err instanceof GithubError && err.status === 401);

interface Context {
  github: Github;
  log: (line: string) => void;
  skills: SkillCandidate[];
  partial: boolean;
  seenNames: Set<string>;
  seenIds: Set<number>;
}

function readRepo(raw: unknown, wanted: string): Repo | string {
  if (!isObject(raw)) return "unexpected answer";
  if (raw.archived === true) return "archived";
  if (raw.disabled === true) return "disabled";
  const id = raw.id;
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0) return "no repository id";
  const branch = text(raw.default_branch);
  if (!branch || /(^|\/)\.\.?(\/|$)/.test(branch)) return "unusable default branch";
  const fullName = text(raw.full_name);
  const stars = raw.stargazers_count;
  const license = isObject(raw.license) ? text(raw.license.spdx_id) : undefined;
  return {
    id,
    fullName: fullName && isRepoName(fullName) ? fullName : wanted,
    stars: typeof stars === "number" && stars > 0 ? Math.trunc(stars) : 0,
    pushedAt: text(raw.pushed_at) ?? "",
    license: license ? license : null,
    branch,
  };
}

/** Skills of one repository, appended to `ctx.skills`. Throws only on errors that end the scan. */
async function scanRepo(ctx: Context, name: string, sourceId: string): Promise<void> {
  const { github, log } = ctx;
  const key = name.toLowerCase();
  if (ctx.seenNames.has(key)) return;
  ctx.seenNames.add(key);

  let repo: Repo;
  let head: string;
  let tree: unknown[];
  try {
    const found = readRepo(await github.get(`/repos/${name}`), name);
    if (typeof found === "string") {
      log(`skip ${name}: ${found}`);
      return;
    }
    repo = found;
    if (ctx.seenIds.has(repo.id)) return;
    ctx.seenIds.add(repo.id);

    const ref = await github.get(
      `/repos/${name}/git/ref/heads/${repo.branch.split("/").map(encodeURIComponent).join("/")}`,
    );
    const sha = isObject(ref) && isObject(ref.object) ? text(ref.object.sha) : undefined;
    if (!sha || !HEX40.test(sha)) {
      log(`skip ${name}: no commit SHA for the default branch`);
      return;
    }
    head = sha;
    const listing = await github.get(`/repos/${name}/git/trees/${head}?recursive=1`);
    if (!isObject(listing) || !Array.isArray(listing.tree)) {
      log(`skip ${name}: unexpected tree answer`);
      return;
    }
    tree = listing.tree;
    if (listing.truncated === true) {
      ctx.partial = true;
      log(`${name}: the file tree is truncated by GitHub; skills past the cut are not seen`);
    }
  } catch (err) {
    if (err instanceof GithubError && (err.status === 404 || err.status === 409)) {
      log(`skip ${name}: not found or empty (HTTP ${err.status})`);
      return;
    }
    throw err;
  }

  const found: { dir: string; sha: string; size: number }[] = [];
  const ignored: string[] = [];
  for (const entry of tree) {
    if (!isObject(entry) || entry.type !== "blob" || typeof entry.path !== "string") continue;
    const slash = entry.path.lastIndexOf("/");
    const base = entry.path.slice(slash + 1);
    if (base.toLowerCase() !== "skill.md") continue;
    if (base !== "SKILL.md") {
      ignored.push(entry.path);
      continue;
    }
    const dir = slash < 0 ? "" : entry.path.slice(0, slash);
    if (entry.mode === "120000") {
      log(`skip ${name}/${entry.path}: a symlink`);
      continue;
    }
    const blobSha = text(entry.sha);
    if (!blobSha || !HEX40.test(blobSha)) continue;
    found.push({ dir, sha: blobSha, size: typeof entry.size === "number" ? entry.size : 0 });
  }
  if (ignored.length > 0) {
    log(`${name}: ignored ${ignored.length} file(s) not named exactly SKILL.md (first: ${ignored[0]})`);
  }

  const settled = await Promise.allSettled(found.map((f) => readSkill(ctx, name, repo, head, sourceId, f)));
  const fatal = settled.find((r) => r.status === "rejected" && isFatal(r.reason));
  const kept: SkillCandidate[] = [];
  for (const r of settled) {
    if (r.status === "fulfilled") {
      if (r.value) kept.push(r.value);
    } else if (!isFatal(r.reason)) {
      ctx.partial = true;
      log(`${name}: a skill failed: ${r.reason instanceof Error ? r.reason.message : "unknown error"}`);
    }
  }
  kept.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  ctx.skills.push(...kept);
  log(`${name}: ${kept.length} skill(s)`);
  if (fatal && fatal.status === "rejected") throw fatal.reason;
}

async function readSkill(
  ctx: Context,
  name: string,
  repo: Repo,
  head: string,
  sourceId: string,
  file: { dir: string; sha: string; size: number },
): Promise<SkillCandidate | null> {
  const where = `${name}/${file.dir === "" ? "" : `${file.dir}/`}SKILL.md`;
  if (file.size > MAX_SKILL_MD_BYTES) {
    ctx.log(`skip ${where}: over 64 KB`);
    return null;
  }
  const blob = await ctx.github.get(`/repos/${name}/git/blobs/${file.sha}`);
  const content = isObject(blob) && blob.encoding === "base64" ? text(blob.content) : undefined;
  // base64 is 4 characters per 3 bytes (plus line breaks): refuse early, before decoding
  if (content === undefined || content.length > MAX_SKILL_MD_BYTES * 2) {
    ctx.log(`skip ${where}: unreadable or over 64 KB`);
    return null;
  }
  const bytes = Buffer.from(content, "base64");
  if (bytes.length > MAX_SKILL_MD_BYTES) {
    ctx.log(`skip ${where}: over 64 KB`);
    return null;
  }
  // Invalid UTF-8 becomes U+FFFD; the text is only read as data.
  const front = parseFrontmatter(new TextDecoder("utf-8").decode(bytes));
  const folder = file.dir === "" ? (name.split("/")[1] ?? name) : (file.dir.split("/").pop() ?? file.dir);

  let skillUpdatedAt: string | null = null;
  try {
    const query = `?${file.dir === "" ? "" : `path=${encodeURIComponent(file.dir)}&`}sha=${head}&per_page=1`;
    const commits = await ctx.github.get(`/repos/${name}/commits${query}`);
    const first = Array.isArray(commits) ? commits[0] : undefined;
    const commit = isObject(first) && isObject(first.commit) ? first.commit : undefined;
    const date = commit
      ? ((isObject(commit.committer) ? text(commit.committer.date) : undefined) ??
        (isObject(commit.author) ? text(commit.author.date) : undefined))
      : undefined;
    if (date && !Number.isNaN(Date.parse(date))) skillUpdatedAt = date;
  } catch (err) {
    if (isFatal(err)) throw err;
    ctx.log(`${where}: last-commit date unavailable`);
  }

  return {
    repoId: repo.id,
    repoFullName: repo.fullName,
    path: file.dir,
    source: sourceId,
    name: (front.name || folder).slice(0, MAX_NAME_CHARS),
    description: front.description.slice(0, THRESHOLDS.descriptionMaxLength),
    licenseSpdx: repo.license,
    stars: repo.stars,
    pushedAt: repo.pushedAt,
    skillUpdatedAt,
    commitSha: head,
  };
}

async function topicRepos(
  github: Github,
  topic: string,
  maxRepos: number,
  log: (line: string) => void,
): Promise<string[]> {
  const q = encodeURIComponent(`topic:${topic}`);
  const answer = await github.get(`/search/repositories?q=${q}&sort=stars&order=desc&per_page=${maxRepos}`);
  const items = isObject(answer) && Array.isArray(answer.items) ? answer.items : [];
  const names: string[] = [];
  for (const item of items.slice(0, maxRepos)) {
    const full = isObject(item) ? item.full_name : undefined;
    if (isRepoName(full)) names.push(full);
    else log(`topic ${topic}: ignored a result with an unusable repository name`);
  }
  return names;
}

/**
 * Find every skill in the listed repositories and topic searches. Returns what it saw; a partial result when
 * the scan had to stop or could not read everything. Throws only for a rejected token (401).
 * Nothing fetched is run, imported or written anywhere: SKILL.md is decoded to text and parsed as YAML data.
 */
export async function scanSources(github: Github, sources: Source[], options: ScanOptions = {}): Promise<ScanOutcome> {
  const emit = options.log ?? (() => {});
  const log = (line: string): void => emit(clean(line));
  const ctx: Context = { github, log, skills: [], partial: false, seenNames: new Set(), seenIds: new Set() };

  for (const source of sources) {
    try {
      const names =
        source.kind === "repo" ? [source.repo] : await topicRepos(github, source.topic, source.maxRepos, log);
      for (const name of names) {
        try {
          await scanRepo(ctx, name, source.id);
        } catch (err) {
          if (isFatal(err)) throw err;
          ctx.partial = true;
          log(`${name}: ${err instanceof Error ? err.message : "failed"}`);
        }
      }
    } catch (err) {
      if (err instanceof BudgetExhaustedError) {
        ctx.partial = true;
        log(`stopping: ${err.message}`);
        break;
      }
      if (isFatal(err)) throw err;
      ctx.partial = true;
      log(`source ${source.id}: ${err instanceof Error ? err.message : "failed"}`);
    }
  }
  return { status: ctx.partial ? "partial" : "ok", skills: ctx.skills };
}

/** Where a scan is logged and its skills saved; the CLI binds it to `@idea-radar/db`. */
export interface ScanStore {
  start(): Promise<ScanHandle>;
  save(skills: SkillInput[], scan: ScanHandle): Promise<void>;
  finish(scan: ScanHandle, result: ScanResult): Promise<void>;
}

function toInput(c: SkillCandidate, now: Date): SkillInput | null {
  const pushed = new Date(c.pushedAt);
  if (Number.isNaN(pushed.getTime())) return null;
  return {
    repo_id: c.repoId,
    path: c.path,
    repo_full_name: c.repoFullName,
    source: c.source,
    name: c.name,
    description: c.description,
    license_spdx: c.licenseSpdx,
    stars: c.stars,
    pushed_at: pushed,
    skill_updated_at: c.skillUpdatedAt === null ? null : new Date(c.skillUpdatedAt),
    commit_sha: c.commitSha,
    score: scoreSkill(c, now),
  };
}

/** One scan: log its start, find and score the skills, save them in one batch, log how it ended. */
export async function runScan(
  github: Github,
  sources: Source[],
  store: ScanStore,
  options: ScanOptions & { now: () => Date },
): Promise<{ status: "ok" | "partial"; skillCount: number }> {
  const log = options.log ?? (() => {});
  const scan = await store.start();
  try {
    const outcome = await scanSources(github, sources, options);
    // Floor to the UTC day so two scans on one day score the same (recency is the only part of the score that moves).
    const clock = options.now();
    const now = new Date(Date.UTC(clock.getUTCFullYear(), clock.getUTCMonth(), clock.getUTCDate()));
    const inputs: SkillInput[] = [];
    for (const c of outcome.skills) {
      const input = toInput(c, now);
      if (input) inputs.push(input);
      else log(clean(`skip ${c.repoFullName}/${c.path}: pushed_at is not a date`));
    }
    await store.save(inputs, scan);
    const result = { status: outcome.status, skillCount: inputs.length };
    await store.finish(scan, result);
    return result;
  } catch (err) {
    const error = err instanceof Error ? err.message : "scan failed";
    await store.finish(scan, { status: "failed", skillCount: 0, error }).catch(() => {});
    throw err;
  }
}
