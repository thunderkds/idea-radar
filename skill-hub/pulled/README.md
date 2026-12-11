# Pulled skills

Files here were copied from GitHub by `pnpm skillhub:pull <repo_id>:<path>`, one folder per skill:
`<owner>__<repo>/<skill>/`, each with a `PROVENANCE.json` (repository, commit, license, pull time, `reviewed: false`)
and the repository's license text as `LICENSE.source`.

Pulled skills are not reviewed yet. Do not copy them into `skills/` or `.claude/`, and do not run their scripts, until the review gate (T049) passes.

The pull only copies files. It never runs, installs or loads them, and it leaves out any `.claude` or `skills` folder
inside a skill. Re-pulling a skill replaces its folder. This README is not touched by a pull.
