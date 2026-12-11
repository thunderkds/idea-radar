// Test helper: a fake api.github.com behind an injectable `fetch`. No network. Used only by *.test.ts.
import { createHash } from "node:crypto";
import { GithubClient } from "./github.js";

export const TOKEN = "ghp_SECRETSECRETSECRETSECRETSECRET123456";

export interface FakeRepo {
  id: number;
  fullName: string;
  stars?: number;
  pushedAt?: string;
  license?: string | null;
  branch?: string;
  /** path -> file text, or raw bytes */
  files?: Record<string, string | Uint8Array>;
  /** override the size the tree reports for a path */
  treeSizes?: Record<string, number>;
  archived?: boolean;
  disabled?: boolean;
  fork?: boolean;
  truncated?: boolean;
  /** the tree call answers 409 (empty repository) */
  empty?: boolean;
  /** the repo call answers 404 */
  missing?: boolean;
  /** last commit date per folder; default `commitDate` */
  commitDates?: Record<string, string>;
  /** tree entries carry the real git blob SHA of their content (the pull verifies it); default is a made-up SHA */
  gitShas?: boolean;
  /** git mode per path in the tree; default 100644 */
  modes?: Record<string, string>;
  /** extra raw tree entries (symlinks, submodules, directories, hostile paths), appended as they are */
  rawTree?: Record<string, unknown>[];
  /** the blob endpoint answers with these bytes for a path instead of its real content (a SHA mismatch) */
  served?: Record<string, string | Uint8Array>;
  /** text of the license file; default is a short text when `license` is not null */
  licenseText?: string;
}

export const COMMIT_DATE = "2026-11-20T00:00:00Z";
export const sha = (n: number): string => n.toString(16).padStart(40, "0");
/** The git object id of a blob: sha1("blob <length>\0" + bytes). */
export const gitBlobSha = (bytes: Uint8Array): string =>
  createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const toBytes = (content: string | Uint8Array): Uint8Array =>
  typeof content === "string" ? new TextEncoder().encode(content) : content;

export interface Fake {
  fetch: typeof fetch;
  calls: { url: string; headers: Headers }[];
  /** run before routing; return a Response to answer instead */
  intercept?: (url: URL, n: number) => Response | undefined;
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

export function fakeGitHub(
  repos: FakeRepo[],
  options: {
    /** topic -> full names, in the order the search returns them */
    topics?: Record<string, string[]>;
    intercept?: (url: URL, n: number) => Response | undefined;
    /** `x-ratelimit-remaining` starts here and drops by one per non-search call */
    budgetStart?: number;
  } = {},
): Fake {
  const byName = new Map(repos.map((r) => [r.fullName.toLowerCase(), r]));
  const blobs = new Map<string, Uint8Array>();
  const calls: Fake["calls"] = [];
  const head = (r: FakeRepo): string => sha(r.id * 1000 + 1);

  const route = (url: URL): Response => {
    const path = url.pathname;
    if (path === "/search/repositories") {
      const q = url.searchParams.get("q") ?? "";
      const names = options.topics?.[q.replace(/^topic:/, "")] ?? [];
      const per = Number(url.searchParams.get("per_page") ?? "30");
      return json({ items: names.slice(0, per).map((full_name) => ({ full_name })) });
    }
    const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path);
    const repo = m ? byName.get(m[1].toLowerCase()) : undefined;
    if (!m || !repo || repo.missing) return json({ message: "Not Found" }, 404);
    const rest = m[2] ?? "";
    const branch = repo.branch ?? "main";
    if (rest === "") {
      return json({
        id: repo.id,
        full_name: repo.fullName,
        stargazers_count: repo.stars ?? 0,
        pushed_at: repo.pushedAt ?? "2026-12-01T00:00:00Z",
        license: repo.license === null ? null : { spdx_id: repo.license ?? "MIT" },
        default_branch: branch,
        archived: repo.archived ?? false,
        disabled: repo.disabled ?? false,
        fork: repo.fork ?? false,
      });
    }
    if (rest === `/git/ref/heads/${branch}`) return json({ object: { sha: head(repo), type: "commit" } });
    if (rest === `/git/trees/${head(repo)}`) {
      if (repo.empty) return json({ message: "Git Repository is empty." }, 409);
      let n = 0;
      const tree: unknown[] = Object.entries(repo.files ?? {}).map(([p, content]) => {
        const bytes = toBytes(content);
        const blobSha = repo.gitShas ? gitBlobSha(bytes) : sha(repo.id * 1000 + 100 + ++n);
        const served = repo.served?.[p];
        blobs.set(`${repo.id}:${blobSha}`, served === undefined ? bytes : toBytes(served));
        const mode = repo.modes?.[p] ?? "100644";
        return { path: p, mode, type: "blob", sha: blobSha, size: repo.treeSizes?.[p] ?? bytes.length };
      });
      tree.push(...(repo.rawTree ?? []));
      return json({ sha: head(repo), tree, truncated: repo.truncated ?? false });
    }
    const blob = /^\/git\/blobs\/([0-9a-f]{40})$/.exec(rest);
    if (blob) {
      const bytes = blobs.get(`${repo.id}:${blob[1]}`);
      if (!bytes) return json({ message: "Not Found" }, 404);
      return json({ encoding: "base64", size: bytes.length, content: Buffer.from(bytes).toString("base64") });
    }
    if (rest === "/license") {
      // like GitHub, the license at the requested ref; only the repository's head commit exists here
      const text = repo.licenseText ?? (repo.license === null ? undefined : `${repo.license ?? "MIT"} license text\n`);
      if (url.searchParams.get("ref") !== head(repo) || text === undefined) return json({ message: "Not Found" }, 404);
      return json({
        name: "LICENSE",
        path: "LICENSE",
        encoding: "base64",
        content: Buffer.from(text).toString("base64"),
        license: { spdx_id: repo.license ?? "MIT" },
      });
    }
    if (rest === "/commits") {
      const dir = url.searchParams.get("path") ?? "";
      const date = repo.commitDates?.[dir] ?? COMMIT_DATE;
      return json([
        { sha: sha(repo.id * 1000 + 2), commit: { committer: { date }, author: { date: "2000-01-01T00:00:00Z" } } },
      ]);
    }
    return json({ message: "Not Found" }, 404);
  };

  const fake: Fake = {
    calls,
    fetch: async (input, init) => {
      const call = { url: String(input), headers: new Headers(init?.headers) };
      calls.push(call);
      const url = new URL(call.url);
      const answered = options.intercept?.(url, calls.length);
      const res = answered ?? route(url);
      if (options.budgetStart !== undefined && !url.pathname.startsWith("/search/")) {
        const remaining = options.budgetStart - calls.filter((c) => !c.url.includes("/search/")).length;
        res.headers.set("x-ratelimit-remaining", String(remaining));
        res.headers.set("x-ratelimit-reset", String(Math.floor(Date.now() / 1000) + 3600));
      }
      return res;
    },
  };
  return fake;
}

/** A client on the fake, with a sleep that returns at once and records what it was asked for. */
export function fakeClient(fake: Fake, over: { reserve?: number } = {}): { client: GithubClient; sleeps: number[] } {
  const sleeps: number[] = [];
  let clock = Date.now();
  const client = new GithubClient({
    token: TOKEN,
    fetch: fake.fetch,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    ...over,
  });
  return { client, sleeps };
}
