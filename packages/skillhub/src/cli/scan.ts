import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { createPool, recordScan, upsertSkills } from "@idea-radar/db";
import { GithubClient } from "../github.js";
import { runScan, type ScanStore } from "../scan.js";
import { parseSources } from "../sources.js";

const SOURCES_FILE = new URL("../../../../skill-hub/sources.json", import.meta.url);

export interface CliDeps {
  /** Injected in tests. */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
  error?: (line: string) => void;
  readSources?: () => Promise<string>;
  openStore?: (databaseUrl: string) => Promise<{ store: ScanStore; close: () => Promise<void> }>;
}

async function openPgStore(databaseUrl: string): Promise<{ store: ScanStore; close: () => Promise<void> }> {
  const pool = createPool(databaseUrl);
  return {
    store: {
      start: () => recordScan(pool),
      save: (skills, scan) => upsertSkills(pool, skills, scan),
      finish: (scan, result) => recordScan(pool, scan, result),
    },
    close: () => pool.end(),
  };
}

/** `pnpm skillhub:scan`. Returns the exit code: 0 for an ok or partial scan, 1 for anything that stopped it. */
export async function main(env: Record<string, string | undefined>, deps: CliDeps = {}): Promise<number> {
  const log = deps.log ?? ((line: string) => console.log(line));
  const error = deps.error ?? ((line: string) => console.error(line));

  // Checked first, before any request or database connection.
  const token = env.GITHUB_TOKEN?.trim();
  if (!token) {
    error(
      "skillhub:scan: GITHUB_TOKEN is not set. Create a fine-grained token (public repositories, read-only, no scopes) and export it.",
    );
    return 1;
  }
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    error("skillhub:scan: DATABASE_URL is not set.");
    return 1;
  }

  let sources;
  try {
    sources = parseSources(JSON.parse(await (deps.readSources ?? (() => readFile(SOURCES_FILE, "utf8")))()));
  } catch (err) {
    error(`skillhub:scan: skill-hub/sources.json is not valid: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  const client = new GithubClient({ token, fetch: deps.fetch, sleep: deps.sleep });
  const { store, close } = await (deps.openStore ?? openPgStore)(databaseUrl);
  try {
    const result = await runScan(client, sources, store, {
      now: () => new Date(),
      log: (line) => log(`skillhub:scan: ${line}`),
    });
    log(`skillhub:scan: ${result.status}, ${result.skillCount} skill(s) saved`);
    return 0;
  } catch (err) {
    error(`skillhub:scan: failed: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  } finally {
    await close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.env);
}
