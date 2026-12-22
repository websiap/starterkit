# Plan: projects in their own repository, agent skills, and the docs workflow

Status: phases 1 to 4 done on branch `feat/project-repos` (one commit per phase, then review fixes; one pull request to `main`), including the Phase 3 proof in another harness. Where the work stands: `docs/agent-skills/HANDOFF.md`.

## Goal

1. A new project starts in its own repository (private by default) and takes the starter's changes through `upstream`, as easily as `usecase/*` branches do today.
2. Whoever works on the starter or a project, with any harness or model, finds the procedures as agent skills, backed by scripts that do the exact work.
3. The spec → prototype → plan → build → handoff workflow used in bimbel, cf-manager, mailbox, donations, cms, and akuntansi becomes a template a project gets on day one.

## Decisions (with the user, 2026-12-11)

- Existing `usecase/*` branches stay where they are. A separate repository is an option for a new project, not the rule (corrected 2026-12-22, see the log).
- A project repository is a plain clone: remote `upstream` = the starter, `origin` = the project. Not a GitHub template (unrelated history makes every merge conflict) and not a fork (a fork of a public repository stays public).
- Sync stays a merge (`git merge upstream/main`), with the same checks as `sync-main`. Automatic sync opens a pull request in the project repository.
- The Worker name `starter` marks the starter. Its own `main` (branch `main`, Worker `starter`, no `upstream` remote) is where the sync scripts refuse to run. The ref they merge or compare with must have the Worker `starter` too (`scripts/starter.ts check-ref`), so a project clone without `upstream`, whose `origin/main` is the project itself, gets a clear message instead of a merge of the project into itself.
- Installer catalog releases for separate repositories are out of scope.
- Skills are prefixed `websiap-`. One source in `.agents/skills/`, linked from `.claude/skills`.
- Known risk: `check-branches` sees only `usecase/*` branches of this repository. A starter change that breaks a separate project is found by that project's weekly sync, not before the push to `main`.

## What exists (reuse, do not rebuild)

- `scripts/sync-main.sh`: merge, `bun install --frozen-lockfile`, `init-project --check --base`, `check`, `test`, rerere, conflict guidance. Refuses on branch `main`; fetches only `origin`.
- `scripts/init-project.mjs`: sets the names; `--check` compares with the merge-base (default `origin/main`) and refuses on `main`.
- `scripts/lib/core-edits.ts` (`SHARED_FILES`, `coreEdits`), tested by `tests/core-edits.test.ts`.
- `scripts/check-branches.sh` and `.github/workflows/check-branches.yml` (pattern for the sync workflow).
- Project docs on the branches (`git show fadlee/usecase/<name>:docs/<name>/...`):
  - `AGENTS.project.md`: reading order, reference product, domain terms table (code | UI | meaning), project rules, language exception for prototypes.
  - `SPEC.md`: scope / roles and access / data model / features / decisions (user, date) / acceptance. bimbel, cms, lms use this shape; akuntansi and mailbox use goals / non-goals / features by phase.
  - `PLAN.md`: links and status line, execution rules, decisions, phases with checkbox steps and Exit/Tests lines (or a table of `phases/Fn-*.md`), later, dated log.
  - `phases/Fn-*.md` (akuntansi): goal, status, data, rules, RPC, screens, steps.
  - `HANDOFF.md`: where the work stands, next, what exists, good to know.
  - `prototypes/`: `index.html` (page cards, role switch, reset), one HTML file per screen with `<main id="page" data-title>` and `window.render()`, `assets/theme.js` (the starter's Tailwind v4 theme and shadcn recipes for the browser CDN), `assets/shell.js` (the starter Shell in plain HTML: sidebar, top bar, breadcrumb, prototype bar, `UI` helpers), `assets/data.js` (seed data and `S` state in `localStorage`).
  - `spec-interactive.html`: overview, feature map, roles, architecture, data model, rule simulator, states and flows, prototype links, plan, decisions.
- `theme.js` and `shell.js` differ per branch only in project additions (print rules, `rp`, `size`, checkbox). The colour tokens equal `src/ui/style.css`.

## Phase 1: sync scripts work with `upstream` (pull request to `main`)

1. `scripts/lib/upstream.ts`: resolve the starter ref. `upstream/main` when a remote `upstream` exists, else `origin/main`, else local `main`. Tell the starter's own `main` from a project (branch `main` and no `upstream` remote). `scripts/starter.ts` exposes both to shell scripts. Vitest tests in `tests/upstream.test.ts` (pure functions over remote lists).
2. `sync-main.sh`: default ref from step 1; fetch the remote the ref names, not only `origin`; refuse on the starter's own `main` (step 1), so a project repository on its `main` can sync. Keep the name `sync-main` and add `sync-upstream` as an alias in `package.json`.
3. `init-project.mjs`: the same default base and the same guard.
4. Proof: `bun run check`, `bun run test`, and in the scratchpad: clone, rename remote to `upstream`, init, commit, add a commit on a copy of the starter, `bun run sync-main` merges it and passes. `check-branches` passes on the pull request.

Done when a `usecase/*` branch and a separate clone both sync with no argument.

## Phase 2: templates and `new-project` (pull request to `main`)

1. `templates/project/` on `main` (outside `src/`, so the build and the plugin globs never see it):
   - `AGENTS.project.md`, `docs/HANDOFF.md`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/phases/F0-example.md`: headings and one-line guidance per section, taken from the branches above. Placeholders `{{project}}`, `{{appName}}`, `{{date}}`.
   - `docs/prototypes/`: `index.html`, `app-example.html`, `assets/theme.js`, `assets/shell.js`, `assets/data.js`. `shell.js` reads `PROTO = { app, nav, roles }` from `data.js`, so a project edits only `data.js`, its pages, and an optional `assets/project.css`. `theme.js` sets `P` (`rp`, `digits`, `icons`, `toast`); `shell.js` sets `UI` (`esc`, `date`, `sheet`, `dialog`, `field`, `head`).
   - `docs/spec-interactive.html`: optional, the section skeleton above.
2. `tests/templates.test.ts`: the `:root` and `.dark` tokens in `templates/project/docs/prototypes/assets/theme.js` equal `src/ui/style.css`; the Tailwind and lucide versions it pins equal `package.json`. A theme change on `main` then fails until the template follows.
3. `scripts/new-project.ts` (`bun run new-project <folder> <worker-name> [--app-name <name>] [--origin <url>]`): clone the starter's `main` into `<folder>` with the remote named `upstream`, run `init-project`, copy `templates/project/` into `AGENTS.project.md` and `docs/<worker-name>/` with the placeholders filled, `bun install`, `check`, `test`, first commit, and with `--origin` add the remote and push. Refuses an existing folder.
4. `.github/workflows/sync-upstream.yml` (shipped on `main`, skipped when the Worker is `starter`): weekly and manual. Fetch `upstream`, run `sync-main` on a new branch, open a pull request on success, open an issue on conflict or failure. Needs only `GITHUB_TOKEN` when the starter is public.
5. Proof: `new-project` into the scratchpad produces a repository whose `init-project --check`, `check`, and `test` pass, and whose prototypes open with `python3 -m http.server`. `bun run check` and `bun run test` on `main`.

Done when one command gives a ready project with docs and prototypes, and its sync is automatic.

## Phase 3: skills

1. Verify which folder each harness reads (Claude Code, Codex, opencode, omp, Gemini CLI). Keep `.agents/skills/` as the source; add a link only where one is needed. Record the result in the README.
2. Skills, each at most ~100 lines: when to use, the exact commands, the rules that apply, and "Done when".

   | Skill | Covers |
   |---|---|
   | `websiap-new-project` | `new-project`, first deploy names, what not to rename |
   | `websiap-sync-upstream` | `sync-main`, conflict rules (keep project names, take the starter's changes), the sync pull request |
   | `websiap-spec` | interview, `SPEC.md` sections, decisions with user and date, acceptance |
   | `websiap-prototype` | pages on the template shell, seed data, role switch, serving, 360 px check; prototypes are Indonesian and not the source of truth |
   | `websiap-plan` | phases from SPEC, steps with Exit/Tests, phase files for large projects, "needs main first" |
   | `websiap-add-plugin` | `plugin.ts`, migrations, `write`/`read`, routes, settings, tests (points to `docs/plugins/SPEC.md`) |
   | `websiap-handoff` | rewrite `HANDOFF.md` at session end, same commit as the work |
   | `websiap-release` | the release rules now in `AGENTS.md` |

3. Proof: a fresh session in another harness, given only "start a project for X", finds and follows `websiap-new-project` and `websiap-spec`.

## Phase 4: docs

1. `docs/decisions/0003-projects-in-their-own-repositories.md`: the decisions above and the known risk.
2. `AGENTS.md`: "Merging the starter" covers both a branch and a repository; a short "Skills" section pointing to `.agents/skills/` and the workflow order; the release section shortened to the rules, with the procedure in `websiap-release`.
3. `README.md`: "Start a new project" leads with `new-project`; the branch path stays for existing projects.

## Later (not planned yet)

- Run a separate project's checks before a push to `main` (a list of project repositories in `check-branches`).
- Installer catalog entries built from separate repositories.

## Log

- 2026-12-11: plan written after surveying the 19 `usecase/*` branches' docs and prototypes.
- 2026-12-11: Phase 1 (`dc5c81948`) and Phase 2 (`f60573c65`) committed. `new-project` and the sync into a scratch clone ran end to end.
- 2026-12-12: Phase 3: eight skills in `.agents/skills/`, `.claude/skills` links to them, `tests/skills.test.ts` checks their frontmatter, length, `bun run` scripts, and paths. Phase 4: ADR 0003, README ("Start a new project", "Keep a project up to date", "Agent skills"), AGENTS.md ("Skills", merging and releasing for both a branch and a repository). The Phase 3 proof (a fresh session in another harness) is left for the reviewer.
- 2026-12-12: review fixes. A clone without `upstream` used to merge its own `origin/main` into itself; now `bun scripts/starter.ts check-ref` (in `sync-main.sh` and `init-project --check`) refuses a ref whose Worker is not `starter`. `new-project` clones the starter's `main`, not whatever branch the source has checked out. The spec skill changes documents only and writes unanswered choices as decisions marked "proposed, not confirmed" plus an **Open questions** section, now in the SPEC template. Disabling starter plugins moved from `new-project` to the plan's setup phase.
- 2026-12-12: Phase 3 proof with opencode (Codex had no API key; omp answered 401). Given only "start a clinic queue app, I will not answer questions", it found `websiap-new-project` and `websiap-spec`, made `klinik-antrean`, and wrote a draft SPEC with decisions, open questions, 17 TC and 3 BC checks, and the domain terms in `AGENTS.project.md`. It read `websiap-plan` and held it back because the SPEC is not approved. Misses, fixed above: it cloned the checked-out branch, and it edited `src/project/config.ts` before the plan.
- 2026-12-22: correction by the owner: a new project may live on a `usecase/*` branch or in its own repository. ADR 0003, `AGENTS.md`, `README.md`, the templates, and `websiap-new-project` now present both as equal choices, and `bun run new-project --branch <worker-name>` makes the branch and its worktree.
