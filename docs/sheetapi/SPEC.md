# SheetAPI Specification

A self-hosted, SheetDB-compatible REST API for Google Spreadsheets built on `websiap-starterkit` (Cloudflare Workers + Durable Object SQLite).

## 1. Goal & Scope (v1)

- **Single-user self-hosted app**: one owner (the admin account created at `/setup`) manages multiple Google Service Accounts and multiple API tokens from a web dashboard.
- **Feature parity with legacy `sheetapi`**: clone all existing `/api/v1/*` endpoints, query parameters, search operators, special values, auto-column creation, and Markdown docs from the standalone `sheetapi` Worker. The only differences are listed in [Section 5](#5-apiv1-endpoints-legacy-parity) ("Deliberate deviations" and "Small Correctness Fixes").
- **Browser-callable API (CORS)**: `/api/v1/*` endpoints work from both server-to-server clients and cross-origin browser apps (`OPTIONS` preflight + CORS headers).
- **Multi Service Account management**: add, label, set default, inspect `client_email`, and delete multiple Google Service Accounts in the UI without manual `wrangler secret put`.
- **Multi API Token management**: create, label, bind to a Service Account, enable/disable, and delete multiple API tokens in the UI.
- **Out of scope for v1**: token permission/spreadsheet scoping, rate limiting, request logs, MCP tools, interactive API playground, multi-user workspaces. These are tracked in [Section 11: Next Improvements](#11-next-improvements-post-v1-backlog).

## 2. Starterkit Integration

### 2.1 Prerequisite on `main` (CORS for `serverApi`)

Legacy `sheetapi` enables global CORS (`app.use('*', cors())`). In `websiap-starterkit`, `serverApi` currently skips session/Origin checks but does not attach CORS headers or answer `OPTIONS` preflight requests (`src/server/routes.ts` only registers `GET/POST/PUT/PATCH/DELETE`).

Checked first, per `AGENTS.md` "Reuse before building": `main` has no way to do this from a plugin. Route files cannot export `OPTIONS` (`METHODS` in `src/server/routes.ts`), so a preflight falls through to the 404 page, and plugins have no middleware hook. The `mcp` plugin's CORS (`src/features/mcp/http.tsx`) is hand-written for its own OAuth endpoints, mounted directly in `src/index.tsx`, and not reusable.

Before building the `/api/v1/*` routes on this branch, add opt-in CORS support to `serverApi` on `main`:

- Extend `Plugin.serverApi` in `src/server/plugin.ts`:
  ```ts
  serverApi?: {
    prefix: string
    cors?: boolean
    error?: (c: Context<Env>) => Response
  }
  ```
- In `src/index.tsx`, for any request matching a `serverApi` with `cors: true`:
  - Mount Hono's `cors()` middleware (allowing `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`, headers `Content-Type`, `Authorization`, `X-Private-Api-Key`, origin `*`).
  - Handle `OPTIONS` preflight before route dispatch so browsers can call `POST`/`PATCH`/`DELETE` with custom headers.
  - Every response under the prefix carries the CORS headers, including error responses (401 from the route, 404, 500 from `onError`/`serverApi.error`, 503 `DbBusy`). Otherwise a browser client sees an opaque CORS failure instead of the JSON error.
- Tests on `main`: no starter plugin uses `serverApi`, so prove it with a test plugin fixture (or a pure helper unit-tested the same way `tests/plugins.test.ts` tests `serverRoutes`), covering: `cors` unset keeps today's behaviour (no CORS headers, `OPTIONS` → 404), `cors: true` answers preflight with 204 + headers, and error responses carry `Access-Control-Allow-Origin`.
- Default is `cors: false` (undefined), preserving existing behaviour for all other `usecase/*` branches.
- Sync into `usecase/sheetapi` via `bun run sync-main`.

### 2.2 Project Configuration (`src/project/`)

- `src/project/config.ts`:
  - `appName: 'SheetAPI'`
  - `areas: 'combined'` (single sidebar for the single admin user)
  - `disabled: ['notes', 'home', 'mcp']` (`brand` stays enabled). With `home` disabled, plugin `sheetapi` must serve all three pages `home` served: `/` (`routes/public/index.tsx`), `/app` (`routes/app/index.tsx`), and `/admin` (`routes/admin/index.tsx`, redirecting to `/app` or showing the same overview).
- `src/project/settings.overrides.ts` (same pattern as `usecase/blog`):
  - `'site.title': { default: 'SheetAPI' }`
  - `'auth.publicSignup': { default: false, hidden: true }` (single-user app)
- Worker identity (set by `bun run init-project sheetapi --app-name SheetAPI`):
  - Worker name: `sheetapi`
  - Durable Object export: `export { Db as SheetapiDb } from '@/server/db'`

### 2.3 Single Plugin (`src/features/sheetapi/`)

All domain code lives in one plugin:
- `plugin.ts`: `name: 'sheetapi'`, after `auth` and `settings`, migration `sheetapi_0001_init`, RPC methods prefixed `sheetapi*`, `serverApi: { prefix: '/api/v1', cors: true, error }`.
- `settings.ts`:
  - `sheetapi.tzOffset` (`number`, default `7`, min `-12`, max `14`, step `0.5`): default timezone offset (hours) for `DATETIME` special values.
  - `sheetapi.publicDocs` (`boolean`, default `false`): allow unauthenticated `GET /api/v1/:id/docs` using the default Service Account.
- `contract.ts`: types and input parsers for Service Accounts, Tokens, and API payloads.
- `server.ts`: SQLite queries & rules inside `Db` (no Hono, no network calls).
- `google-auth.ts`: Service Account JWT signing (RS256 via Web Crypto), OAuth2 token exchange with in-memory isolate cache, and Google Drive / Sheets REST client.
- `sheets.ts` & `helpers.ts`: data parsing, search operators, sorting, pagination, auto-column creation, special values.
- `auth.ts`: `/api/v1/*` token extraction, verification via `database(c.env).sheetapiResolveToken(...)`, and Google client construction.
- `routes/api/admin/sheetapi/**`: management APIs for the dashboard UI, served at `/api/admin/sheetapi/*` so the starter's middleware requires a session with role `admin`.
- `routes/api/v1/**`: token-protected SheetDB-compatible REST APIs (`serverApi`).
- `routes/app/**` & `app/`: React SPA pages (Indonesian UI text).
- `routes/admin/index.tsx`: the `/admin` page (replaces `home`'s; redirect to `/app`).
- `routes/public/index.tsx`: minimal public landing page (or redirect to `/app` / `/login`).

## 3. Data Model (Durable Object SQLite)

Migration `sheetapi_0001_init`:

### `sheetapi_accounts` (Google Service Accounts)

| Column | Type | Notes |
|---|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | |
| `name` | `TEXT NOT NULL` | Human-readable label (e.g. "Personal Drive", "Client A") |
| `client_email` | `TEXT NOT NULL` | Extracted from JSON; shown in UI for easy sharing |
| `project_id` | `TEXT NOT NULL DEFAULT ''` | Extracted from JSON |
| `key_id` | `TEXT NOT NULL UNIQUE` | Random id (`crypto.randomUUID()`) generated before encryption; new one on every credentials replacement |
| `private_key_enc` | `TEXT NOT NULL` | AES-256-GCM ciphertext via `@/features/settings/crypto` (`encryptSecret`) using `SETTINGS_KEY` and AAD `sheetapi.account.<key_id>` |
| `is_default` | `INTEGER NOT NULL DEFAULT 0` | `1` for the default Service Account (at most one) |
| `created_at` | `INTEGER NOT NULL` | Unix epoch seconds |
| `updated_at` | `INTEGER NOT NULL` | Unix epoch seconds |

Notes:
- Private keys are **write-only**: never returned by any list/detail API after creation.
- AAD uses `key_id`, not the row `id`: the `AUTOINCREMENT` id does not exist until the `INSERT`, and encryption is async. Follow `settingsSave` (`src/features/settings/server.ts`): encrypt first, then do the checks and the write together in one `transactionSync` with no `await` between them.
- Reuses starterkit's `SETTINGS_KEY` and `encryptSecret`/`decryptSecret` (no extra Worker secret needed).
- When the first Service Account is created, `is_default` is automatically set to `1`.
- Deleting a Service Account that still has tokens is rejected (`409 Conflict`) until its tokens are deleted or reassigned, preventing silent API breakage. Checked in `server.ts`, not left to the foreign key alone.
- Deleting the default Service Account makes the oldest remaining one (lowest `id`) the default, in the same transaction. With no accounts left there is no default.

### `sheetapi_tokens` (API Tokens)

| Column | Type | Notes |
|---|---|---|
| `id` | `INTEGER PRIMARY KEY AUTOINCREMENT` | |
| `account_id` | `INTEGER NOT NULL REFERENCES sheetapi_accounts(id) ON DELETE RESTRICT` | Service Account used by this token |
| `name` | `TEXT NOT NULL` | Human-readable label (e.g. "Landing Page Form", "n8n Sync") |
| `token_hash` | `TEXT NOT NULL UNIQUE` | SHA-256 hex digest of the raw token |
| `token_prefix` | `TEXT NOT NULL` | Display prefix (e.g. `shapi_ab12cd…`) for UI identification |
| `active` | `INTEGER NOT NULL DEFAULT 1` | `1` active, `0` disabled |
| `last_used_at` | `INTEGER` | Unix epoch seconds, updated on API call (throttled, e.g. only if older than 60s, to keep reads fast) |
| `created_at` | `INTEGER NOT NULL` | Unix epoch seconds |

Notes:
- Token generation: `shapi_` + 32 cryptographically random bytes encoded as base64url.
- Plaintext token is returned **once** in the `POST /api/admin/sheetapi/tokens` response and never stored or shown again.
- Token resolution RPC (`sheetapiResolveToken`, a `read`) hashes the incoming token, looks up active token + linked account, decrypts `private_key_enc`, and returns `{ tokenId, accountId, credentials, lastUsedAt }`. It never writes; `last_used_at` is updated separately (Section 4.1).

## 4. Authentication & Security

### 4.1 `/api/v1/*` Token Authentication

Clients may supply the API token via any of these (checked in order):
1. Header `X-Private-Api-Key: <token>` (legacy `sheetapi` compatibility)
2. Header `Authorization: Bearer <token>`
3. Query parameter `?key=<token>` (legacy `sheetapi` compatibility)

Rules:
- Missing, unknown, or inactive token → `401` JSON `{ "error": "Unauthorized" }` (legacy answered `403`; see "Deliberate deviations" in Section 5).
- `GET /api/v1/:id/docs`:
  - If a token is supplied, validate it and use its linked Service Account.
  - If no token is supplied and `sheetapi.publicDocs` is `true`, use the default Service Account. If there is no default account, or `publicDocs` is `false`, return `401`.
- Backup write-lock discipline:
  - `sheetapiResolveToken` is classified as `read(...)` so read API calls never block behind a backup.
  - Recording `last_used_at` uses a separate `write(...)` RPC (`sheetapiTouchToken`), called only when the resolved `lastUsedAt` is null or more than 60 seconds old. The route runs it in `c.executionCtx.waitUntil(...)` (so the Worker does not cancel it) and catches every error from it, `DbBusy` included, so a backup or a failed touch never fails an API call.

### 4.2 Google OAuth2 Access Token Caching

- Legacy `sheetapi` instantiated `GoogleClient` per request, discarding the cached OAuth token on every call.
- The isolate caches OAuth2 access tokens by the stored credential revision (`key_id`). Replacing credentials cannot reuse the previous access token. The cache lifetime is capped at 55 minutes, with a 5-minute buffer against the reported expiry.
- `firstSheetName` is cached per request only (as legacy did). An isolate-level cache cannot be cleared in other isolates when a sheet is deleted or renamed, so they would keep using a stale name.

### 4.3 Dashboard Access

- All management routes live under `/api/admin/sheetapi/*`. The starter middleware in `src/index.tsx` requires a logged-in session and `user.role === 'admin'` for every `/api/admin/**` path, so routes need no role check of their own.

## 5. `/api/v1/*` Endpoints (Legacy Parity)

All routes live under `src/features/sheetapi/routes/api/v1/` and match `sheetapi` behaviour 1:1:

| Method & Path | Behaviour |
|---|---|
| `GET /api/v1/spreadsheets` | List non-trashed Google Spreadsheets accessible by the token's Service Account via Drive API v3 (`{ spreadsheets, total }`). |
| `GET /api/v1/:id` | Read rows as JSON array of objects. Query params: `sheet`, `limit`, `offset`, `sort_by`, `sort_order` (`asc`/`desc`/`random`), `cast_numbers` (comma-separated), `single_object` (`true`). |
| `GET /api/v1/:id/search` | Search rows with AND logic. Operators: exact, `!val` (negation), `>n`, `<n`, `>=n`, `<=n`, `*` (wildcard). Supports `col[]` multi-conditions, `casesensitive=true`, `sheet`, `limit`, `offset`, `cast_numbers`. |
| `GET /api/v1/:id/search_or` | Same as `/search` with OR logic across all conditions. |
| `GET /api/v1/:id/count` | Return `{ rows: number }` (excluding header row). Query: `sheet`. |
| `GET /api/v1/:id/sheets` | Return `{ sheets: string[] }` (sheet titles). |
| `GET /api/v1/:id/cells/:cells` | Comma-separated A1 cell references (`A1,B2,C3`) → `{ "A1": val, ... }`. Query: `sheet`. |
| `GET /api/v1/:id/docs` | Auto-generated Markdown API documentation (`text/markdown; charset=utf-8`) listing sheets, columns, and example endpoints. |
| `GET /api/v1/:id/:column/:value` | Filter rows where `String(row[column]) === value`. Query: `sheet`, `cast_numbers`, `single_object`. |
| `POST /api/v1/:id` | Append 1 or more rows. Body: `{ data: {...} | [...] }` or raw object/array. Supports auto-column creation, special values (`INCREMENT`, `TIMESTAMP`, `DATETIME`), `?sheet=`, `?tz_offset=`. Returns `201 { created: n }`. |
| `PATCH /api/v1/:id/:column/:value` | Update all rows matching `column === value`. Body: `{ data: {...} }` or raw object. Supports auto-column creation, special values, `?sheet=`, `?tz_offset=`. Returns `{ updated: n }`. |
| `DELETE /api/v1/:id/all` | Delete all data rows (or include header row if body `{ with_first_row: true }`). Query: `sheet`. Returns `{ deleted: n }`. |
| `DELETE /api/v1/:id/:column/:value` | Delete all rows matching `column === value` (bottom-to-top to preserve row indices). Query: `sheet`. Returns `{ deleted: n }`. |
| `POST /api/v1/:id/sheet` | Create a new sheet tab. Body: `{ name, first_row?: string[] }`. Returns `201 { created: 1 }`. |
| `DELETE /api/v1/:id/sheet` | Delete a sheet tab. Body: `{ name }`. Returns `{ deleted: 1 }`. |

### Errors

- `/api/v1/*` error messages stay in **English**, exactly as legacy (`Unauthorized`, `name is required`, `Sheet not found`, Google's own messages), because existing clients may match on them. This is the one exception to the starter's "API errors in Indonesian" rule; the dashboard APIs (`/api/admin/sheetapi/*`) use Indonesian.
- Legacy controllers caught every error and answered `{ error: err.message }` with Google's HTTP status (`err.status`, else 500). The starter's `onError`/`serverApi.error` does not receive the error, so one shared helper (in `google-auth.ts`) wraps each `/api/v1` handler: a `GoogleApiError` (status + message) becomes `c.json({ error: message }, status)`; anything else is rethrown to `onError`, whose `serverApi.error` answers `{ "error": "Internal server error" }` with 500.

### Deliberate Deviations from Legacy

1. **Auth failure status**: legacy answered `403` for a wrong key; v1 answers `401`.
2. **Docs access**: legacy served `GET /api/v1/:id/docs` without any key; v1 requires a token unless `sheetapi.publicDocs` is on (Section 4.1).
3. **`GET /api/v1/:id/cells/:cells` works**: in legacy it was unreachable, because Hono matched the earlier-registered `/:id/:column/:value` first (a filter on a column named `cells`). The starter matches static segments first, so the documented cells endpoint answers. Reading rows by a column literally named `cells` is not possible (use `/search?cells=...`).

### Small Correctness Fixes Included in v1

The following fixes keep the documented request and response shapes:
1. **Batch `INCREMENT`**: when `POST /api/v1/:id` inserts multiple rows with `"id": "INCREMENT"`, increment sequentially (`max + 1`, `max + 2`, ...) instead of giving every row the same number.
2. **Wildcard regex escaping**: escape regex metacharacters (`.`, `+`, `?`, `(`, `)`, `[`, `]`, etc.) before converting `*` to `.*` in `matchCondition`.
3. **OAuth2 access token caching**: cache per Service Account across requests in the isolate.
4. **Clear all rows including headers**: Google requires at least one grid row. `DELETE /all` with `with_first_row: true` removes the original rows and leaves one blank row.
5. **A1 ranges**: quote sheet titles so names containing spaces or apostrophes work correctly.

## 6. Dashboard Management APIs (`/api/admin/sheetapi/*`)

Admin-only JSON APIs for the SPA (Section 4.3), served from `routes/api/admin/sheetapi/`:

- `GET /api/admin/sheetapi/overview`: counts of accounts, active/total tokens, default account info, and base API URL.
- `GET /api/admin/sheetapi/accounts`: list Service Accounts (id, name, `client_email`, `project_id`, `is_default`, `token_count`, `created_at`; never returns private key).
- `POST /api/admin/sheetapi/accounts`: add Service Account from `{ name, credentials }` where `credentials` accepts either raw JSON string, parsed JSON object, or base64-encoded JSON string. Validates `client_email` and `private_key` (PEM format).
- `PATCH /api/admin/sheetapi/accounts/:id`: update `name`, optionally replace `credentials`, or set `is_default: true`.
- `DELETE /api/admin/sheetapi/accounts/:id`: delete account (409 if tokens still reference it; a deleted default passes to the oldest remaining account).
- `GET /api/admin/sheetapi/tokens`: list tokens (id, name, `token_prefix`, `account_id`, `account_name`, `active`, `last_used_at`, `created_at`). Supports `ListSpec` search/filter/paging if needed.
- `POST /api/admin/sheetapi/tokens`: create token `{ name, account_id }` → `201 { token: TokenRow, plaintext: "shapi_…" }`, where `token` is the same shape as a list item and `plaintext` is the raw secret, returned only in this response.
- `PATCH /api/admin/sheetapi/tokens/:id`: update `name`, `account_id`, or `active`.
- `DELETE /api/admin/sheetapi/tokens/:id`: permanently revoke/delete token.
- `GET /api/admin/sheetapi/accounts/:id/spreadsheets`: fetch spreadsheets shared with a specific Service Account (for browsing in dashboard).
- `GET /api/admin/sheetapi/accounts/:id/spreadsheets/:spreadsheetId/docs`: fetch sheet headers & generated Markdown docs for a spreadsheet inside the dashboard.

## 7. Dashboard UI (`/app`)

All UI text and error messages are in Indonesian. Uses starterkit's shared UI components (`PageHeader`, `DataTable`, `StatCard`, `FormSheet`, `ConfirmDialog`, `RowActions`, `EmptyState`, `DetailDrawer`).

Sidebar entries (`areas: 'combined'`):
1. **Beranda** (`/app`): KPI cards (Jumlah Akun Google, Token Aktif, Default Timezone), quick onboarding checklist when no Service Account or Token exists yet, and quick copy of API Base URL.
2. **Akun Google** (`/app/accounts`): manage Service Accounts; upload `.json` file or paste JSON/base64; one-click copy `client_email` with short reminder to share Google Sheet as Editor; badge for Default account.
3. **Token API** (`/app/tokens`): create token (pick Service Account + label) → modal showing plaintext token once with copy button and `curl`/`fetch` snippet; toggle active/nonaktif; reassign account; delete.
4. **Spreadsheet** (`/app/spreadsheets`): dropdown to choose Service Account → lists shared spreadsheets with link to open in Google Sheets + drawer to view sheets, column headers, and copy Markdown API docs.
5. **Pengaturan** (`/admin/settings`, starterkit): Timezone offset default (`sheetapi.tzOffset`), Public Docs toggle (`sheetapi.publicDocs`), Site title, Auth settings.
6. **Logo & aplikasi** (`/admin/brand`, starterkit) and **Backup** (`/admin/backup`, starterkit).

## 8. File & Route Layout

```text
src/
  project/
    config.ts
    settings.overrides.ts
  features/sheetapi/
    plugin.ts
    client.ts
    settings.ts
    contract.ts
    server.ts
    google-auth.ts
    sheets.ts
    helpers.ts
    auth.ts
    docs-markdown.ts
    routes/
      public/
        index.tsx
      app/
        index.tsx
        accounts.tsx
        tokens.tsx
        spreadsheets.tsx
      admin/
        index.tsx
      api/
        admin/
          sheetapi/
            overview.ts
            accounts/
              index.ts
              [id].ts
              [id]/
                spreadsheets/
                  index.ts
                  [spreadsheetId]/
                    docs.ts
            tokens/
              index.ts
              [id].ts
        v1/
          spreadsheets.ts
          [id]/
            index.ts
            search.ts
            search_or.ts
            count.ts
            sheets.ts
            sheet.ts
            all.ts
            docs.ts
            cells/
              [cells].ts
            [column]/
              [value].ts
    app/
      OverviewPage.tsx
      AccountsPage.tsx
      TokensPage.tsx
      SpreadsheetsPage.tsx
    *.test.ts
```

Note on route matching: `src/server/routes.ts` sorts static segments before parameters at every depth, so `/api/v1/spreadsheets` matches before `/api/v1/:id`, and `/api/v1/:id/search`, `/api/v1/:id/all`, `/api/v1/:id/sheets`, `/api/v1/:id/cells/:cells`, etc. all match before `/api/v1/:id/:column/:value`.

## 9. Verification & Testing

- `bun run init-project --check`: verifies project identity and zero core edits.
- `bun run check`: TypeScript check passes.
- `bun run test`: all starter tests (`backup-lock.test.ts`, `plugins.test.ts`, `disabled-plugins.test.ts`, etc.) and `src/features/sheetapi/*.test.ts` pass in workerd.
  - Pure helper tests: search operators, wildcard escaping, casting, batch `INCREMENT`, `DATETIME`/`TIMESTAMP`, column letter conversion.
  - Storage & crypto tests: Service Account encryption/decryption with `SETTINGS_KEY`, private key never returned, token SHA-256 hashing, account deletion guard when tokens exist.
  - API v1 integration tests (with mocked Google `fetch`, using `vi.spyOn(globalThis, 'fetch')` as `src/features/auth/google-route.test.ts` does): auth via header/Bearer/query, disabled token rejection, multi-account routing per token, CORS preflight (`OPTIONS`) & headers (also on 401/500 responses), Google error status/message passthrough, `last_used_at` throttling, all read/search/create/update/delete/meta/docs endpoints.
- Browser verification in `bun run dev` with `admin` / `Password123!@#`: verify onboarding, adding a Service Account, creating a token, toggling/deleting, and checking responsive layout.

## 10. Risks & Constraints

- **Google Sheets API quotas**: 500 requests per 100 seconds per project (per Google Cloud project). Having multi Service Accounts from different GCP projects naturally helps separate quotas.
- **`SETTINGS_KEY` backup**: Service Account private keys are encrypted with `SETTINGS_KEY`. Losing `SETTINGS_KEY` makes stored credentials unreadable until re-uploaded (same rule as starterkit secret settings).
- **Body size limit**: starterkit's `/api/*` middleware caps JSON bodies at 512 KiB (`src/index.tsx`), which is plenty for Google Sheets row batches.

## 11. Next Improvements (Post-v1 Backlog)

Deferred intentionally so v1 stays focused on cloning existing `sheetapi` features with multi-token and multi-account management:

1. **Token Scoping & Permissions**:
   - Granular permission flags per token (`read`, `write`, `delete`, `meta`) or presets (*Read-only*, *Read & Write*, *Full*).
   - Optional allowlist of Spreadsheet IDs (and/or sheet names) per token so a browser-embedded token can only touch one specific sheet.
2. **Token Expiration & Rotation**:
   - Optional `expires_at` date on tokens.
   - One-click rotate token (generate new secret while keeping label/account/scopes).
3. **Rate Limiting & Usage Observability**:
   - Optional per-token rate limit (requests per minute).
   - Request counters, error counts, and recent request log (ring buffer / rowless table) for debugging integrations.
4. **Interactive API Playground**:
   - Built-in tester on `/app/spreadsheets` to run `GET`/`POST`/`PATCH`/`DELETE` queries against a sheet with live JSON preview and copyable `curl` / `fetch` snippets.
5. **Read Caching**:
   - Optional short-TTL response cache (e.g. Cloudflare Cache API or in-memory TTL) for `GET` endpoints to save Google Sheets API quota on high-traffic public sites.
6. **MCP Server Integration (`tools.ts`)**:
   - Re-enable starterkit's `mcp` plugin and expose read/search/append/update tools so Claude/ChatGPT can interact with spreadsheets via OAuth MCP.
7. **API Enhancements**:
   - Upsert endpoint (`PUT /api/v1/:id/:column/:value`), raw vs `USER_ENTERED` `valueInputOption` toggle, and `PATCH`/`DELETE` by search query.
8. **Multi-User / Team Access**:
   - Allow inviting members with access limited to specific Service Accounts or tokens if needed later.
