import { readFile } from "node:fs/promises";

export interface RepoSource {
  id: string;
  kind: "repo";
  /** "owner/name" */
  repo: string;
}

export interface TopicSource {
  id: string;
  kind: "topic";
  topic: string;
  /** Most repositories the topic search may return (1..50). */
  maxRepos: number;
}

export type Source = RepoSource | TopicSource;

export const MAX_TOPIC_REPOS = 50;

const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** GitHub login (no leading hyphen) + "/" + repository name. */
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}$/;
/** GitHub topics: lower-case letters, digits and hyphens. */
const TOPIC = /^[a-z0-9][a-z0-9-]{0,49}$/;

/** True for "owner/name" with only characters that are safe inside an API path. */
export function isRepoName(value: unknown): value is string {
  return typeof value === "string" && REPO.test(value) && !value.endsWith("/.") && !value.endsWith("/..");
}

/** Validate the parsed `skill-hub/sources.json`; throws on the first problem, before any request is made. */
export function parseSources(raw: unknown): Source[] {
  if (!Array.isArray(raw)) throw new Error("sources: the file must hold a list of entries");
  const seen = new Set<string>();
  return raw.map((entry: unknown, index): Source => {
    const where = `sources: entry ${index}`;
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw new Error(`${where} must be an object`);
    }
    const e = entry as Record<string, unknown>;
    if (typeof e.id !== "string" || !ID.test(e.id)) {
      throw new Error(`${where}: id must be 1-64 letters, digits, "." "_" or "-"`);
    }
    if (seen.has(e.id)) throw new Error(`${where}: duplicate id "${e.id}"`);
    seen.add(e.id);
    if (e.kind === "repo") {
      if (!isRepoName(e.repo)) throw new Error(`${where} ("${e.id}"): repo must look like "owner/name"`);
      return { id: e.id, kind: "repo", repo: e.repo };
    }
    if (e.kind === "topic") {
      if (typeof e.topic !== "string" || !TOPIC.test(e.topic)) {
        throw new Error(`${where} ("${e.id}"): topic must be lower-case letters, digits and hyphens`);
      }
      const max = e.maxRepos;
      if (typeof max !== "number" || !Number.isInteger(max) || max < 1 || max > MAX_TOPIC_REPOS) {
        throw new Error(`${where} ("${e.id}"): maxRepos must be a whole number from 1 to ${MAX_TOPIC_REPOS}`);
      }
      return { id: e.id, kind: "topic", topic: e.topic, maxRepos: max };
    }
    throw new Error(`${where} ("${e.id}"): kind must be "repo" or "topic"`);
  });
}

/** Read and validate a sources file. */
export async function loadSources(file: string | URL): Promise<Source[]> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (err) {
    throw new Error(`cannot read sources file ${String(file)} (sources.json): ${(err as Error).message}`, {
      cause: err,
    });
  }
  return parseSources(raw);
}
