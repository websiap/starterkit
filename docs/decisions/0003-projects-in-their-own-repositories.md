# 0003: A project lives in its own repository or on a `usecase/*` branch

Date: 2026-12-11. Status: accepted; implemented in pull request #12. Plan: [docs/agent-skills/PLAN.md](../agent-skills/PLAN.md).

Revised 2026-12-22: the first version sent every new project to its own repository and kept `usecase/*` only for the branches that existed. That was stricter than the owner meant: the repository is an option, not the rule. Both homes are now equal choices, and `new-project --branch` makes a branch as easily as a repository.

## Context

Until this decision every project was a `usecase/*` branch of the starter's repository. That keeps merges easy (`sync-main`, `check-branches`, the push after every change to `main`) and suits the owner's own products, but not every project:

- a client project shares the starter's repository, its access list, its issues, and its tags;
- a project cannot be private while the starter is public, or the reverse;
- every project branch in one repository makes every fetch, branch list, and `check-branches` run larger.

Projects also repeat the same way of working: a spec agreed with the owner, HTML prototypes on the starter's look, a phased plan, and a handoff file rewritten at the end of each session. Each branch wrote these from scratch, and each coding agent had to rediscover the steps. The people and agents who work on projects use different harnesses (Claude Code, Codex, opencode, omp, Gemini CLI) and models.

## Decision

1. **A new project has one of two homes, and the owner picks.** Neither is the default: an agent asks when the user has not said, and does not suggest moving a project that already has a home.

   | | `usecase/*` branch of the starter | Its own repository |
   |---|---|---|
   | Fits | the owner's own products, apps for the installer catalog | client projects, anything private or with its own access list, issues, and tags |
   | Who can read it | everyone who can read the starter (public) | whoever the repository allows |
   | Starter changes | checked before each push to `main`, then merged automatically | a weekly pull request, or an issue when the merge fails |
   | Release | `<project>/v<version>`, with an installer package | `v<version>`, no installer package |
   | Made with | `bun run new-project --branch <worker-name>` | `bun run new-project <folder> <worker-name>` |

   Both commands name the project (`init-project`), copy the templates, check, test, and make the first commit. The branch gets its own worktree next to the main checkout and is never pushed by the script. The repository is a plain clone of the starter's `main`: its remote `upstream` is the starter, `origin` is the project, and `--origin` pushes it.
2. **Sync stays a merge**, with the same checks as before. `scripts/lib/upstream.ts` picks the starter's ref (`upstream/main`, else `origin/main`, else `main`), so `sync-main` (alias `sync-upstream`) and `init-project --check` work unchanged on a branch and in a project repository. In a project repository, `.github/workflows/sync-upstream.yml` runs the merge every week and opens a pull request when it passes, or an issue with the log when it does not.
3. **The Worker name `starter` marks the starter itself.** The sync scripts refuse on the starter's own `main`; the workflows that only make sense in one place (`check-branches` in the starter, `sync-upstream` in a project) skip elsewhere. The workflows ship on `main`, so a project gets them with its first clone and keeps them up to date through sync.
4. **The project documents start from templates** in `templates/project/` (outside `src/`, so the build and the plugin globs never see them): `AGENTS.project.md`, `docs/<project>/` with `SPEC.md`, `PLAN.md`, `HANDOFF.md`, a phase file, an optional `spec-interactive.html`, and prototypes whose theme is checked against `src/ui/style.css` by `tests/templates.test.ts`.
5. **The procedures are agent skills**, in the open `SKILL.md` format, in `.agents/skills/websiap-*/`. `.claude/skills` is a link to that folder, because Claude Code reads only its own. Each skill points to the scripts that do the exact work, and `tests/skills.test.ts` fails when a skill names a script or a starter path that no longer exists.

## Alternatives considered

- **A GitHub template repository.** A project made from a template has unrelated history, so every later merge from the starter conflicts in every file both changed. Rejected.
- **A GitHub fork.** A fork of a public repository is public, and a fork stays tied to its parent's network. Rejected for client projects.
- **Keep every project a branch.** Simplest for the starter, but it cannot keep a project private or separate. Rejected as the only way; kept as one of the two.
- **Put every new project in its own repository** (the first version of this decision). It gives up the automatic merges, the check before each push to `main`, and the installer catalog for projects that need no separation. Rejected in the revision.
- **Copy starter changes as patches** (cherry-pick, or a file sync tool). Loses the merge base, so `init-project --check` could no longer tell a starter file from a project edit. Rejected.
- **One skill folder per harness**, copies kept in step by hand. They drift. Rejected for one source and one link.

## Consequences

- The weekly workflow fetches the starter without credentials and needs only the workflow's own token, so it works while the starter is public. A private starter would need the workflow changed to read it with a token from a secret (never a token inside `STARTER_URL`, a plain variable); that is not built.
- **Known risk:** `check-branches` sees only this repository's `usecase/*` branches. A change on `main` that breaks a project in its own repository is found by that project's next sync (its pull request or issue), not before the push to `main`. Keep filters and slots backward compatible, as before.
- The installer catalog (`release.yml`, tags `<project>/v<version>`) still covers only `usecase/*` branches. A project in its own repository tags `v<version>`, and has no installer package unless it adds its own workflow.
- On Windows, git must check out the `.claude/skills` link as a link (`core.symlinks`, developer mode); otherwise Claude Code does not find the skills there, while the other harnesses read `.agents/skills` directly.
- A skill that describes a script must change with it. The skills test catches renamed scripts and paths, not changed behaviour: review the skills when a script they describe changes.
