# SheetAPI Implementation Plan

Source of truth for design: [SPEC.md](SPEC.md).

## Phase 0: Starter Prerequisite (`main`) & Project Bootstrap

- [x] Create worktree `../websiap-starterkit-sheetapi` on branch `usecase/sheetapi` from `main`.
- [x] Run `bun run init-project sheetapi --app-name SheetAPI`.
- [x] Write `docs/sheetapi/SPEC.md`, `docs/sheetapi/PLAN.md`, `docs/sheetapi/HANDOFF.md`, and `AGENTS.project.md`.
- [x] Add opt-in `serverApi.cors` on `main`, including tests for preflight, error responses, default-off behavior, and overlapping prefixes. Document the contract in `docs/plugins/SPEC.md`. [Starter PR #7](https://github.com/websiap/starterkit/pull/7).
- [x] Sync `main` into `usecase/sheetapi` (`bun run sync-main`).
- [x] Set `areas: 'combined'`, disable `notes`, `home`, and `mcp`, set the site title to `SheetAPI`, and hide public signup. The SheetAPI plugin owns `/`, `/app`, and `/admin` before the starter's `home` is disabled.

## Phase 1: Core Data Layer — Multi Service Accounts & Multi API Tokens

- [x] Create `src/features/sheetapi/contract.ts` (types and validators for Service Accounts, Tokens, credentials JSON/base64 parsing).
- [x] Create `src/features/sheetapi/settings.ts` (`sheetapi.tzOffset`, `sheetapi.publicDocs`).
- [x] Create `src/features/sheetapi/server.ts` with SQLite operations:
  - Service Accounts: list, get, create (encrypt `private_key` via `encryptSecret` + `SETTINGS_KEY`, AAD `sheetapi.account.<key_id>`, encrypt before the transaction), update (name/credentials with new `key_id`/default), delete (reject if referenced by tokens; pass default to the oldest remaining account).
  - API Tokens: list, create (generate `shapi_*`, store SHA-256 hash + prefix, return plaintext once), update (name/account/active), delete, resolve token (`read`, returns `lastUsedAt`), touch `last_used_at` (`write`).
- [x] Extend `src/features/sheetapi/plugin.ts` with migration `sheetapi_0001_init`, `read`/`write` RPC wrappers, `serverApi: { prefix: '/api/v1', cors: true, error }`, and `declare module '@/server/db'`.
- [x] Test `src/features/sheetapi/storage.test.ts`: validators, encryption and credential replacement, metadata redaction, token hashing and lifecycle, account delete guard, default handover, and usage throttling.

## Phase 2: Google Client & Sheet Helpers (Legacy Parity)

- [x] Port and clean up `src/features/sheetapi/google-auth.ts`:
  - RS256 JWT signing via Web Crypto (`crypto.subtle`).
  - Isolate-level in-memory OAuth2 access token cache keyed by account (`firstSheetName` per request only).
  - `GoogleApiError` (status + message) and the shared handler wrapper that answers it as legacy did (SPEC §5 "Errors").
  - Drive API (`listSpreadsheets`) and Sheets API (`getSpreadsheet`, `batchGetValues`, `batchUpdateValues`, `appendValues`, `batchUpdate`, `getFirstSheetName`).
- [x] Port `src/features/sheetapi/helpers.ts` and `src/features/sheetapi/sheets.ts`:
  - `numberToLetter`, `detectValues`, `castNumber`, `parseSearchValue`, `matchCondition` (with regex escaping fix), `shuffleArray`, `rowsToObjects`, `getCurrentDateTime`, `processSpecialValues` (with batch `INCREMENT` fix).
- [x] Port `src/features/sheetapi/docs-markdown.ts` (Markdown docs generator shared by `/api/v1/:id/docs` and dashboard).
- [x] Write pure unit tests (`src/features/sheetapi/helpers.test.ts`).

## Phase 3: `/api/v1/*` Endpoints (`serverApi`)

- [x] Implement `src/features/sheetapi/auth.ts` (extract token from `X-Private-Api-Key`, `Authorization: Bearer`, or `?key=`; resolve via RPC; throttled `sheetapiTouchToken` in `waitUntil`, errors swallowed; handle `publicDocs` fallback for `/docs`; build `GoogleClient`).
- [x] Implement all `/api/v1/*` routes under `src/features/sheetapi/routes/api/v1/`:
  - `spreadsheets.ts` (`GET /api/v1/spreadsheets`)
  - `[id]/index.ts` (`GET`, `POST`)
  - `[id]/search.ts` (`GET`)
  - `[id]/search_or.ts` (`GET`)
  - `[id]/count.ts` (`GET`)
  - `[id]/sheets.ts` (`GET`)
  - `[id]/sheet.ts` (`POST`, `DELETE`)
  - `[id]/all.ts` (`DELETE`)
  - `[id]/docs.ts` (`GET`)
  - `[id]/cells/[cells].ts` (`GET`)
  - `[id]/[column]/[value].ts` (`GET`, `PATCH`, `DELETE`)
- [x] Write integration tests (`src/features/sheetapi/api-v1.test.ts`) with mocked Google `fetch`:
  - Auth via all 3 token mechanisms, inactive/invalid token → 401, multi-account routing per token, `last_used_at` throttling.
  - CORS `OPTIONS` preflight and `Access-Control-Allow-Origin` header on responses, error responses included.
  - Google error status/message passthrough (English messages, as legacy).
  - Read, sort, limit/offset, `cast_numbers`, `single_object`, `search` (AND), `search_or` (OR), read by column.
  - Create (single & batch, auto-column creation, `INCREMENT`, `TIMESTAMP`, `DATETIME`, `tz_offset`).
  - Update by column (with auto-column creation & special values).
  - Delete by column (reverse row order) and Delete all (`with_first_row`).
  - Meta (`spreadsheets`, `count`, `sheets`, `cells`, create/delete `sheet`, `docs`).

## Phase 4: Management API & Dashboard UI (`/app`)

- [x] Implement admin management routes under `src/features/sheetapi/routes/api/admin/sheetapi/` (served at `/api/admin/sheetapi/*`; the starter enforces role `admin`):
  - `overview.ts`
  - `accounts/index.ts`, `accounts/[id].ts`, `accounts/[id]/spreadsheets/index.ts`, `accounts/[id]/spreadsheets/[spreadsheetId]/docs.ts`
  - `tokens/index.ts`, `tokens/[id].ts`
- [x] Complete `src/features/sheetapi/client.ts` (sidebar nav: Beranda, Akun Google, Token API, Spreadsheet; command palette entries).
- [x] Build React SPA pages (Indonesian UI text) under `src/features/sheetapi/app/` and route wrappers under `routes/app/`:
  - `OverviewPage.tsx` (`/app`)
  - `AccountsPage.tsx` (`/app/accounts`) — paste JSON/base64 or upload `.json` file, copy `client_email`, set default, delete.
  - `TokensPage.tsx` (`/app/tokens`) — create token (one-time plaintext modal + copy `curl`/`fetch`), toggle active, edit/reassign, delete.
  - `SpreadsheetsPage.tsx` (`/app/spreadsheets`) — pick Service Account, list shared spreadsheets, inspect sheets/columns & copy Markdown docs.
- [x] Complete the public landing page and serve the SheetAPI overview at both `/app` and `/admin`.
- [x] Write management API tests (`src/features/sheetapi/management.test.ts`).

## Phase 5: Final Verification & Polish

- [x] Run `bun run init-project --check`, `bun run check`, `bun run test`, and `bun run build`.
- [x] Verify in a local browser at desktop and mobile sizes: onboarding, JSON paste and upload, one-time token display, toggling and revocation, and spreadsheet columns and Markdown copy (fixture data for the Google-backed UI).
- [x] Update `README.md` (project overview) and `docs/sheetapi/HANDOFF.md`.

---

## Next Improvements (Post-v1)

Tracked in [SPEC.md Section 11](SPEC.md#11-next-improvements-post-v1-backlog). Not part of v1.
