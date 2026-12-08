# SheetAPI Implementation Plan

Source of truth for design: [SPEC.md](SPEC.md).

## Phase 0: Starter Prerequisite (`main`) & Project Bootstrap

- [x] Create worktree `../websiap-starterkit-sheetapi` on branch `usecase/sheetapi` from `main`.
- [x] Run `bun run init-project sheetapi --app-name SheetAPI`.
- [x] Write `docs/sheetapi/SPEC.md`, `docs/sheetapi/PLAN.md`, `docs/sheetapi/HANDOFF.md`, and `AGENTS.project.md`.
- [ ] On `main`: add opt-in `cors?: boolean` to `Plugin.serverApi` (`src/server/plugin.ts`), mount Hono `cors()` + `OPTIONS` handling for `cors: true` `serverApi` prefixes in `src/index.tsx` (CORS headers on error responses too), and add tests (test plugin fixture or pure helper, see SPEC §2.1) proving default (`cors` unset) is unchanged and `cors: true` answers preflight + CORS headers. Document `cors` in `docs/plugins/SPEC.md`.
- [ ] Sync `main` into `usecase/sheetapi` (`bun run sync-main`).
- [ ] Configure `src/project/config.ts` (`areas: 'combined'`, `disabled: ['notes', 'home', 'mcp']`) and `src/project/settings.overrides.ts` (`site.title`, hide `auth.publicSignup`). Disabling `home` leaves `/`, `/app`, `/admin` unserved until the `sheetapi` plugin adds them (Phase 4), so add minimal placeholder pages with the plugin in Phase 1.

## Phase 1: Core Data Layer — Multi Service Accounts & Multi API Tokens

- [ ] Create `src/features/sheetapi/contract.ts` (types and validators for Service Accounts, Tokens, credentials JSON/base64 parsing).
- [ ] Create `src/features/sheetapi/settings.ts` (`sheetapi.tzOffset`, `sheetapi.publicDocs`).
- [ ] Create `src/features/sheetapi/server.ts` with SQLite operations:
  - Service Accounts: list, get, create (encrypt `private_key` via `encryptSecret` + `SETTINGS_KEY`, AAD `sheetapi.account.<key_id>`, encrypt before the transaction), update (name/credentials with new `key_id`/default), delete (reject if referenced by tokens; pass default to the oldest remaining account).
  - API Tokens: list, create (generate `shapi_*`, store SHA-256 hash + prefix, return plaintext once), update (name/account/active), delete, resolve token (`read`, returns `lastUsedAt`), touch `last_used_at` (`write`).
- [ ] Create `src/features/sheetapi/plugin.ts` (`definePlugin`, migration `sheetapi_0001_init`, `read`/`write` RPC wrappers, `serverApi: { prefix: '/api/v1', cors: true, error }`, `declare module '@/server/db'`).
- [ ] Write unit & storage tests (`src/features/sheetapi/storage.test.ts`): encryption/decryption, private key never returned, token hashing, active/inactive toggle, account delete guard, default account selection and handover on delete.

## Phase 2: Google Client & Sheet Helpers (Legacy Parity)

- [ ] Port and clean up `src/features/sheetapi/google-auth.ts`:
  - RS256 JWT signing via Web Crypto (`crypto.subtle`).
  - Isolate-level in-memory OAuth2 access token cache keyed by account (`firstSheetName` per request only).
  - `GoogleApiError` (status + message) and the shared handler wrapper that answers it as legacy did (SPEC §5 "Errors").
  - Drive API (`listSpreadsheets`) and Sheets API (`getSpreadsheet`, `batchGetValues`, `batchUpdateValues`, `appendValues`, `batchUpdate`, `getFirstSheetName`).
- [ ] Port `src/features/sheetapi/helpers.ts` and `src/features/sheetapi/sheets.ts`:
  - `numberToLetter`, `detectValues`, `castNumber`, `parseSearchValue`, `matchCondition` (with regex escaping fix), `shuffleArray`, `rowsToObjects`, `getCurrentDateTime`, `processSpecialValues` (with batch `INCREMENT` fix).
- [ ] Port `src/features/sheetapi/docs-markdown.ts` (Markdown docs generator shared by `/api/v1/:id/docs` and dashboard).
- [ ] Write pure unit tests (`src/features/sheetapi/helpers.test.ts`).

## Phase 3: `/api/v1/*` Endpoints (`serverApi`)

- [ ] Create `src/features/sheetapi/auth.ts` (extract token from `X-Private-Api-Key`, `Authorization: Bearer`, or `?key=`; resolve via RPC; throttled `sheetapiTouchToken` in `waitUntil`, errors swallowed; handle `publicDocs` fallback for `/docs`; build `GoogleClient`).
- [ ] Implement all `/api/v1/*` routes under `src/features/sheetapi/routes/api/v1/`:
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
- [ ] Write integration tests (`src/features/sheetapi/api-v1.test.ts`) with mocked Google `fetch`:
  - Auth via all 3 token mechanisms, inactive/invalid token → 401, multi-account routing per token, `last_used_at` throttling.
  - CORS `OPTIONS` preflight and `Access-Control-Allow-Origin` header on responses, error responses included.
  - Google error status/message passthrough (English messages, as legacy).
  - Read, sort, limit/offset, `cast_numbers`, `single_object`, `search` (AND), `search_or` (OR), read by column.
  - Create (single & batch, auto-column creation, `INCREMENT`, `TIMESTAMP`, `DATETIME`, `tz_offset`).
  - Update by column (with auto-column creation & special values).
  - Delete by column (reverse row order) and Delete all (`with_first_row`).
  - Meta (`spreadsheets`, `count`, `sheets`, `cells`, create/delete `sheet`, `docs`).

## Phase 4: Management API & Dashboard UI (`/app`)

- [ ] Implement admin management routes under `src/features/sheetapi/routes/api/admin/sheetapi/` (served at `/api/admin/sheetapi/*`; the starter enforces role `admin`):
  - `overview.ts`
  - `accounts/index.ts`, `accounts/[id].ts`, `accounts/[id]/spreadsheets/index.ts`, `accounts/[id]/spreadsheets/[spreadsheetId]/docs.ts`
  - `tokens/index.ts`, `tokens/[id].ts`
- [ ] Create `src/features/sheetapi/client.ts` (sidebar nav: Beranda, Akun Google, Token API, Spreadsheet; command palette entries).
- [ ] Build React SPA pages (Indonesian UI text) under `src/features/sheetapi/app/` and route wrappers under `routes/app/`:
  - `OverviewPage.tsx` (`/app`)
  - `AccountsPage.tsx` (`/app/accounts`) — paste JSON/base64 or upload `.json` file, copy `client_email`, set default, delete.
  - `TokensPage.tsx` (`/app/tokens`) — create token (one-time plaintext modal + copy `curl`/`fetch`), toggle active, edit/reassign, delete.
  - `SpreadsheetsPage.tsx` (`/app/spreadsheets`) — pick Service Account, list shared spreadsheets, inspect sheets/columns & copy Markdown docs.
- [ ] Finish `routes/public/index.tsx` (minimal landing / redirect to `/app`) and `routes/admin/index.tsx` (redirect to `/app`).
- [ ] Write management API tests (`src/features/sheetapi/management.test.ts`).

## Phase 5: Final Verification & Polish

- [ ] Run `bun run init-project --check`, `bun run check`, `bun run test`, and `bun run build`.
- [ ] Verify end-to-end in browser (`bun run dev` with `admin` / `Password123!@#`) across desktop & mobile viewports.
- [ ] Update `README.md` (project overview) and `docs/sheetapi/HANDOFF.md`.

---

## Next Improvements (Post-v1)

Tracked in [SPEC.md Section 11](SPEC.md#11-next-improvements-post-v1-backlog). Not part of v1.
