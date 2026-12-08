# SheetAPI project notes

Read in this order: [docs/sheetapi/HANDOFF.md](docs/sheetapi/HANDOFF.md), [docs/sheetapi/SPEC.md](docs/sheetapi/SPEC.md), [docs/sheetapi/PLAN.md](docs/sheetapi/PLAN.md).

- Single-user self-hosted SheetDB-compatible REST API for Google Spreadsheets, with multi Google Service Account and multi API Token management.
- Reference legacy implementation lives in `/home/fadlee/Projects/sheetapi` (keep `/api/v1/*` behaviour compatible with it).
- Plugin: `sheetapi` (RPC methods prefixed `sheetapi…`, tables `sheetapi_…`, migrations `sheetapi_NNNN_…`, `serverApi: { prefix: '/api/v1', cors: true }`).
- `src/project/config.ts`: `areas: 'combined'`, disabled plugins `notes`, `home`, `mcp` (so `sheetapi` serves `/`, `/app`, `/admin`). `src/project/settings.overrides.ts`: `auth.publicSignup` hidden & false.
- Management APIs live under `routes/api/admin/sheetapi/` (`/api/admin/sheetapi/*`, role `admin` enforced by the starter).
- Language exception: `/api/v1/*` error messages stay in English, as legacy (clients may match on them). Dashboard APIs and UI are Indonesian. Deliberate differences from legacy are listed in SPEC §5; do not add others silently.
- Security rules:
  - Service Account `private_key` values are encrypted at rest with AES-256-GCM using `@/features/settings/crypto` (`encryptSecret`/`decryptSecret`) and `SETTINGS_KEY` (AAD `sheetapi.account.<key_id>`, a random id made before encrypting). Never return private keys after save, never log them.
  - API tokens (`shapi_…`) are stored as SHA-256 hashes (`token_hash`) with a short `token_prefix`. Never store or return a plaintext token after the creation response, never log one.
- Backup write-lock rule: `/api/v1/*` token resolution (`sheetapiResolveToken`) must stay a `read(...)` RPC so API reads never wait on backups. Updating `last_used_at` runs via a separate `write(...)` RPC (`sheetapiTouchToken`), at most once per 60 s per token, inside `waitUntil`, with every error (including `DbBusy`) swallowed.
- Tests must mock Google OAuth / Drive / Sheets `fetch` calls; never hit real Google APIs in tests.
