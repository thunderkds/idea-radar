import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { createPool, getSkill, type StoredSkill } from "@idea-radar/db";
import { GithubClient } from "../github.js";
import { pullSkill } from "../pull.js";

const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const USAGE =
  "usage: pnpm skillhub:pull <repo_id>:<path>   (the id is shown by the scan; the repository root is <repo_id>:)";

/** Repository text is untrusted: no control or format character (terminal escape, bidi override) may reach output. */
const clean = (line: string): string => line.replace(/[\p{Cc}\p{Cf}]/gu, "?");

export interface PullCliDeps {
  /** Injected in tests. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  error?: (line: string) => void;
  now?: () => Date;
  /** The `skill-hub/pulled` folder and this repository's root. */
  root?: string;
  repoRoot?: string;
  openStore?: (
    databaseUrl: string,
  ) => Promise<{ getSkill: (id: string) => Promise<StoredSkill | null>; close: () => Promise<void> }>;
}

async function openPgStore(databaseUrl: string) {
  const pool = createPool(databaseUrl);
  return { getSkill: (id: string) => getSkill(pool, id), close: () => pool.end() };
}

/** `pnpm skillhub:pull <skill-id>`. Returns the exit code: 0 when the skill was copied, 1 for anything else. */
export async function main(
  env: Record<string, string | undefined>,
  argv: string[],
  deps: PullCliDeps = {},
): Promise<number> {
  const log = (line: string): void => (deps.log ?? ((l: string) => console.log(l)))(`skillhub:pull: ${clean(line)}`);
  const error = (line: string): void =>
    (deps.error ?? ((l: string) => console.error(l)))(`skillhub:pull: ${clean(line)}`);

  // Checked first, before any request or database connection.
  const token = env.GITHUB_TOKEN?.trim();
  if (!token) {
    error(
      "GITHUB_TOKEN is not set. Create a fine-grained token (public repositories, read-only, no scopes) and export it.",
    );
    return 1;
  }
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    error("DATABASE_URL is not set.");
    return 1;
  }
  if (argv.length !== 1) {
    error(USAGE);
    return 1;
  }
  const id = argv[0];

  const repoRoot = deps.repoRoot ?? REPO_ROOT;
  const root = deps.root ?? path.join(repoRoot, "skill-hub", "pulled");
  const store = await (deps.openStore ?? openPgStore)(databaseUrl);
  try {
    const skill = await store.getSkill(id);
    if (!skill) {
      error(`skill ${id} not found, run skillhub:scan first`);
      return 1;
    }
    const client = new GithubClient({ token, fetch: deps.fetch, sleep: deps.sleep });
    const result = await pullSkill(client, skill, { root, repoRoot, now: deps.now });
    log(`pulled ${result.files.length} file(s) into ${path.relative(repoRoot, result.dir).split(path.sep).join("/")}`);
    for (const s of result.skipped) log(`skipped ${s.path} (${s.reason})`);
    for (const w of result.warnings) log(`warning: ${w}`);
    log("pulled skills are not reviewed yet: do not copy them into skills/ or .claude/, and do not run their scripts");
    return 0;
  } catch (err) {
    error(`failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    await store.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.env, process.argv.slice(2));
}
