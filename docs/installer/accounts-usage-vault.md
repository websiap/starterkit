# Accounts page, resource usage, and the token vault

Plan, agreed in chat on 2026-12-06. Three pieces; each phase ships on its own. Status: phase 0 partly done, phases 1 and 3 built (not yet tried in a browser), phase 2 next.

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

Still open: the Workers, Workers AI, and Vectorize dataset and field names (not on the docs pages), and the GraphQL answer with an OAuth token. Introspection needs a token: run a schema-only introspection of the `account` type with a token that has Account Analytics read (no account data is read), and write the result here.

## Phase 1: the accounts page

- Built: `/app/akun` (`app/AccountsPage.tsx`, nav entry "Akun Cloudflare"): the vault panel, then every account the member has, from installation records (server) joined with the tokens in this browser. Per account: token badge, how it was added, permissions, the apps on it, replace, forget, and put in or take out of the vault.
- Phase 2 adds a short usage line per account and `/app/akun?id=<accountId>` for one account's usage.
- `AccountsSheet` is gone; `AccountsStrip` is a link. `/app?akun=1` redirects (old links and the OAuth return keep working).
- Stays: `AccountBar` and `NeedsToken` in the app sheet.

## Phase 2: usage

- Permission: `analytics` in `Can`, probed in `inspectToken` (a minimal GraphQL query for the account), added to `apiTokenLink()` and `SCOPES` (phase 0 names). Without it the usage section shows the connect panel, like Vectorize.
- `POST /api/accounts/usage` `{ accountId, range }`, with the member's token as a bearer (pattern of `uninstall.ts`), rate-limited: the server builds a fixed query (no query text from the page), so the relay keeps its method-and-path rules and gets **no** GraphQL rule. `accountId` must be 32 hex; Worker names for the per-app breakdown come from the member's installation records. The answer is parsed field by field (GraphQL answers 200 with `errors`).
- Ranges: today, 7 days, this month (R2 and Workers AI quotas are monthly, Workers requests daily), within what phase 0 found.
- Shown against the Workers Free allowance as a reference (a constant with its source link and the date checked), labelled as such: the API gives usage, not billing, and a Paid account has other included amounts.
- Account page: totals per product, then per Worker. App sheet: a **Pemakaian** tab with that Worker's own numbers (Workers, Durable Objects, its R2 buckets and Vectorize indexes) and a link to the account. Account-wide numbers (Workers AI) are only on the account page.
- Tests: query builder, input checks, a member asking about an account none of their apps use (allowed: the token decides), parsing a fake answer with and without `errors`.

## Phase 3: the token vault

- Table `installer_vaults` (migration `installer_00xx_vaults`): `user_id` primary key (`ON DELETE CASCADE` to `users`), `salt`, `iterations`, `data` (`v1:<iv>:<ciphertext>`, size-capped), `version`, `updated_at`. One encrypted blob per member: the list of remembered API-token connections. OAuth tokens are never put in it.
- Browser (`deploy/vault.ts`, tested in `deploy.test.ts`): PBKDF2-SHA-256 from the passphrase and salt, AES-256-GCM with the member id as additional data. The server stores and returns the blob only; it cannot open it.
- `GET/PUT/DELETE /api/vault`: own row only; `PUT` takes the `version` it read and answers 409 when another device wrote since (the page reloads, merges by account, and writes again). RPC methods `installerGetVault` (read), `installerPutVault`, `installerDeleteVault` (write).
- Flow: the accounts page makes the vault with a passphrase (at least 10 characters, with the warning that it cannot be recovered) and moves the tokens remembered in localStorage before the vault into it. The connect form's checkbox is "Simpan di brankas", shown only while the vault is open. On another device: sign in, type the passphrase once, every account is connected. Forgotten passphrase: delete the vault, connect tokens again. Changing the passphrase seals it again under a new salt; other devices then ask for the new one.
- The derived key is kept as a non-extractable `CryptoKey` in IndexedDB until logout (decided: cleared at logout, so a shared computer keeps nothing; a member types the passphrase once per sign-in on each device).
- Decided: the vault replaces "remember in localStorage". A token found there from before stays until a vault opens on that device, then moves in.
- Merging: when another device wrote first (409), the page opens what is stored, replays both lists oldest first (the newest token wins each account), and writes again. A token forgotten on one device can come back from a device that still had it; forget it again there. A vault deleted elsewhere turns this tab's tokens into tab-only ones.
- Docs and copy updated: `AGENTS.project.md`, the landing page, the install page, and the admin dashboard no longer say tokens are never stored, but that the installer cannot read them. Backups hold the ciphertext only.
- Tests: `vault.test.ts` (session needed, version check and 409, one member's vault only, refused input), `deploy.test.ts` (sealing and opening, wrong passphrase, another member, merging).

## Log

- 2026-12-06: plan written. Phase 0 partly done (see above). Phases 1 and 3 built; `bun run check` and `bun run test` pass. Not yet tried in a browser.
