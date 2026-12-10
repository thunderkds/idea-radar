-- T044: skills found by the Skill hub scanner (one row per skill) and the log of each scan (one row per scan).
-- Additive only: two new tables, nothing in ideas / runs / schema_migrations is touched.
-- Rollback (manual; the runner has no down step). Run in one session, then deploy the previous code:
-- Rollback: DROP TABLE skills, skill_scans; DELETE FROM schema_migrations WHERE name = '002_skills.sql'

CREATE TABLE skills (
  -- numeric GitHub repository id: stable across renames and transfers (never key on repo_full_name)
  repo_id          bigint NOT NULL CONSTRAINT skills_repo_id_check CHECK (repo_id >= 0),
  -- folder that holds SKILL.md, exactly as GitHub reports it; '' for a SKILL.md at the repository root
  path             text NOT NULL,
  repo_full_name   text NOT NULL,
  -- id of the entry in skill-hub/sources.json that found it
  source           text NOT NULL,
  name             text NOT NULL,
  description      text NOT NULL,
  -- SPDX id of the repository license; NULL when GitHub reports none
  license_spdx     text,
  stars            integer NOT NULL CONSTRAINT skills_stars_check CHECK (stars >= 0),
  pushed_at        timestamptz NOT NULL,
  -- last commit that touched the folder; NULL when unknown
  skill_updated_at timestamptz,
  -- the commit `pull` copies: 40 lower-case hex characters
  commit_sha       text NOT NULL CONSTRAINT skills_commit_sha_check CHECK (commit_sha ~ '^[0-9a-f]{40}$'),
  -- finite only (refuses NaN and both infinities); the scale itself belongs to packages/skillhub
  score            real NOT NULL CONSTRAINT skills_score_finite_check CHECK (score > '-Infinity' AND score < 'Infinity'),
  first_seen       timestamptz NOT NULL,
  last_seen        timestamptz NOT NULL,
  PRIMARY KEY (repo_id, path)
);

CREATE INDEX skills_score_idx ON skills (score DESC, repo_id, path);

CREATE TABLE skill_scans (
  id          bigserial PRIMARY KEY,
  started_at  timestamptz NOT NULL DEFAULT now(),
  -- finished_at and status stay NULL while the scan runs, and for good if the process dies before it finishes
  finished_at timestamptz,
  status      text CHECK (status IN ('ok', 'partial', 'failed')),
  skill_count integer NOT NULL DEFAULT 0,
  error       text
);
