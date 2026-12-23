# Handoff: projects in their own repository, agent skills

Plan and step status: `docs/agent-skills/PLAN.md`. Decision record: `docs/decisions/0003-projects-in-their-own-repositories.md`.

## Where the work stands (2026-12-12)

- Branch `feat/project-repos`, one commit per phase (1 to 4), one pull request to `main`.
- All four phases are built, reviewed, and fixed. `bun run check` and `bun run test` pass on the branch.
- The Phase 3 proof is done, with opencode; the result is in the plan's log. Codex (no API key) and omp (401) could not run here.

## Next

1. Review and merge the pull request. `check-branches` runs on it, because it touches scripts and `vitest.config.ts`.
2. After the merge, create the first real project with `bun run new-project` and let its weekly sync run once.
3. When a harness misses or misreads a skill, fix its `description` or steps; do not add a harness-specific copy.

## What exists

- Scripts:
  - `scripts/lib/upstream.ts`: the starter's ref. It is `upstream/main` when an `upstream` remote exists, otherwise `origin/main`. `notStarterProblem` refuses a ref whose Worker is not `starter` (a project clone without `upstream`).
  - `scripts/starter.ts`: the shell entry to `upstream.ts` (`ref`, `remote`, `check-ref`, `is-main`, `worker`). `sync-main.sh` and `init-project --check` run `check-ref`.
  - `scripts/new-project.ts`: makes a project from the starter, in its own repository or, with `--branch`, on a `usecase/*` branch in its own worktree.
  - `scripts/sync-main.sh`: run with `bun run sync-upstream` or `bun run sync-main`. Works for both a project repository and a `usecase/*` branch.
- Workflows:
  - `.github/workflows/sync-upstream.yml`: runs in a project repository. Weekly sync pull request, or an issue when the sync fails.
  - `check-branches.yml`: skipped outside the starter.
- `templates/project/`: what `new-project` copies into a project:
  - `AGENTS.project.md`
  - `SPEC`, `PLAN`, `HANDOFF`, a phase file, and `spec-interactive.html`
  - a prototype shell
- `.agents/skills/websiap-*`: eight skills for the steps of one project, and `websiap-orchestrator` (with its `brief.sh`) to run many projects from one session. `.claude/skills` is a symlink to `../.agents/skills`.
- Tests:
  - `tests/upstream.test.ts`
  - `tests/templates.test.ts`
  - `tests/skills.test.ts`: checks frontmatter, length, `bun run` scripts, and the paths each skill names.

## Good to know

- The Worker name `starter` marks the starter. The scripts and both workflows use it to tell the starter from a project, so do not rename it on `main`.
- `sync-upstream.yml` fetches the starter anonymously from `STARTER_URL` (a repository variable). The default is the public `websiap/starterkit`, and a private starter is not supported.
- A pull request opened by the workflow token does not start CI. Close and reopen it to run the checks.
- On Windows, `.claude/skills` is a real symlink only with git `core.symlinks=true`. Without it, Claude Code does not see the skills; other harnesses read `.agents/skills` directly.
- `check-branches` sees only this repository's `usecase/*` branches. A starter change that breaks a separate project shows up in that project's weekly sync.
