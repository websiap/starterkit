# Flowkit Handoff

## Where the work stands

- **Phase 0 and Phase 1 complete and committed locally (not pushed)** in worktree `../websiap-starterkit-flowkit` on branch `usecase/flowkit`.
- Verified with `bun run init-project --check`, `bun run check`, `bun run build`, and `bun run test` (64 files, 618 passed, 1 skipped — including `src/features/flowkit/flowkit.test.ts` and `tests/backup-lock.test.ts`).
- `src/project/config.ts` and dashboard routes/UI (`/api/flowkit/*`, `/app/flows/*`) are not added yet; starter UI remains active until Phase 2.

## Next

- Start **Phase 2** in [PLAN.md](PLAN.md):
  - **2.1**: Thin management API routes under `src/features/flowkit/routes/api/flowkit/` (catalog, folders, flows, steps, test-step, executions, connections, datastore).
  - **2.2**: Add `src/project/config.ts` (`appName: 'Flowkit'`, `areas: 'combined'`, disable `home` and `notes`), `src/project/installer.json`, and public `/` view.
  - **2.3–2.4**: Build React SPA pages in `src/features/flowkit/app/` and `client.ts` (Alur, Editor Alur with variable picker & Uji langkah, Riwayat Eksekusi, Koneksi, Datastore).
  - **2.5**: Run full verification + browser smoke test (desktop and 390 px mobile).

## What exists

- Project identity: Worker `flowkit`, Durable Object `FlowkitDb` (`wrangler.jsonc`, `src/durable-objects.ts`, `package.json`).
- Docs: `AGENTS.project.md`, `docs/flowkit/SPEC.md`, `docs/flowkit/PLAN.md`, `docs/flowkit/HANDOFF.md`, `docs/flowkit/spec-interactive.html` (published at `https://8ed799d2.ht-ml.app/`).
- Core plugin (`src/features/flowkit/`):
  - `schema.ts` (`flowkit_0001_init`), `contract.ts`, `settings.ts`, `crypto.ts` (AES-GCM via `SETTINGS_KEY` + HMAC/WebCrypto), `template.ts` (eval-free `{{step.path}}` resolver).
  - `apps/` (`types.ts`, `ssrf.ts`, `core.ts`, `registry.ts`): 7 core built-in apps (`webhook`, `scheduler`, `http`, `filter`, `formatter`, `delay`, `datastore`).
  - `server.ts` (atomic SQLite CRUD & job queue), `engine.ts` (linear `steps(...)` runner & chunked `Db.alarm()` dispatcher), `plugin.ts`, `routes/api/hooks/[token].ts` (`serverApi`).
  - `flowkit.test.ts` (Workerd end-to-end tests).

## Good to know

- Cloudflare Workers `DurableObjectStub<Db>` RPC types reject recursive `JsonValue` (`TS2589`) and `unknown` (`never`). Keep RPC payload/return JSON types bounded (`Json0`..`Json2` → `JsonValue` in `contract.ts`).
- Every `steps(...)` RPC method and `alarm` must execute `ctx.write(...)` as its first operation so `tests/backup-lock.test.ts` observes it waiting while a backup holds the lock.
- Automatisch reference source is cached locally at `~/.opensrc/repos/github.com/automatisch/automatisch/main`.
- Sibling `usecase/*` branches (`sapabot`, `qris-bridge`, `sheetapi`, `mailbox`, `server-manager`) hold reusable patterns for Phase 3 integrations (listed in `AGENTS.project.md`).
