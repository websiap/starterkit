# Agent guide

Rules for coding agents working in this repository. `README.md` is the full reference; this file lists what is easy to get wrong. `main` is the starter. A project built on it lives either on a `usecase/*` branch of the starter's repository or in its own repository with the starter as the remote `upstream`. Both are equal choices, for new projects too, and the user picks: ask when they have not said, and never suggest moving a project that already has a home (`docs/decisions/0003-projects-in-their-own-repositories.md`). Both merge the starter regularly. This file comes from the starter: keep project-specific notes out of it (see the end).

## Commands

- `bun run check`: typecheck. `bun run test`: Vitest inside workerd. Run both before you say a change is done. Never `bun test` (Bun's own runner cannot load the Worker).
- When other work runs at the same time on a busy machine, run `bun run test --maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` (these flags override `vitest.config.ts`). If a test fails only by time limit there, run it again alone before changing it.
- `bun run dev` for the app. Do not run `dev` and `preview` at the same time (shared local data).
- Local dev account: `admin` / `Password123!@#`. Sign in with it for browser checks; create it on `/setup` when local data is new. Do not reset local data (`.wrangler/state`) unless the account is missing or the user asks. Local only, never on a deployed Worker.
- `bun run new-project --branch <worker-name>`: start a project on a `usecase/*` branch, in its own worktree. `bun run new-project <folder> <worker-name>`: start one in its own repository (skill `websiap-new-project`).
- `bun run init-project` and `bun run sync-upstream` (same script as `sync-main`): see "Project names" and "Merging the starter".
- `bun run check-branches`: merges the current commit into a copy of every `usecase/*` branch and runs what `sync-main` would. GitHub Actions runs it for every pull request to `main` and push to `main` (`.github/workflows/check-branches.yml`), and after a push to `main` pushes the merge to each branch that passed; for a change to a plugin contract, a filter, or a slot, open a pull request and wait for it, or run it locally before pushing.

## Skills

The workflow of a project is in agent skills, `.agents/skills/websiap-*/SKILL.md` (Claude Code reads them through the `.claude/skills` link). In order: `websiap-new-project`, `websiap-spec`, `websiap-prototype`, `websiap-plan`, `websiap-add-plugin`, `websiap-handoff`, `websiap-sync-upstream`, `websiap-release`. Across projects: `websiap-orchestrator`, only when the user asks for it. Use the matching one; if your agent does not load skills, read its `SKILL.md`. A skill describes scripts and rules found elsewhere: when you change one of those, change the skill in the same commit (`tests/skills.test.ts` catches only renamed scripts and paths).

## Language

UI text and API error messages are in Indonesian. Code, comments, commit messages, and docs are in English.

- In the starter, every text a person can see goes through `t('Simpan')` from `@/locale`: the Indonesian text is the key, written as a literal. Variables are placeholders (`t('Hapus {name}?', { name })`); translate whole sentences, never glued pieces. Elements inside a sentence: `rich` (`src/ui/rich.tsx`). A sentence that says "Anda": `you(anda, kamu)` from `@/app.config`. Dates and numbers take `LOCALE`, never `'id-ID'`.
- A new or changed text needs its Malay in `src/locale/ms-MY.ts` in the same commit: Malaysian Malay, not Indonesian with small edits. `tests/locale.test.ts` fails without it, and on Indonesian text outside `t`.
- A project picks the language with `locale` in `src/project/config.ts`, and writes its own text directly in that language, without `t`. Tests always run in Indonesian (`id-ID`).
- MCP tool descriptions (for models) and errors thrown for developers stay in English, without `t`.

## Reuse before building

- Before you design, plan, or build a piece (a feature, a helper, a test, a step in a spec), look for it on `main` (`README.md`, `docs/plugins/SPEC.md`, `src/features/`) and in the other `usecase/*` branches (`git grep <pattern> origin/usecase/<name>`). Most pieces exist somewhere already: uploads, rate limits, slugs, Markdown, search, sockets, jobs.
- Import what `main` has. Copy another branch's approach and its tests; never import across branches.
- Do not plan a check or test that `main` or another branch already proves. Propose a change on `main` only after showing that neither has a way to do it.

## Layering

- `src/features/<name>/routes/*`: thin. Read the request, validate with the feature's `contract.ts`, call `database(c.env).<method>()`, return JSON or a view. No SQL.
- `src/features/<name>/server.ts`: SQL and rules. Runs only inside the Durable Object. No Hono, no `Response`. Do not `await` between a check and the write that depends on it.
- `src/features/<name>/plugin.ts`: one RPC entry per operation, delegating to the feature's `server.ts`. No logic there.
- Ownership ("this record is mine") is checked in `server.ts`. A record the user does not own answers like a missing one (404).
- Client code never imports `features/*/server.ts` or public views.
- No controller, service, or repository layers, single-implementation interfaces, or barrel files.
- React files start with `/** @jsxImportSource react */` (the default JSX runtime is Hono's).

## Plugins and the Durable Object `Db`

The contract in full: `docs/plugins/SPEC.md`. Why: `docs/decisions/0001-plugins-instead-of-core-edits.md`.

- A feature declares itself in `src/features/<name>/plugin.ts` (`definePlugin`, found automatically): its migrations, its `Db` RPC methods, and its short-lived tables (`rowlessTables`, left out of backups). A project adds features this way; it does not edit `src/server/db.ts`, `src/server/migrations.ts`, or `src/features/backup/dump.ts`.
- **Every RPC method that writes** is wrapped in `write(...)` (it runs inside the backup write lock), including writes to short-lived tables (sessions, attempts); one that only reads in `read(...)`. Without the lock a backup can capture half a change. `tests/backup-lock.test.ts` cannot catch a method wrapped in `read` that writes: classify carefully.
- A plugin's file ends with `declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }`, so `database(env).<method>()` is typed.
- `Db` method names are global: a project plugin prefixes its methods with its name (`restoCreateBill`). The build refuses a name that is taken.
- Durable Object handlers go through plugin hooks: `init` (runs at each start, after migrations; no writes), `fetch` (answers `Db.fetch`, for WebSocket upgrades; return `null` for a request that is not the plugin's; no writes), and `webSocketMessage`/`webSocketClose`/`webSocketError` (only for sockets accepted with the plugin's name as a tag; no writes). `afterWrite` runs after every plugin write method, inside the lock (to notify open sockets). `userDeleted` runs in the Worker after an admin deleted an account, to remove what a plugin keeps outside the database. `adminAccess` (with `navVisible` in `client.ts`) narrows what each admin may do: it is asked for every `/api/admin/**` request, so a plugin's admin work outside that path checks access itself. `email` (one plugin at most) is the Worker's handler for mail from Cloudflare Email Routing; it stores through RPC methods. `alarm` (one plugin at most) and `steps(...)` methods call the network between writes and take the lock per step with `ctx.write(...)`; never call `ctx.write` inside a `write(...)` method.
- Code that finds files per plugin (`import.meta.glob('/src/features/*/...')`) must leave out disabled plugins (`PROJECT.disabled`) and be listed in `tests/disabled-plugins.test.ts` with the test that proves it.
- Methods written on the `Db` class itself (the backup's, and `fetch`) use `this.#lock.write(() => ...)` when they write and are listed by hand in `METHOD_KINDS` at the bottom of `src/server/db.ts`. Only `main` adds them.

## Migrations

- Append only. Never edit, rename, or reorder a migration a database may have applied; the Worker refuses to start on an unknown name.
- A plugin's new migrations start with its name (`notes_0001_tags`); the build refuses others. Names from before plugins (`0002_notes`) stay as they are. Migrations run plugin by plugin, ordered by `after` and then by name (`src/server/migrations.ts` only orders and applies them).
- A disabled plugin's migrations still run: databases keep their history.

## Routes, pages, and tests of a plugin

- Routes, SPA pages, and sidebar entries live in the plugin: `routes/{api,public,app,admin}/`, `client.ts`. Never under `src/routes` (it no longer exists).
- API routes need a session unless the file exports `access = 'public'` (anonymous callers, still same-Origin JSON for writes) or sits under a plugin's `serverApi` prefix (signed server-to-server calls). A file that exports `upload = { maxSize }` takes `multipart/form-data` writes instead of JSON.
- `client.ts` and pages are browser code: they never import `plugin.ts` or `server.ts`. Besides `nav`, `header`, and `links` (pages outside the SPA, under "Bantuan"), `client.ts` may hook into the SPA: `start`, `session`, `offlineUser`, and `logout`, and replace an area's whole layout with `layout` (docs/plugins/SPEC.md).
- A plugin's `routes/public/[...path].tsx` is a fallback: asked (in plugin order) for a GET page no route answers, before the 404 page; it returns `null` for a path that is not its own.
- Two plugins cannot serve the same path. To replace a starter page (`/`, `/app`, `/admin`), disable `home` in `src/project/config.ts` and serve it from the project's plugin. To replace or turn off one page or route of another starter plugin (the users page), name it in `replace` there.
- Public pages and other `routes/public/` files end in `.tsx`, even `robots.txt.tsx`: a `.ts` file there is never served. A public route that renders its own response without reading `c.get('publicSettings')` (a standalone landing page, app shell, feed, redirect, or file) may export `publicSettings = false` to skip the per-request `publicSettings()` Durable Object RPC.
- A plugin's tests sit next to it (`src/features/<name>/*.test.ts`) and test only that plugin; a disabled plugin's tests are skipped.

## Project names

- The class is `Db` in all source code, on every branch. A project exports it under its own name in `src/durable-objects.ts` only (`export { Db as AbsensiDb } from '@/server/db'`), matching `class_name` and the v1 migration in `wrangler.jsonc`. Do not rename `Db` anywhere else: merges from the starter would conflict.
- `bun run init-project <worker-name>` sets those names in a new project (`new-project` runs it; it refuses to run on the starter's own `main`). `bun run init-project --check` verifies they agree and, in a project, that no file from the starter is edited.
- After the first deploy, never change the class name or the Durable Object name `main` without a `renamed_classes` migration in `wrangler.jsonc`; otherwise the Worker opens an empty database.
- Another Durable Object class (a per-user chat, say) is exported from `src/durable-objects.ts` too. It cannot read `Db`'s tables: give `Db` an RPC method instead.

## Changing the starter from a project

- In a project, never edit, delete, or add to a file or plugin folder that comes from the starter, except `wrangler.jsonc`, `package.json`, `bun.lock`, `README.md`, `src/durable-objects.ts`, `.dev.vars.example`, `public/favicon.ico`, and `.gitignore`. Use `src/project/` (config, settings overrides, filters, client, head, public, testing, env.d.ts), the project's own plugins, and plugin `filters` (README, "Change the starter from a project"). `init-project --check` and `sync-main` fail otherwise (the list is `SHARED_FILES` in `scripts/lib/core-edits.ts`).
- When none of those fits, the change is a new filter or slot made on the starter's `main` first (in the starter's repository), with the old behaviour as its default; then `bun run sync-upstream` in the project. Add one only for a real need, never speculatively.

## Settings and secrets

- Options an admin may change go in `src/features/<name>/settings.ts` (found automatically). The file stays pure (no React, Hono, database, or `cloudflare:*` imports) and ends with the `declare module` block.
- Change a starter default in `src/project/settings.overrides.ts`, not in the starter's declaration.
- A project's own choices (app name, disabled plugins, `areas: 'combined'` to show `/app` and `/admin` as one app) go in `src/project/config.ts`. `main` has no `src/project/`, so merges never conflict there.
- A new Worker secret goes in `.dev.vars.example` (with a comment block and directives), `secrets.required` in `wrangler.jsonc`, and the `Cloudflare.Env` type: `src/cloudflare-env.d.ts` on `main`, `src/project/env.d.ts` in a project. Tests get a fixed value for every key in `.dev.vars.example`; do not add one to `vitest.config.ts`.
- Never print, log, or commit a secret value. `.dev.vars` is not committed.

## Free-Plan and quota discipline

The starter and every project built on it aim for **low cost, high impact** on Cloudflare's Free Plan (Durable Objects SQLite: 5M rows read/day, 100k rows written/day; Workers: 100k requests/day).

- Never let high-traffic public pages or public `GET` APIs run uncached multi-row SQLite scans on every visit.
- For read-mostly data inside the singleton `Db` Durable Object (settings, catalogs, curated lists), cache in DO memory keyed by `WeakMap<SqlStorage, ...>` (so fresh test databases never leak) and invalidate synchronously on every write.
- For public `GET` APIs that serve read-mostly data, also override the `/api/*` default `Cache-Control: no-store` with `public, max-age=..., stale-while-revalidate=...` and pair with a short Worker in-isolate TTL cache (invalidated on same-isolate admin writes) so repeated visits avoid both DO SQLite reads and DO RPC requests.
- Keep static datasets, fonts, and media outside DO SQLite (use `public/` static assets, R2, or a CDN). Before adding a new public endpoint, SSR query, or polling loop, estimate its daily rows-read and request volume under 10k–100k visits/day.

## Tests

- Tests call the real Worker (`call()` in `tests/helpers.ts`) and Durable Object RPC. Each test starts with an empty database.
- Tests in `tests/` run on every project: check only the starter's plugins, migrations, and routes, never an exact list (`STARTER_PLUGINS` in `tests/plugins.test.ts`).
- Tests shared with the starter (the backup tests) create accounts through `addAccount` and `accountSession` in `tests/helpers.ts`. A project whose accounts work differently changes those helpers (and `MULTIPLE_ADMINS`), not the shared tests.
- The test runtime is local workerd: it does not enforce production limits such as the PBKDF2 cap of 100,000 iterations.

## Merging the starter (projects)

Skill: `websiap-sync-upstream`.

- A project in its own repository merges `upstream/main`: `bun run sync-upstream` on its `main` with a clean tree, or review the pull request (or issue) that `.github/workflows/sync-upstream.yml` opens every week. A pull request opened by that workflow starts no CI until it is closed and reopened.
- A `usecase/*` branch is worked on in its own worktree next to the main checkout: `git worktree add ../websiap-starterkit-<project> usecase/<project>` (`new-project --branch` makes it for a new one). Not under `.claude/worktrees/` (the default of Claude Code's worktree tool). The main checkout stays on `main`.
- After a push to `main`, GitHub Actions merges it into each `usecase/*` branch that merges cleanly and passes; pull the branch before working on it. For a branch it left alone (a conflict or a failure), run `bun run sync-main` on the project branch with a clean tree. Either name merges the starter (`upstream/main` when an `upstream` remote exists, else `origin/main`; `scripts/lib/upstream.ts`), installs dependencies, checks names and core edits, typechecks, and runs the tests.
- A conflict in `bun.lock` alone is solved by the scripts (`scripts/lib/merge-lockfile.sh`), which remake it from the project's own. On any other conflict, keep the project's names (the alias in `src/durable-objects.ts`; `name`, `class_name`, and the v1 migration in `wrangler.jsonc`) and the project's features; take the starter's changes everywhere else. Then commit and run `bun run sync-upstream --verify`.
- A fix that belongs to every project is made on the starter's `main` first, then synced, not made in a project.
- A branch made before plugins (it edits `src/server/db.ts`, `src/app.tsx`, ...) is migrated once, on a new branch, following "Migrating an existing project branch" in `docs/plugins/SPEC.md`: merge with `-Xno-renames`, never let git move project files into starter plugins, and test the upgrade of old data before replacing the branch.

## Releasing a project

Skill: `websiap-release`. A project in its own repository tags `v<version>` (no installer package) and follows only the rules that are not about the installer; the rules below are written for a `usecase/*` branch.

- `bun run release` (interactive, any branch; `--dry-run` stops before tagging) follows the rules below: it lists the `usecase/*` branches with commits on origin after their latest tag, asks patch/minor/major, and pushes each tag alone (GitHub starts no workflow for a push of more than three tags). It needs a terminal; an agent tags by hand.
- Before releasing, inspect remote tags and GitHub Releases, confirm the current `usecase/<project>` branch, and resolve the exact commit to release. Check that the commit is pushed before tagging it.
- For releases intended for the installer catalog, require a non-empty `title` and Indonesian `description` in `src/project/installer.json` at the exact commit being released. Before tagging, build the installer package from that commit with `RELEASE_USECASE=<project> RELEASE_VERSION=<version> bun scripts/release.ts` and verify both fields and `notes` in the ZIP's `release.json`. A successful build alone does not prove the catalog metadata is present.
- Such a release also carries its notes: a section `## <version>`, newest first, in `src/project/release-notes.md` at that commit, in plain Indonesian text (at most 2000 characters) that a user of the app understands. Without it `scripts/release.ts` and `bun run release` stop: no package, no tag. An app without `installer.json` needs no notes.
- A project release is a lightweight tag named `<project>/v<version>`: `usecase/event` version `0.1.0` becomes `event/v0.1.0`. Follow this namespace even for a project's first release; a bare `v0.1.0` is not a project tag.
- Create and push only that tag. Publishing a GitHub Release or deploying the Worker requires an explicit request; neither is implied by “release” or “rilis”.
- Verify the remote tag points to the intended commit before reporting success. After an interrupted or aborted remote operation, inspect remote state before retrying: cancellation does not prove the operation had no effect. Ask before deleting or moving an existing remote tag or release.
- Maintain these shared rules on the starter's `main`; projects receive them through `bun run sync-upstream`.

## Project notes

A project keeps its own rules (domain terms, features, decisions) in `AGENTS.project.md`, a file the starter does not have, so syncing never conflicts (`new-project` makes it from `templates/project/`). Read it when it exists.

## Handoff between sessions

Work moves between sessions and computers, so where it stands lives in the repository, not in an agent's local memory.

- A project keeps `docs/<project>/HANDOFF.md` (skill `websiap-handoff`): where the work stands (done, not pushed, uncommitted or half-done), what is next (phase and step), what exists, and what is good to know (dev ports, tool quirks, known failures). It points to the plan for step status instead of repeating it. `AGENTS.project.md` lists it first in its reading order.
- Read it first when picking up a project. Rewrite it (replace, do not append) at the end of every session, and whenever work stops mid-step, in the same commit as the work. History belongs in the plan's log and in git.
- Work on `main` itself that spans sessions keeps the same file under `docs/<topic>/`.
