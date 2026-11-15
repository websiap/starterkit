# Agent guide

Rules for coding agents working in this repository. `README.md` is the full reference; this file lists what is easy to get wrong. `main` is the starter; each `usecase/*` branch is a project built on it and merges `main` regularly. This file comes from `main`: keep project-specific notes out of it (see the end).

## Commands

- `bun run check`: typecheck. `bun run test`: Vitest inside workerd. Run both before you say a change is done. Never `bun test` (Bun's own runner cannot load the Worker).
- `bun run dev` for the app. Do not run `dev` and `preview` at the same time (shared local data).
- `bun run init-project` and `bun run sync-main`: see "Project names" and "Merging the starter".
- `bun run check-branches` (on `main`, before pushing): merges the current commit into a copy of every `usecase/*` branch and runs what `sync-main` would. Run it when you change a plugin contract, a filter, or a slot.

## Language

UI text and API error messages are in Indonesian. Code, comments, commit messages, and docs are in English.

## Layering

- `src/features/<name>/routes/*`: thin. Read the request, validate with the feature's `contract.ts`, call `database(c.env).<method>()`, return JSON or a view. No SQL.
- `src/features/<name>/server.ts`: SQL and rules. Runs only inside the Durable Object. No Hono, no `Response`. Do not `await` between a check and the write that depends on it.
- `src/features/<name>/plugin.ts`: one RPC entry per operation, delegating to the feature's `server.ts`. No logic there.
- Ownership ("this record is mine") is checked in `server.ts`. A record the user does not own answers like a missing one (404).
- Client code never imports `features/*/server.ts` or public views.
- No controller, service, or repository layers, single-implementation interfaces, or barrel files.
- React files start with `/** @jsxImportSource react */` (the default JSX runtime is Hono's).

## Plugins and the Durable Object `Db`

- A feature declares itself in `src/features/<name>/plugin.ts` (`definePlugin`, found automatically): its migrations, its `Db` RPC methods, and its short-lived tables (`rowlessTables`, left out of backups). A project adds features this way; it does not edit `src/server/db.ts`, `src/server/migrations.ts`, or `src/features/backup/dump.ts`.
- **Every RPC method that writes** is wrapped in `write(...)` (it runs inside the backup write lock), including writes to short-lived tables (sessions, attempts); one that only reads in `read(...)`. Without the lock a backup can capture half a change. `tests/backup-lock.test.ts` cannot catch a method wrapped in `read` that writes: classify carefully.
- A plugin's file ends with `declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }`, so `database(env).<method>()` is typed.
- Methods written on the `Db` class itself (the starter's, and handlers such as `alarm` or `fetch`) use `this.#lock.write(() => ...)` and are listed by hand in `METHOD_KINDS` at the bottom of `src/server/db.ts`.

## Migrations

- Append only. Never edit, rename, or reorder a migration a database may have applied; the Worker refuses to start on an unknown name.
- A plugin's new migrations start with its name (`notes_0001_tags`); the build refuses others. Names from before plugins (`0002_notes`, `cms_0001_posts`) stay as they are. Core migrations run first, then each plugin's, ordered by `after` and then by name.
- A disabled plugin's migrations still run: databases keep their history.

## Routes, pages, and tests of a plugin

- Routes, SPA pages, and sidebar entries live in the plugin: `routes/{api,public,app,admin}/`, `client.ts`. Never under `src/routes` (it no longer exists).
- `client.ts` and pages are browser code: they never import `plugin.ts` or `server.ts`.
- Two plugins cannot serve the same path. To replace a starter page (`/`, `/app`, `/admin`), disable `home` in `src/project/config.ts` and serve it from the project's plugin.
- A plugin's tests sit next to it (`src/features/<name>/*.test.ts`) and test only that plugin; a disabled plugin's tests are skipped.

## Project names

- The class is `Db` in all source code, on every branch. A project exports it under its own name in `src/durable-objects.ts` only (`export { Db as AbsensiDb } from '@/server/db'`), matching `class_name` and the v1 migration in `wrangler.jsonc`. Do not rename `Db` anywhere else: merges from the starter would conflict.
- `bun run init-project <worker-name>` sets those names on a new project branch (it refuses to run on `main`). `bun run init-project --check` verifies they agree and, on a project branch, that no file from `main` is edited.
- After the first deploy, never change the class name or the Durable Object name `main` without a `renamed_classes` migration in `wrangler.jsonc`; otherwise the Worker opens an empty database.
- Another Durable Object class (a per-user chat, say) is exported from `src/durable-objects.ts` too. It cannot read `Db`'s tables: give `Db` an RPC method instead.

## Changing the starter from a project

- On a project branch, never edit, delete, or add to a file or plugin folder that comes from `main`, except `wrangler.jsonc`, `package.json`, `bun.lock`, `README.md`, `src/durable-objects.ts`, `.dev.vars.example`, and `public/favicon.ico`. Use `src/project/` (config, settings overrides, filters, client, head, testing, env.d.ts), the project's own plugins, and plugin `filters` (README, "Change the starter from a project"). `init-project --check` and `sync-main` fail otherwise (the list is `SHARED_FILES` in `scripts/lib/core-edits.ts`).
- When none of those fits, the change is a new filter or slot made on `main` first, with the old behaviour as its default; then `bun run sync-main`. Add one only for a real need, never speculatively.

## Settings and secrets

- Options an admin may change go in `src/features/<name>/settings.ts` (found automatically). The file stays pure (no React, Hono, database, or `cloudflare:*` imports) and ends with the `declare module` block.
- Change a starter default in `src/project/settings.overrides.ts`, not in the starter's declaration.
- A project's own choices (app name, disabled plugins) go in `src/project/config.ts`. `main` has no `src/project/`, so merges never conflict there.
- A new Worker secret goes in `.dev.vars.example` (with a comment block and directives), `secrets.required` in `wrangler.jsonc`, and the `Cloudflare.Env` type: `src/cloudflare-env.d.ts` on `main`, `src/project/env.d.ts` in a project. Tests get a fixed value for every key in `.dev.vars.example`; do not add one to `vitest.config.ts`.
- Never print, log, or commit a secret value. `.dev.vars` is not committed.

## Tests

- Tests call the real Worker (`call()` in `tests/helpers.ts`) and Durable Object RPC. Each test starts with an empty database.
- Tests shared with the starter (the backup tests) create accounts through `addAccount` and `accountSession` in `tests/helpers.ts`. A project whose accounts work differently changes those helpers (and `MULTIPLE_ADMINS`), not the shared tests.
- The test runtime is local workerd: it does not enforce production limits such as the PBKDF2 cap of 100,000 iterations.

## Merging the starter (project branches)

- Run `bun run sync-main` on the project branch with a clean tree. It merges `origin/main`, installs dependencies, checks names and core edits, typechecks, and runs the tests.
- On a conflict, keep the project's names (the alias in `src/durable-objects.ts`; `name`, `class_name`, and the v1 migration in `wrangler.jsonc`) and the project's features; take the starter's changes everywhere else. Then commit and run `bun run sync-main --verify`.
- A fix that belongs to every project is made on `main` first, then synced, not made on a branch.

## Project notes

A project branch keeps its own rules (domain terms, features, decisions) in `AGENTS.project.md`, a file `main` does not have, so syncing never conflicts. Read it when it exists.
