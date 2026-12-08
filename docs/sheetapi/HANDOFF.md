# SheetAPI Handoff

Rewrite this file at the end of every session.

## Where the work stands

- All v1 phases are complete on `usecase/sheetapi` ([PLAN.md](PLAN.md)). Phase 0 is in `7c04946a48`; the v1 implementation commit includes Phases 1–5.
- Starter [PR #7](https://github.com/websiap/starterkit/pull/7) added opt-in CORS and was synced from `main` at `7ab8756c`.
- The account form includes a Google Cloud setup guide, and the accounts page explains how to share spreadsheets. No API or storage change.

## Next

Before deploying, smoke-test with a real Service Account and a shared test spreadsheet. Local checks and Worker integration tests use synthetic credentials and Google responses.

## What exists

- Reference legacy codebase: `/home/fadlee/Projects/sheetapi` (read-only reference for 1:1 `/api/v1/*` parity).
- Project identity initialized: Worker `sheetapi`, Durable Object class `SheetapiDb`.
- Encrypted Service Accounts, hashed API tokens, the legacy-compatible `/api/v1` API, and an admin dashboard for accounts, tokens, and spreadsheet documentation.
- Verification: project identity, typecheck, full workerd suite (431 passed, 17 skipped), production build, and desktop/mobile browser checks. After the last fixes, all 16 SheetAPI tests, typecheck, and build passed.

## Good to know

- Read `AGENTS.project.md` first for project-specific rules.
- Scope for v1 is strictly cloning legacy `sheetapi` features for a single user with multi Service Account and multi API Token management (plus browser CORS support). Do not build post-v1 improvements (token scoping, playground, MCP tools, etc.) unless asked.
- Service Account private keys reuse starterkit's `encryptSecret`/`decryptSecret` (`src/features/settings/crypto.ts`) with `SETTINGS_KEY` — no extra Worker secret is needed.
