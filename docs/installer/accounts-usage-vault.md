# Accounts page, resource usage, and the token vault

Plan, agreed in chat on 2026-12-06. Three pieces; each phase ships on its own. Status: phases 0 to 3 built; `bun run check` and `bun run test` pass. Not yet tried in a browser or against a real account.

## Why

- Members cannot see how much of their Cloudflare account an app uses. Cloudflare's GraphQL Analytics API gives it per account and per Worker.
- Account and token management sits in a sheet behind the strip above the launcher (`AccountsSheet`, `/app?akun=1`). Usage is per account (R2, Workers AI, and the Workers Free allowance are counted per account, not per app), so accounts get their own page.
- A member moving to another device types every API token again. The vault keeps them on the server **encrypted in the browser** with a passphrase the server never sees.

Not in scope: notifications or anything that runs without the member's page open. That would need a token the server can open (the `usecase/cf-manager` pattern, `src/features/cf/crypto.ts`); revisit only with a read-only token, as a deliberate change of the "metadata only" rule.

## Phase 0: check on Cloudflare first

Found (2026-12-06):

- OAuth scope `account-analytics.read`: it exists in the Cloudflare OpenAPI spec (`x-forge-oauth-scopes`, on `/accounts/{id}/analytics_engine/sql`). The GraphQL endpoint is not in the spec, so that the scope opens it is still to be seen on a real account. It must be allowed on the OAuth client before deploy (DEPLOY.md, section 3).
- API token link key: `account_analytics`, type `read` (listed on Cloudflare's "account-owned token template" page, account permissions table; the same key works in a user-token link).
- From the docs: Durable Objects `durableObjectsInvocationsAdaptiveGroups` (`sum { requests }`), `durableObjectsPeriodicGroups` (`sum { cpuTime }`, more by introspection), `durableObjectsStorageGroups` (`max { storedBytes }`), filtered by `date_gt` and the like. R2 `r2OperationsAdaptiveGroups` (`sum { requests }`, dimensions `actionType`, `bucketName`; filters `datetime_geq`, `datetime_leq`, `bucketName`) and `r2StorageAdaptiveGroups` (`max { objectCount uploadCount payloadSize metadataSize }`, dimension `bucketName`); at most 31 days per query. Worker metrics go back three months, a week per query.
- Free allowances (pricing pages, 2026-12-06): Workers 100,000 requests a day, 10 ms CPU per invocation; Durable Objects 100,000 requests a day, 13,000 GB-s a day, 5 million rows read and 100,000 written a day, 5 GB stored; R2 10 GB-month, 1 million Class A and 10 million Class B operations a month (Standard storage); Workers AI 10,000 neurons a day; Vectorize 30 million queried and 5 million stored vector dimensions a month.

Introspection of the `account` type (2026-12-06, a Wrangler OAuth token with `account:read`) confirmed every name `usage.ts` uses:

- `workersInvocationsAdaptive`: `sum { requests errors cpuTimeUs ... }`, `quantiles { cpuTimeP99 ... }`, dimension `scriptName`, filter `datetime_geq`.
- `durableObjectsInvocationsAdaptiveGroups`: `sum { requests errors wallTime ... }`, dimension `scriptName`. `durableObjectsPeriodicGroups`: `sum { activeTime cpuTime duration rowsRead rowsWritten ... }`, no Worker dimension (only `namespaceId`). `durableObjectsSqlStorageGroups`: `max { storedBytes }` by `namespaceId` (SQLite storage, which the starter uses; `durableObjectsStorageGroups` is the key-value one). Namespaces are mapped to Workers with `GET /accounts/:id/workers/durable_objects/namespaces`.
- `aiInferenceAdaptiveGroups`: `sum { totalNeurons ... }`.
- `vectorizeV2QueriesAdaptiveGroups`: `sum { queriedVectorDimensions }` by `indexName`; `vectorizeV2StorageAdaptiveGroups`: `max { storedVectorDimensions vectorCount }` by `indexName`.
- Not confirmed: the units of `activeTime` (taken as microseconds, like `cpuTimeUs`) and of `duration`. GB-seconds are estimated as active time × 128 MB and labelled as an estimate; compare with the dashboard on a real account.

## Phase 1: the accounts page

- Built: `/app/akun` (`app/AccountsPage.tsx`, nav entry "Akun Cloudflare"): every account the member has, from installation records (server) joined with the tokens in this browser. Per account: token badge, how it was added, permissions, the apps on it, replace, forget, and put in or take out of the vault. The vault panel shows only once the member has a vault (locked: above the accounts; open: below them); before that, an API token's "Pakai juga di perangkat lain" opens the form that makes the vault and puts that token in. Tokens stay in the tab by default.
- Phase 2 adds a short usage line per account and `/app/akun?id=<accountId>` for one account's usage.
- `AccountsSheet` is gone; `AccountsStrip` is a link. `/app?akun=1` redirects (old links and the OAuth return keep working).
- Stays: `AccountBar` and `NeedsToken` in the app sheet.

## Phase 2: usage

- Built. Permission: the API token link asks for `account_analytics` read and OAuth for `account-analytics.read` (allow it on the OAuth client before deploying, DEPLOY.md). It is not probed when a token is added (that would need a GraphQL rule in the relay): the usage route answers `ANALYTICS_PERMISSION` (403) and the page shows the connect panel with the new link.
- `POST /api/installer/usage` `{ accountId }`, with the member's token as a bearer, rate-limited (`usage.ts`): the server sends one fixed GraphQL query (`USAGE_QUERY`) plus the namespace list, so the relay has **no** GraphQL rule. Any account the token reaches (the token decides). The answer is parsed field by field; a node Cloudflare refuses is left out and named in `gaps`.
- Periods match the free allowances: daily figures since 00:00 UTC today (Workers and Durable Objects requests, Durable Objects duration and rows, Workers AI neurons), monthly since the 1st (R2 Class A and B, Vectorize queried dimensions), stored sizes as the last day's largest. R2 classes per the R2 pricing page (`r2Class`: deletes free, Head/Get/UsageSummary Class B, the rest Class A).
- Shown against `FREE_ALLOWANCE` (contract.ts, dated), labelled as a reference and not a bill.
- Accounts page: "Lihat pemakaian" opens `/app/akun?id=<account>` (per product, then per Worker, bucket, index). App sheet: a **Pemakaian** tab with that Worker's own numbers and a link to the account.
- Tests: `usage.test.ts` (variables, R2 classes, input checks, a full answer summed, partial answers and bad values, missing permission).

## Phase 3: the token vault

- Table `installer_vaults` (migration `installer_00xx_vaults`): `user_id` primary key (`ON DELETE CASCADE` to `users`), `salt`, `iterations`, `data` (`v1:<iv>:<ciphertext>`, size-capped), `version`, `updated_at`. One encrypted blob per member: the list of remembered API-token connections. OAuth tokens are never put in it.
- Browser (`deploy/vault.ts`, tested in `deploy.test.ts`): PBKDF2-SHA-256 from the passphrase and salt, AES-256-GCM with the member id as additional data. The server stores and returns the blob only; it cannot open it.
- `GET/PUT/DELETE /api/vault`: own row only; `PUT` takes the `version` it read and answers 409 when another device wrote since (the page reloads, merges by account, and writes again). RPC methods `installerGetVault` (read), `installerPutVault`, `installerDeleteVault` (write).
- Flow: the accounts page makes the vault with a passphrase (at least 10 characters, with the warning that it cannot be recovered) and moves the tokens remembered in localStorage before the vault into it. The connect form's checkbox is "Pakai juga di perangkat lain", shown only while the vault is open. On another device: sign in, type the passphrase once, every account is connected. Forgotten passphrase: delete the vault, connect tokens again. Changing the passphrase seals it again under a new salt; other devices then ask for the new one.
- The derived key is kept as a non-extractable `CryptoKey` in IndexedDB until logout (decided: cleared at logout, so a shared computer keeps nothing; a member types the passphrase once per sign-in on each device).
- Decided: the vault replaces "remember in localStorage". A token found there from before stays until a vault opens on that device, then moves in.
- Merging: when another device wrote first (409), the page opens what is stored, replays both lists oldest first (the newest token wins each account), and writes again. A token forgotten on one device can come back from a device that still had it; forget it again there. A vault deleted elsewhere turns this tab's tokens into tab-only ones.
- Docs and copy updated: `AGENTS.project.md`, the landing page, the install page, and the admin dashboard no longer say tokens are never stored, but that the installer cannot read them. Backups hold the ciphertext only.
- Tests: `vault.test.ts` (session needed, version check and 409, one member's vault only, refused input), `deploy.test.ts` (sealing and opening, wrong passphrase, another member, merging).

## Wording

- Members see the vault as **token sync** ("Sinkronisasi token", "Pakai juga di perangkat lain", "sandi sinkronisasi"): what they get, not how it is stored. Code and these docs keep "vault". Member pages name the product "Websiap" (the `appName`), never "installer"; admin pages may say installer.

## Log

- 2026-12-06: plan written. Phases 1 and 3 built. Phase 0 finished by introspection; phase 2 built. `bun run check` and `bun run test` pass. Not yet tried in a browser or against a real account.
