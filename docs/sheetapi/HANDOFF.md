# SheetAPI Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/sheetapi` (worktree `/home/fadlee/Projects/websiap-starterkit-sheetapi`), created from `main` at `80f0d703`.
- Bootstrap and planning docs are committed on `usecase/sheetapi`; the branch is not pushed yet.
- Phase 0 partially done ([PLAN.md](PLAN.md)):
  - Done: worktree created, `bun run init-project sheetapi --app-name SheetAPI` executed (`wrangler.jsonc`, `package.json`, `src/durable-objects.ts`, `src/project/config.ts`), `SPEC.md`, `PLAN.md`, `HANDOFF.md`, and `AGENTS.project.md` written.
  - Docs reviewed against `main` and legacy `sheetapi` (2026-12-08): management APIs moved to `/api/admin/sheetapi/*`, AAD uses `key_id`, `/api/v1` errors stay English with legacy error passthrough, deliberate legacy deviations listed in SPEC §5, `/admin` page added to the layout.
  - Remaining in Phase 0: add opt-in `cors?: boolean` to `serverApi` on `main`, sync into `usecase/sheetapi`, and finalize `src/project/config.ts` + `src/project/settings.overrides.ts`.

## Next

1. On `main` (`/home/fadlee/Projects/websiap-starterkit`): implement `serverApi.cors?: boolean` (Hono `cors()` + `OPTIONS` preflight handling in `src/index.tsx` and type in `src/server/plugin.ts`) with tests, keeping default `false` so existing projects are unaffected.
2. Sync `main` into `usecase/sheetapi` (`bun run sync-main`).
3. Execute Phase 1 (Service Accounts + API Tokens data layer, encryption, plugin manifest, and tests) in [PLAN.md](PLAN.md).

## What exists

- Reference legacy codebase: `/home/fadlee/Projects/sheetapi` (read-only reference for 1:1 `/api/v1/*` parity).
- Project identity initialized: Worker `sheetapi`, Durable Object class `SheetapiDb`.
- Docs: `AGENTS.project.md`, `docs/sheetapi/SPEC.md`, `docs/sheetapi/PLAN.md`, `docs/sheetapi/HANDOFF.md`.

## Good to know

- Read `AGENTS.project.md` first for project-specific rules.
- Scope for v1 is strictly cloning legacy `sheetapi` features for a single user with multi Service Account and multi API Token management (plus browser CORS support). Do not build post-v1 improvements (token scoping, playground, MCP tools, etc.) unless asked.
- Service Account private keys reuse starterkit's `encryptSecret`/`decryptSecret` (`src/features/settings/crypto.ts`) with `SETTINGS_KEY` — no extra Worker secret is needed.
- `bun install` has not been run in this worktree yet; run it before `bun run check` / `bun run test`.
