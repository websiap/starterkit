---
name: websiap-add-plugin
description: Build a feature of a websiap app as a plugin in src/features/<name>/ (migrations, Durable Object RPC methods, API routes, pages, sidebar entries, settings, tests), following the starter's layering and write-lock rules. Use when implementing or changing any feature, table, route, page, or setting in a websiap project.
---

# Build a feature as a plugin

Every feature lives in `src/features/<plugin>/` and declares itself in `plugin.ts`; the build finds it. A project never edits the starter's files to add one. The contract in full: `docs/plugins/SPEC.md`. The reference to copy: `src/features/notes/`.

## When to use

- A PLAN step adds or changes a table, rule, route, page, sidebar entry, setting, or MCP tool.

## Layout

| File | Holds |
|---|---|
| `plugin.ts` | `definePlugin({ name, after, migrations, rpc, ... })`; one RPC entry per operation, delegating to `server.ts`; ends with the `declare module '@/server/db'` block |
| `server.ts` | SQL and rules; runs only in the Durable Object; no Hono, no `Response` |
| `contract.ts` | types, limits, and `parse...` functions shared by routes, pages, and tools |
| `routes/{api,public,app,admin}/` | file routes: API (JSON) and pages; thin |
| `client.ts`, `app/` | SPA pages and sidebar entries (browser code) |
| `settings.ts` | options an admin may change (pure: no React, Hono, database, or `cloudflare:*` imports) |
| `tools.ts` | optional MCP tools (`docs/mcp/SPEC.md`) |
| `*.test.ts` | the plugin's tests, next to it |

## How

1. Read the phase in PLAN and the rules in SPEC. Look for the piece in the starter and earlier projects first (uploads, lists and search, slugs, Markdown, sockets, jobs); import what the starter has.
2. **Migrations**: named `<plugin>_0001_<what>`, appended only; never edit, rename, or reorder one a database may have applied. Money as integer rupiah, dates as ISO text, `CHECK` constraints for limits.
3. **RPC**: every method that writes is wrapped in `write(...)`, including short-lived tables (sessions, attempts); one that only reads in `read(...)`. A project's method names start with the plugin name (`restoCreateBill`): names are global.
4. **server.ts**: check ownership here; a record the user may not see answers like a missing one (`null` → 404). Never `await` between a check and the write that depends on it.
5. **Routes**: read the request, validate with `contract.ts`, call `database(c.env).<method>()`, return JSON or a view. No SQL. Error messages in the app's language: Indonesian, or that of `locale` in `src/project/config.ts`. In a starter plugin, through `t` (`AGENTS.md`, "Language"). Routes need a session unless the file exports `access = 'public'`.
6. **Pages**: React files start with `/** @jsxImportSource react */`; browser code never imports `plugin.ts` or `server.ts`. Public pages end in `.tsx`.
7. **Tests**: through the real Worker (`call()` in `tests/helpers.ts`) and `Db` RPC; each test starts with an empty database. Cover each `TC-xx` of the phase, including the 404 for someone else's record and each rule's message.
8. Run `bun run check` and `bun run test` (never `bun test`). For a screen, check it in the browser with `bun run dev` (local account `admin` / `Password123!@#`, created on `/setup` when local data is new).

## Rules

- No controller, service, or repository layers, single-implementation interfaces, or barrel files.
- To replace a starter page, disable `home` (or name the route in `replace`) in `src/project/config.ts`; two plugins cannot serve one path.
- A starter default changes in `src/project/settings.overrides.ts`; a new secret goes in `.dev.vars.example`, `secrets.required` in `wrangler.jsonc`, and `src/project/env.d.ts`. Never print or commit a secret value.
- Other `Db` hooks (`init`, `fetch`, sockets, `afterWrite`, `alarm`, `steps`, `email`, `userDeleted`) have rules of their own: read `docs/plugins/SPEC.md` before using one.

## Done when

- `bun run check` and `bun run test` pass; `bun run init-project --check` passes.
- The phase's `TC-xx` are covered; the screens work at desktop width and 360 px.
- PLAN is ticked and the handoff rewritten (`websiap-handoff`), in the same commit.
