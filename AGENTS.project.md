# SheetAPI project notes

Read in this order: [docs/sheetapi/HANDOFF.md](docs/sheetapi/HANDOFF.md), [docs/sheetapi/SPEC.md](docs/sheetapi/SPEC.md), [docs/sheetapi/PLAN.md](docs/sheetapi/PLAN.md).

- Self-hosted SheetDB-compatible REST API for Google Sheets: one Service Account per instance and one key per registered spreadsheet API.
- Legacy reference: `/home/fadlee/Projects/sheetapi`. Preserve operation payloads and see SPEC §4 for the deliberate endpoint and authorization differences.
- Plugin: `sheetapi` (RPC methods prefixed `sheetapi…`, tables `sheetapi_…`, migrations `sheetapi_NNNN_…`, `serverApi: { prefix: '/api/v1', cors: true }`).
- `src/project/config.ts`: `areas: 'combined'`, disabled plugins `notes`, `home`, `mcp` (so `sheetapi` serves `/`, `/app`, `/admin`). `src/project/settings.overrides.ts`: `auth.publicSignup` hidden & false.
- Management APIs live under `routes/api/admin/sheetapi/` (`/api/admin/sheetapi/*`, role `admin` enforced by the starter).
- `/api/v1/*` errors stay in English. Dashboard APIs and UI use Indonesian. See SPEC §4 for deliberate compatibility differences.
- Security rules:
  - The singleton credential (including its OAuth cache revision) is encrypted in the starter settings table with `SETTINGS_KEY`. Never return the private key to a browser or log it. An API registration or a newly enabled write permission must use the same credential revision that passed the Google access check.
  - API keys (`shapi_…`) are SHA-256 hashed on the API row; they are returned once at creation or rotation. Resolve the registered API ID, then check that API's key and operation permissions. Never pass a caller-supplied spreadsheet ID to Google.
  - Keep `sheetapiAuthorize` a `read(...)` RPC. Count successful v1 calls in a separate best-effort `write(...)` RPC via `waitUntil`; usage is rowless and cannot fail a response.
- A write that finds rows by number runs inside `exclusive(...)` (`auth.ts`) and gets its rows from `rowsToWrite` (`sheets.ts`), right before writing. Compare a cell with a path value only through `cellMatches`: `String(undefined)` once deleted whole tabs.
- Tests must mock Google OAuth / Drive / Sheets `fetch` calls; never hit real Google APIs in tests.
