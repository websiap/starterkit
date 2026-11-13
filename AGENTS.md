# Agent guide

Rules for coding agents working in this repository. `README.md` is the full reference; this file lists what is easy to get wrong. `main` is the starter; each `usecase/*` branch is a project built on it and merges `main` regularly. This file comes from `main`: keep project-specific notes out of it (see the end).

## Commands

- `bun run check`: typecheck. `bun run test`: Vitest inside workerd. Run both before you say a change is done. Never `bun test` (Bun's own runner cannot load the Worker).
- `bun run dev` for the app. Do not run `dev` and `preview` at the same time (shared local data).
- `bun run init-project` and `bun run sync-main`: see "Project names" and "Merging the starter".

## Language

UI text and API error messages are in Indonesian. Code, comments, commit messages, and docs are in English.

## Layering

- `src/routes/*`: thin. Read the request, validate with the feature's `contract.ts`, call `database(c.env).<method>()`, return JSON or a view. No SQL.
- `src/features/<name>/server.ts`: SQL and rules. Runs only inside the Durable Object. No Hono, no `Response`. Do not `await` between a check and the write that depends on it.
- `src/server/db.ts`: one RPC method per operation, delegating to a feature. No logic there.
- Ownership ("this record is mine") is checked in `server.ts`. A record the user does not own answers like a missing one (404).
- Client code never imports `features/*/server.ts` or public views.
- No controller, service, or repository layers, single-implementation interfaces, or barrel files.
- React files start with `/** @jsxImportSource react */` (the default JSX runtime is Hono's).

## The Durable Object `Db`

- **Every method that writes** wraps its work in `this.#lock.write(() => ...)`, including writes to short-lived tables (sessions, attempts). Without it a backup can capture half a change.
- **Every method** (and handler such as `alarm` or `fetch`) is listed in `METHOD_KINDS` at the bottom of `src/server/db.ts`, as `read` or `write`. `tests/backup-lock.test.ts` fails for a missing one, but it cannot catch a method listed as `read` that writes: classify carefully.
- A short-lived table a project adds goes in `ROWLESS_TABLES` in `src/features/backup/dump.ts`.

## Migrations

- Append only. Never edit, rename, or reorder a migration a database may have applied; the Worker refuses to start on an unknown name.
- On a project branch, prefix the names with the project (`cms_0001_posts`) so starter migrations never collide.

## Project names

- The class is `Db` in all source code, on every branch. A project exports it under its own name in `src/durable-objects.ts` only (`export { Db as AbsensiDb } from '@/server/db'`), matching `class_name` and the v1 migration in `wrangler.jsonc`. Do not rename `Db` anywhere else: merges from the starter would conflict.
- `bun run init-project <worker-name>` sets those names on a new project branch (it refuses to run on `main`). `bun run init-project --check` verifies they agree.
- After the first deploy, never change the class name or the Durable Object name `main` without a `renamed_classes` migration in `wrangler.jsonc`; otherwise the Worker opens an empty database.
- Another Durable Object class (a per-user chat, say) is exported from `src/durable-objects.ts` too. It cannot read `Db`'s tables: give `Db` an RPC method instead.

## Settings and secrets

- Options an admin may change go in `src/features/<name>/settings.ts` (found automatically). The file stays pure (no React, Hono, database, or `cloudflare:*` imports) and ends with the `declare module` block.
- Change a starter default in `src/settings.overrides.ts`, not in the starter's declaration.
- A new Worker secret goes in `.dev.vars.example` (with a comment block and directives), `secrets.required` in `wrangler.jsonc`, and `src/cloudflare-env.d.ts`.
- Never print, log, or commit a secret value. `.dev.vars` is not committed.

## Tests

- Tests call the real Worker (`call()` in `tests/helpers.ts`) and Durable Object RPC. Each test starts with an empty database.
- Tests shared with the starter (the backup tests) create accounts through `addAccount` and `accountSession` in `tests/helpers.ts`. A project whose accounts work differently changes those helpers (and `MULTIPLE_ADMINS`), not the shared tests.
- The test runtime is local workerd: it does not enforce production limits such as the PBKDF2 cap of 100,000 iterations.

## Merging the starter (project branches)

- Run `bun run sync-main` on the project branch with a clean tree. It merges `origin/main`, checks names, typechecks, and runs the tests.
- On a conflict, keep the project's names (the alias in `src/durable-objects.ts`; `name`, `class_name`, and the v1 migration in `wrangler.jsonc`) and the project's features; take the starter's changes everywhere else. Then commit and run `bun run sync-main --verify`.
- A fix that belongs to every project is made on `main` first, then synced, not made on a branch.

## Project notes

A project branch keeps its own rules (domain terms, features, decisions) in `AGENTS.project.md`, a file `main` does not have, so syncing never conflicts. Read it when it exists.
