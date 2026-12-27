# SheetAPI specification — API-first cutover

This API-first design is a pre-deployment cutover, not an upgrade for old data or old clients. See [PLAN.md](PLAN.md) for implementation and verification status.

## 1. Product model

- The instance owner is the starter's admin. Only admins configure SheetAPI, register spreadsheets, see usage, and rotate keys. The starter still owns `/setup`, sessions, and admin access.
- An instance has zero or one Google Service Account connection: zero until onboarding is complete, then one credential JSON stored in the existing encrypted settings table. The share email comes from `client_email`, not a separate input. Replacing the credential can affect every API; changing the email requires sharing the affected spreadsheets with the new account.
- An **API** is a registration of a whole Google spreadsheet (all its tabs), with its own endpoint ID, display name, enabled state, operation permissions, and one rotatable key. Google sharing controls what the instance can do; API settings control what callers may do through SheetAPI. Neither grants the other. Deleting an API revokes its endpoint and key; it does not delete or unshare the spreadsheet.
- The default is **active, private, read-only**. The read-only defaults allow read and search and deny create, update, and delete. Public read is an explicit opt-in, not a substitute for sharing the sheet with the Service Account. Mutations always require the API's key.
- Implementation defaults: one registration per spreadsheet (avoid duplicates and accidental parallel exposure); the source spreadsheet does not change after creation. `sheetapi_apis` is the only primary SheetAPI table. Daily usage is aggregate supporting data, not a request log. No account or token tables, token manager, sheet browser, Cache or Snippets tabs, Basic auth, IP allowlist, or per-API CORS settings.

## 2. Admin experience

| Surface | Primary task | Behavior and recovery |
|---|---|---|
| First `/app` visit after `/setup` | Connect Google | Show the required **Hubungkan Google** step before the API list. Upload or paste Service Account JSON; reuse the existing Google Cloud setup guide. Validate credentials with Google before saving; invalid credentials or a temporary Google failure keep the step incomplete and explain how to retry. Completion is derived from the usable stored credential, not a separate onboarding flag. Direct entry to an API creation action cannot bypass this requirement. |
| `/app/apis` | Find an API or create one | Main destination; `/app` and `/admin` lead here after onboarding. Columns: **Nama**, **Endpoint** (copy), **Status** (active/inactive, not a live Google health check), **Dibuat**. Search by name, open detail from the name, and offer **Buat API** as the primary and empty-state action. Keep starter admin settings and utilities; remove SheetAPI's account, token, and spreadsheet destinations. |
| **Buat API** | Register a spreadsheet | One required Google Sheets URL. Use **Cek akses dan buat API**. Successful read access supplies the initial name from the Google title; save once, show the one-time key, and land in detail. For inaccessible or missing sheets, preserve the typed URL, show **Salin email**, **Buka spreadsheet**, and **Cek lagi**. The help text says the file could also be missing or the URL wrong. For quota, API disabled, credential, or network errors, show the appropriate recovery instead of falsely telling the user to share. |
| `/app/apis/:apiId` — **Ringkasan** | Connect an integration, see usage | Show the stable endpoint with copy, the Google Sheets link, active state, and a chart of successful calls over the last 30 UTC calendar days, including today. A new API has an explicit zero-usage state. The chart is not an availability indicator. |
| `/app/apis/:apiId` — **Pengaturan** | Change access safely | Edit name, enabled state, operation permissions, and private/public read. Enabling a mutation checks that Google reports the account can edit; otherwise show how to share as **Editor**. Creation only needs **Viewer**. Public read confirmation says allowed read operations can expose data and schema from every tab. Offer **Rotasi kunci** (old key stops working for subsequent calls; copy the new key once) and destructive **Hapus API** (endpoint stops working, spreadsheet unaffected). |
| Admin **Pengaturan Google** | Repair or replace the single Google connection | Show only the current email and **Ganti kredensial**. A failed validation leaves the existing connection untouched. Warn that changing the email can make existing APIs fail until re-shared. A missing/unreadable credential shows the setup or repair action, never the stored key. Reuse the same credential form for onboarding and replacement. |

Every async action has a pending state, preserves recoverable input on failure, and exposes Indonesian success/error feedback. Use the starter's keyboard-accessible dialogs and controls; on narrow screens keep the main action and copy controls reachable and allow long URLs to truncate without losing the full copy value. Dashboard pages and APIs use Indonesian; errors under `/api/v1/*` remain English.

## 3. Data, settings, and usage

- `sheetapi_apis`: URL-safe random `id` (independent of the Google ID and key), unique `spreadsheet_id`, `name`, `active`, public/private read flag, operation permissions, `key_hash`, `created_at`, `updated_at`. Derive the canonical Google URL from `spreadsheet_id`. Accept only HTTPS `docs.google.com/spreadsheets/d/<id>/…` and `/spreadsheets/u/<n>/d/<id>/…` links (including editor query/fragment); do not follow pasted URLs or fetch user-provided hosts. A duplicate returns a conflict with the existing API ID to the admin.
- Keep `sheetapi.tzOffset` and its existing write-payload semantics. Remove global `sheetapi.publicDocs`: the API's read policy now governs `/docs` too. Use one hidden secret setting containing the normalized credential JSON and an internal random revision. Use starter `encryptSecret`, `getSecret`, and `putSetting`; `SETTINGS_KEY` is backed up separately. Only server code can decrypt it. A new revision cannot reuse a prior OAuth token. Validate the new credential outside the write lock; persist only after successful validation. Registering an API or enabling mutations must not commit if the credential revision changed after the corresponding Google check.
- Keys use the existing `shapi_` format with 32 random bytes. Store only the SHA-256 hash; return the plaintext only at creation and rotation, in a non-cacheable response; never include it in a URL, ordinary settings payload, list, or logs. On rotation the endpoint ID and spreadsheet stay unchanged. No per-client keys or token lookup without an API ID.
- `sheetapi_usage_daily`: `(api_id, day_utc)` primary key, aggregate `request_count`, foreign key with cascade on API deletion. Count one successful authorized `2xx` v1 call (including metadata/docs); no preflight, non-2xx, or admin calls. Derive the UTC day at request start. Query today plus the previous 29 days and fill gaps with zeros. Prune expired rows during usage writes; backups leave usage rows out via `rowlessTables`. Record asynchronously with one upsert in a `write(...)` RPC and `waitUntil`; backup contention or counter failure cannot change the API response. Usage is best effort, not an audit or billing measure.
- Keep existing migration `sheetapi_0001_init` untouched. Append `sheetapi_0002_apis` to create the new schema and drop the old token/account tables in dependency order. The supported starting state is a fresh database; no backfill, dual reads, or compatibility shims. Local reset includes starter admin/settings too, not just SheetAPI rows.

## 4. API contract

### Admin (`/api/admin/sheetapi`)

| Method and path | Result |
|---|---|
| `GET /google` | Credential status and share email when configured; no secret. |
| `PUT /google` | Validate and save the single credential; return status and email. |
| `GET /apis` | Starter paginated/searchable list of API summaries; no hashes or keys. |
| `POST /apis` | `{ url }`; verify access, then `201` with API record and one-time key. Missing setup, malformed URL, duplicate, inaccessible sheet, and Google failure are distinguishable. |
| `GET /apis/:apiId` | API record and zero-filled daily usage; no hashes or keys. |
| `PATCH /apis/:apiId` | Change name, active flag, operation permissions, or public read; check Editor capability when newly enabling mutations. |
| `DELETE /apis/:apiId` | Delete the registration and its usage, return `{ deleted: true }`, and never call a Google mutation. |
| `POST /apis/:apiId/rotate-key` | Replace the hash and return the new key once. |

### v1 endpoints

Resolve the registered endpoint first, then authorize the requested operation before constructing a Google client. Only the stored `spreadsheet_id` is passed to Google; client parameters cannot override it. Unknown and inactive APIs respond `404`. A required but missing/incorrect key responds `401`; an otherwise allowed caller requesting a disabled operation gets `403`. If a key is supplied on a public read, validate it; only its absence permits anonymous read. Keep the existing input priority (`X-Private-Api-Key` → Bearer → legacy `?key=`); document headers as the recommended transport because URLs may be logged. Do not emit keys into generated links or snippets. Keep the existing starter `serverApi` CORS behavior; CORS is not an authorization check.

| Permission | Routes relative to `/api/v1/:apiId` |
|---|---|
| Read | `GET /`, `/count`, `/sheets`, `/cells/:cells`, `/docs`, `/:column/:value` |
| Search | `GET /search`, `/search_or` |
| Create | `POST /`, `POST /sheet` |
| Update | `PATCH /:column/:value` |
| Delete | `DELETE /all`, `DELETE /:column/:value`, `DELETE /sheet` |

Public read applies only to enabled Read/Search permissions. Google Viewer access is enough for those; check Editor capability before enabling a mutation without making a trial write. Google still decides whether each mutation is allowed at runtime (sharing can change; protected ranges can reject edits). If the configured connection is unavailable after authorization, return a service-unavailable response rather than treating the valid key as invalid. Do not expose OAuth exchange responses or credential errors to callers.

Rows by column (`/:column/:value`):

- `PATCH` and `DELETE` with a column that is not in the header row answer `404` `{ "error": "Column not found" }` and change nothing. `GET` answers `[]`.
- An empty cell matches no value, not even the words `null` and `undefined`; a cell that holds such a word matches it. An empty column or value segment is no route (`404`). All rows are deleted only by `DELETE /all`.
- Writes to rows of one spreadsheet (`POST /`, `PATCH`, `DELETE`) wait for each other inside the app (`sheetapiExclusive`). Google has no conditional write, so an edit made in Google Sheets between the last read and the write can still shift the rows. The app reads the header first, then only the needed columns, and writes at once. If the columns moved between those reads it answers `409`.
- `sort_by` a column named in `cast_numbers` sorts empty cells, then numbers by size, then text. Other columns sort by text.
- Values are read as Sheets shows them (`FORMATTED_VALUE`). So `>` and `<` see "28.000" as 28. Reading unformatted values would change dates, percentages, and money for existing callers.

Preserve the existing request/response payloads, statuses on successful operations, `sheet` selection, filters and search operators, sorting/pagination, casting, `INCREMENT`/`TIMESTAMP`/`DATETIME`, auto-column creation, and operation-level Google errors. The documented breaking changes are the endpoint ID, per-API authorization and permissions, removal of `GET /api/v1/spreadsheets`, and removal of the global public-docs bypass. Markdown docs use the registered API URL in all examples and describe permissions without exposing secrets. Do not add `PUT` or other operations based on the screenshots.
