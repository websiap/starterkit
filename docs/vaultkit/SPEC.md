# VaultKit Spec

Status: draft 2026-12-14, waiting for the user's review. Spike results: [SPIKE.md](./SPIKE.md). Steps: [PLAN.md](./PLAN.md).

VaultKit is a password vault for one person or a small team (up to about 20 people), on one Cloudflare Worker built on
the starter. It speaks the Bitwarden protocol, so people use the official Bitwarden apps (browser extension, desktop,
Android, iOS, `bw` CLI) and VaultKit only serves their data. The starter's `/app` and `/admin` manage accounts,
devices, and the deployment.

The protocol follows NodeWarden (`shuaiplus/NodeWarden`, LGPL-3.0) and Vaultwarden. VaultKit is written for the
starter, not copied. Where a file follows NodeWarden closely, its header says so and the file stays LGPL-3.0.

## Goals

- Official Bitwarden clients log in, sync, and edit a personal vault with server URL `https://<host>`, as with
  Vaultwarden. `https://<host>/api/bw` works too.
- Zero knowledge: the server never sees a master password or plaintext vault data. It stores the EncStrings the
  clients send and returns them unchanged.
- One identity per person. The starter account (email + account password) signs in to `/app`. The vault inside it is
  opened with a separate master password.
- Changes reach a person's other devices within seconds (notifications hub).
- Attachments and Send, stored in R2.
- Two-step login with an authenticator app (TOTP), plus a recovery code.
- An admin can see who has a vault, and can disable or delete it. An admin cannot read it.
- Deploys like every starter project (`bun run deploy`, web installer catalog), with no secret besides the starter's.

## Non-goals (v1)

- Organizations, collections, sharing between people, policies, SSO, SCIM, Emergency Access. Each person has their
  own vault. A team shares by each person keeping their own copy, or through Send.
- A web vault. People read and edit items in the Bitwarden apps. `/app` manages the account only.
- WebAuthn (passkey login or passkey as second step), YubiKey OTP, Duo, email codes.
- Argon2id. Accounts use PBKDF2-SHA256 only (see "Management API and pages").
- Login with device (auth requests), push to mobile through Bitwarden's relay. Mobile apps sync when opened.
- Scheduled backups to WebDAV or S3. The starter's backup page covers the database, and the vault data in it is
  encrypted already.
- More than about 20 active accounts. Every request goes through the one `Db` Durable Object.
- Separate API, identity, or notifications hosts. Everything is one origin.

## People and accounts

| Who | Signs in with | May |
|---|---|---|
| Admin (starter role `admin`) | email + account password at `/login` | everything a member may; `/admin`: list vaults, disable or delete a vault, invite people, settings |
| Member (starter role `member`) | email + account password at `/login` | `/app`: turn their vault on, devices, two-step login, API key, delete their vault |
| Bitwarden client | email + master password (client-side KDF) | the vault API under `/api/bw` |

- The project sets `login: 'email'` (`src/project/config.ts`), so a starter account's email is its vault email. The
  email is the KDF salt: changing it means re-encrypting the vault. The starter never changes an account's login, so
  it stays fixed.
- A vault account belongs to one starter account (`vaultkit_accounts.user_id`, unique, `ON DELETE CASCADE`).
  Deleting the starter account deletes the vault. The `userDeleted` hook removes its R2 objects.
- **Turning the vault on** happens in `/app` (the vault page), signed in. The browser asks for a new master password (twice,
  with a hint about length), derives the keys, and posts only the hash and the wrapped keys to
  `POST /api/vaultkit/setup` (a normal session route). Registering from a Bitwarden client ("Create account") is
  refused: `/api/bw/api/config` reports `disableUserRegistration: true`, and the register endpoints answer 403.
- New people join the starter's way: an admin adds the account, or public signup if the admin turned it on. Nobody
  gets a vault until they turn it on themselves.
- A disabled starter account (`active = 0`) or a disabled vault refuses login and refresh, and its access tokens stop
  working at once: `bearerAccount` already reads the account on every request, so it also checks `disabled_at` and
  `users.active`.
- The master password cannot be recovered. The vault page says so before setup and offers to download an emergency
  sheet (email, server URL, space to write the password by hand).

## Client setup

1. In the Bitwarden app: Self-hosted → Server URL `https://<host>`.
2. Log in with the email and the master password.

The vault page (`/app`) shows the server URL with a copy button, and links for each client.

## Vault API

Clients call `<base>/api/...`, `<base>/identity/...`, `<base>/notifications/...`, with base `https://<host>` (or
`https://<host>/api/bw`). Routes live in `src/features/vaultkit/routes/api/bw/**`. The plugin's `serverApi`
(`prefix: '/api/bw', cors: true`) takes them out of the starter's session, Origin, and JSON checks, and its
`rootPaths` serves them at the root: `identity`, `notifications`, `icons`, `attachments`, `config`, and each
Bitwarden `api/<x>` by name (`accounts`, `ciphers`, `sync`, ..., including ones VaultKit does not serve yet, so they
answer 404 and never the starter's 401, on which a client signs out). The Worker rewrites `/identity/x` to
`/api/bw/identity/x` before routing. Any other `/api` path stays the starter's and needs a session; `/api/version`
stays the starter's (the web installer reads it). A path another plugin uses stays with it; no Bitwarden path
collides today, and a guard test fails if one ever does. Config reports the root as the server URL. Every route except the public ones checks the Bearer token with
`bearerAccount`. Under `serverApi` a route is not protected by default, so a test lists every route under
`/api/bw` and checks that each one outside the public list (config, version, prelogin, token, revocation, recover-2fa,
Send access, attachment download with its token, icons) answers 401 without a token.

| Area | Endpoints (v1) | Notes |
|---|---|---|
| Config | `GET api/config`, `GET config`, `GET api/version` | `environment` reports `<base>/api`, `<base>/identity`, … |
| Identity | `POST identity/accounts/prelogin[/password]`, `POST identity/connect/token` (`password`, `refresh_token`, `client_credentials`), `POST identity/connect/revocation` | Form-urlencoded. OAuth errors `{ error, error_description, ErrorModel }`. Two-step challenge per Bitwarden. Prelogin for an unknown email answers the default KDF parameters, like a real account, so it does not reveal who has a vault. |
| Account | `GET api/accounts/password-hint` (stub), `GET api/accounts/profile`, `PUT api/accounts/profile`, `GET api/accounts/revision-date`, `GET/POST api/accounts/keys`, `POST api/accounts/key-management/user-key-id`, `POST api/accounts/verify-password`, `POST api/accounts/password` (change master password), `POST api/accounts/kdf`, `POST api/accounts/security-stamp`, `POST api/accounts/api-key`, `POST api/accounts/rotate-api-key`, `POST api/accounts/key-management/rotate-user-account-keys` | Password and KDF changes rotate the security stamp: every other device is signed out. `kdf` refuses Argon2id (v1). |
| Sync | `GET api/sync` | profile, folders, ciphers, sends, `domains: null`, `policies: []`, user decryption options |
| Ciphers | `GET/POST api/ciphers`, `POST api/ciphers/create`, `GET/PUT/POST api/ciphers/:id`, `PUT api/ciphers/:id/partial`, `PUT api/ciphers/:id/delete`, `PUT api/ciphers/:id/restore`, `DELETE api/ciphers/:id`, `PUT api/ciphers/move`, `PUT api/ciphers/delete`, `PUT api/ciphers/restore`, `POST api/ciphers/purge`, `POST api/ciphers/import` | Cipher JSON stored whole, minus server-computed fields. Trash kept 30 days. `import` and key rotation export `upload = { maxSize: 32 MB }` (see "Body size"). |
| Folders | `GET/POST api/folders`, `GET/PUT/DELETE api/folders/:id` | |
| Attachments | `POST api/ciphers/:id/attachment/v2`, upload `POST api/ciphers/:id/attachment/:aid`, `GET api/ciphers/:id/attachment/:aid`, `DELETE api/ciphers/:id/attachment/:aid`, download `GET attachments/:cid/:aid?token=` | R2 `vaultkit/<account>/<attachment>`. Signed short-lived download token. Max 100 MB per file (Worker request limit). The upload streams the multipart file part to R2; it never calls `formData()`, which would hold the whole file in the Worker's 128 MB of memory. |
| Send | `GET/POST api/sends`, `POST api/sends/file/v2`, upload, `GET/PUT/DELETE api/sends/:id`, `PUT api/sends/:id/remove-password`, public `POST api/sends/access/:accessId`, `POST api/sends/:id/access/file/:fileId` | Public access needs no token. Rate limited per IP. |
| Devices | `GET api/devices`, `GET api/devices/knowndevice`, `PUT api/devices/identifier/:id/token`, `PUT api/devices/identifier/:id/clear-token`, `POST api/devices/:id/deactivate` | A device row per `deviceIdentifier` sent to the token endpoint. |
| Two-step | `GET api/two-factor`, `POST api/two-factor/get-authenticator`, `PUT api/two-factor/authenticator`, `PUT api/two-factor/disable`, `POST api/two-factor/get-recover`, `POST identity/accounts/recover-2fa` | TOTP (RFC 6238, 30 s, ±1 step, replay refused). Remember-device token for 30 days. |
| Notifications | `GET notifications/hub?access_token=` (WebSocket), `POST notifications/hub/negotiate` | SignalR, JSON and MessagePack protocols. |
| Icons | `GET icons/:domain/icon.png` | Fetches the site's favicon, caches it with the Cache API for 7 days. Private hosts refused, following `origin/usecase/flowkit:src/features/flowkit/apps/ssrf.ts` and its tests (copied, not imported). |

Anything else answers 404 with Bitwarden's `ErrorModel` shape. Clients tolerate it for features VaultKit lacks.
The starter's own 413 and 415 answers (`{ error: 'Konten terlalu besar.' }`) reach these paths too: check how clients
show them, and answer them in `ErrorModel` shape (`serverApi.error` or the route) if they do not.

## Management API and pages

Normal starter routes (cookie session, same Origin, JSON).

**Decided 2026-12-15:** the web UI is for one owner. `/app` and `/admin` are combined (`areas: 'combined'`), the
starter's `home` is disabled: `/` redirects to `/app`, `/admin` opens `/app`, and the users page is left out of the
sidebar (still at `/admin/users`). "Kembali ke situs" is hidden (`siteLink: false`).

| Path | Who | Purpose |
|---|---|---|
| `/app` | member | The vault page, and the app's home. A checklist until done (vault on, emergency sheet printed in this browser, an app signed in). Turn the vault on (master password setup in the browser). Afterwards: item, folder, and signed-in app counts, server URL, client links. `/app/vault` redirects here. |
| `/app/vault/devices` | member | Devices (name, type, last seen), sign one out. |
| `/app/vault/security` | member | Two-step login (QR, confirm code, recovery code), API key for the CLI, delete the vault. Each action asks for the master password; the browser sends its hash. |
| `/admin/vault` | admin | Every vault: email, created, last sync, items, devices, storage used, state. Disable/enable, delete (typed confirmation). |
| `/api/vaultkit/**` | as above | The routes behind those pages, through `database(env).vaultkit*()` RPC methods. |

The master-password crypto in the browser (`src/features/vaultkit/app/crypto.ts`) is PBKDF2-SHA256 with 600,000
iterations, HKDF stretching, AES-256-CBC + HMAC-SHA256 EncStrings (type 2), and an RSA-2048 key pair. It is the same
scheme the spike's `bw` CLI check used. Every action in `/app/vault/security` derives the master-password hash in the
browser with the account's KDF parameters, so v1 keeps every account on PBKDF2: `POST api/accounts/kdf` accepts a
new PBKDF2 iteration count and refuses Argon2id with a 400 `ErrorModel`. Supporting Argon2id later means Argon2 in
the browser (WASM) first. The server only stores the parameters.

## Data

Tables in the plugin's migrations, all prefixed `vaultkit_`. Ids are UUID text, as Bitwarden expects. Times are ISO
8601 text.

| Table | Holds | Backup |
|---|---|---|
| `vaultkit_accounts` | `id`, `user_id` → `users`, `email`, KDF params, server hash of the master-password hash, wrapped user key, RSA key pair, `user_key_id`, `security_stamp`, `revision_date`, `totp_secret` (encrypted with `SETTINGS_KEY`), `recovery_code_hash`, `api_key_hash`, `disabled_at`, `created_at` | rows |
| `vaultkit_ciphers` | `id`, `account_id`, `folder_id`, `data` (client JSON), times, `deleted_at` | rows |
| `vaultkit_folders` | `id`, `account_id`, `name` (EncString), times | rows |
| `vaultkit_attachments` | `id`, `cipher_id`, `account_id`, `file_name` (EncString), `key`, `size`, `r2_key`, `uploaded` | rows (files stay in R2) |
| `vaultkit_sends` | `id`, `account_id`, `access_id`, `data`, `password_hash`, `max_access`, `access_count`, `expires_at`, `deletes_at`, `disabled` | rows |
| `vaultkit_devices` | `id`, `account_id`, `identifier`, `name`, `type`, `push_token`, `last_seen_at` | rows |
| `vaultkit_refresh_tokens` | SHA-256 of the token, `account_id`, `device_id`, `expires_at` | rowless |
| `vaultkit_remember_tokens` | SHA-256 of two-step remember tokens, `device_id`, `expires_at` | rowless |
| `vaultkit_totp_used` | last accepted TOTP step per account (replay check) | rowless |

The `backupNote` client slot tells admins that attachments and Send files live in R2 and are not in the backup file.

## Security

- **Server hash.** PBKDF2-SHA256 at 100,000 iterations (the Workers cap) over the client's hash, with a per-account
  salt. A missing account pays the same cost.
- **Tokens.** Access tokens are HS256 JWTs (claims `sub`, `email`, `name`, `sstamp`, `device`, `premium: true`,
  `amr`), valid 1 hour. The key is HKDF of `AUTH_PEPPER` (info `vaultkit-jwt`). Refresh tokens are random 48 bytes,
  stored as SHA-256, sliding 30 days, at most 1 year. Changing the security stamp invalidates both.
- **Rate limits.** Token endpoint: 5 failures per email+IP per 15 minutes, then 429 for 15 minutes. Send access: 20
  per IP per minute. TOTP: 5 wrong codes lock two-step for 15 minutes. All through `main`'s `reserveAttemptKeys` and
  `clearAttemptKeys` (`src/features/auth/server.ts`) on its rowless `auth_attempts` table, with keys prefixed
  `vaultkit:`. No table of our own.
- **Secrets at rest.** The TOTP secret is encrypted with `SETTINGS_KEY` (the starter's secret-settings key). The API
  key and recovery code are stored as hashes.
- **Logs.** Never log request bodies, tokens, EncStrings, or emails with secrets. Errors log the route and status
  only.
- **CORS.** `Access-Control-Allow-Origin: *` with no credentials (clients send `Authorization`, never cookies).
  Allowed headers include Bitwarden's client headers (`cors.allowHeaders` in `plugin.ts`, NodeWarden's list).
- **Body size.** Import and key rotation may send several MB. Those route files export `upload = { maxSize: 32 MB }`:
  the starter raises the body limit for any route that exports it (`src/index.tsx`) and skips the Content-Type check
  under `serverApi`, so JSON passes. No `main` change; a test proves a 1 MB import is accepted. Others keep 512 KB.
- **Backups.** The starter's dump holds encrypted vault rows, emails, and metadata (counts, dates). Short-lived token
  tables are left out. The backup page already warns that the file is sensitive. Because refresh tokens are left out,
  a restore signs every client out: people log in again with their master password.

## Needs from `main`

Each one has its old behaviour as the default and is made on `main` first (AGENTS.md):

1. Done (PRs #21, #22): `serverApi.rootPaths`, so the server URL can be the root.
2. Done (PR #23): `serverApi.cors` accepts `{ allowHeaders: string[] }` (or reflects the requested headers), so Bitwarden's
   preflight passes. Today: fixed `Content-Type, Authorization, X-Private-Api-Key`.

A larger body limit needs no change: see "Body size".

WebSocket upgrades under a `serverApi` prefix already work (server-manager's agents).

## Compatibility

Target: Bitwarden clients of the last 12 months. Each release records which client versions were tried:

| Client | Result |
|---|---|
| `bw` CLI 2026.11.2 | ✅ local (spike 2026-12-14): login, sync, create, edit, trash, fresh-client decrypt |
| Firefox extension 2026.11.1 | ✅ v0.1.0 and v0.2.x deploys (2026-12-15), at `/api/bw` and at the root: login, create item, sync. Works before the CORS change (Firefox lets an extension with host permission skip CORS). |
| Chrome extension | not tried; preflight passes in tests since v0.3.0 (CORS headers) |
| Android | ✅ v0.2.1 deploy (2026-12-15), server URL at the root: login, sync, create item (v0.2.0 refused it: null `name` with encrypted `data`). Version not recorded yet. |
| Desktop (Windows, macOS, Linux), iOS | not tried |

The server reports version `2026.6.0` and `cipher-key-encryption: false` in `featureStates`. Revisit when a client
requires newer.

## Open decisions

Answer before the step that needs it (PLAN marks which):

1. **Decided 2026-12-14:** `login: 'email'` for starter accounts, and the vault tied 1:1 to a starter account.
2. **Decided 2026-12-14:** vault setup only in `/app`, never from the Bitwarden app's "Create account".
3. R2 optional: without the binding, attachments and file Sends are refused with a clear message (proposed), or
   required.
4. Notifications in the `Db` object (proposed, catatbareng's pattern), or a separate Durable Object (server-manager's
   relay).
5. Limits per account: items (proposed 10,000), attachment storage (proposed 1 GB), Sends (proposed 100 active).
