/**
 * One skill found by a scan: a folder in a GitHub repository that holds a SKILL.md.
 * Keyed by `repoId` + `path` (never `repoFullName`, which changes when a repo is renamed).
 * All dates are ISO 8601 strings, as they come from the GitHub API.
 * Every text field is untrusted content from a remote repository.
 */
export interface SkillCandidate {
  repoId: number;
  repoFullName: string;
  /** Folder of the skill inside the repository. */
  path: string;
  /** The skill-hub/sources.json entry that found it. */
  source: string;
  name: string;
  description: string;
  /** SPDX id as GitHub reports it (can be "NOASSERTION" or "other"); null when no license. */
  licenseSpdx: string | null;
  stars: number;
  /** Last push to the repository (ISO 8601). */
  pushedAt: string;
  /** Last commit that touched the skill folder (ISO 8601), when known. */
  skillUpdatedAt: string | null;
  /** Commit the scan pinned; pull copies exactly this commit. */
  commitSha: string;
}
