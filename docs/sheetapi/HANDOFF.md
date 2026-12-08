# SheetAPI Handoff

Rewrite this file at the end of every session.

## Where the work stands

- Branch `usecase/sheetapi`; the bootstrap, starter sync, and Phase 0 project changes are committed locally. The branch has not been pushed.
- Phase 0 is complete ([PLAN.md](PLAN.md)). [Starter PR #7](https://github.com/websiap/starterkit/pull/7) added opt-in `serverApi.cors` and was synced from `main` at `7ab8756c`.

## Next

Execute Phase 1 (Service Accounts and API Tokens storage, encryption, plugin RPCs, and tests) in [PLAN.md](PLAN.md).

## What exists

- Reference legacy codebase: `/home/fadlee/Projects/sheetapi` (read-only reference for 1:1 `/api/v1/*` parity).
- Project identity initialized: Worker `sheetapi`, Durable Object class `SheetapiDb`.
- Combined app/admin navigation, public signup hidden and off, and the SheetAPI entry routes (`/`, `/app`, `/admin`).
- Docs: `AGENTS.project.md`, `docs/sheetapi/SPEC.md`, `docs/sheetapi/PLAN.md`, `docs/sheetapi/HANDOFF.md`.

## Good to know

- Read `AGENTS.project.md` first for project-specific rules.
- Scope for v1 is strictly cloning legacy `sheetapi` features for a single user with multi Service Account and multi API Token management (plus browser CORS support). Do not build post-v1 improvements (token scoping, playground, MCP tools, etc.) unless asked.
- Service Account private keys reuse starterkit's `encryptSecret`/`decryptSecret` (`src/features/settings/crypto.ts`) with `SETTINGS_KEY` — no extra Worker secret is needed.
