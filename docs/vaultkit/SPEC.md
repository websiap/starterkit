# VaultKit Spec

Status: draft 2026-12-14; the web vault (2026-12-25) is approved by the user. Spike results: [SPIKE.md](./SPIKE.md). Steps: [PLAN.md](./PLAN.md).

VaultKit is a password vault for one person or a small team (up to about 20 people), on one Cloudflare Worker built on
the starter. It speaks the Bitwarden protocol, so people use the official Bitwarden apps (browser extension, desktop,
Android, iOS, `bw` CLI) or VaultKit's own web vault at `/app`, which needs no app or extension. The starter's `/app`
and `/admin` also manage accounts, devices, and the deployment.

The protocol follows NodeWarden (`shuaiplus/NodeWarden`, LGPL-3.0) and Vaultwarden. VaultKit is written for the
starter, not copied. Where a file follows NodeWarden closely, its header says so and the file stays LGPL-3.0.

## Goals

- Official Bitwarden clients log in, sync, and edit a personal vault with server URL `https://<host>`, as with
  Vaultwarden. `https://<host>/api/bw` works too.
- Zero knowledge: the server never sees a master password or plaintext vault data. It stores the EncStrings the
  clients send and returns them unchanged.
- The owner opens and manages the whole vault in the browser at `/app` ("Web vault"). Connecting an app is optional.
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
- The official Bitwarden web vault. VaultKit has its own pages in the starter's look ("Web vault"). Changed on
  2026-12-25 from "no web vault at all": the user wants to manage the data from the web, without installing anything.
- YubiKey OTP, Duo, email codes. Postponed: passkey login, login approval between devices, backup to WebDAV or S3,
  fill-assist.
- Argon2id. Accounts use PBKDF2-SHA256 only (see "Management API and pages").
- Push to mobile through Bitwarden's relay. Mobile apps sync when opened. The starter's backup page covers the
  database, and the vault data in it is encrypted already.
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

## Web vault

**Decided 2026-12-25 (user):** VaultKit's own pages at `/app`, in the starter's look. The account password (starter
session) and the master password stay separate: while the session is valid, only the master password is asked.

### Limit of a web vault

The master password and the plaintext never leave the browser, but the page that asks for the master password comes from
the server each time. **Whoever controls the Cloudflare account (or can deploy the Worker) can change that page's code
so that it sends the master password away.** The official apps do not have this weakness: their code comes from an app
store. Someone who does not trust the operator of the deployment should use only the official apps. A malicious browser
extension can read an open vault as well.

### Unlock and lock

- The page asks for the master password. The browser derives the master key with the account's stored KDF parameters (from
  `GET /api/vaultkit/status`), sends only the master-password hash to `POST /api/vaultkit/unlock`, and gets the wrapped
  user key back. So a stolen session alone gets no key to guess against, and wrong guesses are limited to 5 per 15
  minutes per vault. Wrong password: "Master password salah."; limited: "Terlalu banyak percobaan. Coba lagi nanti."
- Argon2id vaults cannot be opened on the web ("Brankas ini memakai Argon2id..."); setup never makes one.
- The user key is held as a non-extractable WebCrypto key. Keys and plaintext live in the page's memory only: never in
  localStorage, sessionStorage, IndexedDB, the URL, logs, or requests. The open item's id is not in the URL either.
- **Kunci** (top bar of every `/app` page), logout (in any tab of this browser), leaving the page, a reload, an ended
  session, and inactivity all lock the vault and drop the keys and plaintext (an unsaved form too; typing counts as activity). Inactivity: 5 minutes by default; the owner
  picks 1, 5, 15, 30, or 60 minutes, kept per browser in localStorage (a preference, not a secret). Time asleep counts.

### Items

- List with search (name, username, website), and filters by type, folder, favourite, and trash; 100 rows, then "Tampilkan
  lebih banyak". The list decrypts names, usernames, and websites only; secrets are decrypted when an item is opened or
  copied. It is fetched again by a button, and on return to the tab after a minute (live updates: stage 4).
- A new item is encrypted with the user key, without a key of its own, which every client reads. An item that has its own
  key keeps it.
- Open an item to view, reveal, and copy its fields. Copied text stays on the clipboard (the browser gives no reliable
  way to clear it later). Website links open only for `http` and `https`.
- Create, edit, and move to trash: login, secure note, card, identity. SSH keys can be viewed, renamed, and moved, and
  their key fields are not editable. Types the web does not know (bank account, passport, driving licence, later ones)
  are listed with their name and can be trashed and restored, but not edited.
- TOTP: the current code with its countdown, from plain base32, `otpauth://totp/...` (algorithm, digits, period), and
  `steam://`. A secret that cannot be read says so.
- Password generator: length 8 to 64 (default 20), upper case, lower case, digits, symbols, without look-alikes; uses
  `crypto.getRandomValues` without modulo bias.
- An item with Bitwarden's "master password re-prompt" asks for the master password again each time it is opened, and has no
  quick copy in the list. Its name and username still show there, as in the official apps.
- Folders: create, rename, delete (its items stay, without a folder). Trash: restore, delete for good (typed as a
  confirmation dialog; only an item that is in the trash).

### What the web can read

Found from the official sources on 2026-12-25 (`bitwarden/sdk-internal`, `bitwarden/android`, `bitwarden/server`):

- **Field by field.** Every field is an EncString of type 2. The current SDK, which Android and the newer clients use,
  always gives an item its own 64-byte `key`, itself an EncString type 2 under the user key; older clients leave it
  out and use the user key. The web reads both and keeps the item's key when it edits.
- **Sealed `data`.** `CipherJsonRequest.data` on Android is the SDK's "blob": the JSON text
  `{"format_version":1,"wrapped_cek":"<EncString>","envelope":"<base64>"}`. The envelope is a COSE_Encrypt0 message
  (AES-256-GCM over padded CBOR) with everything in it, under a one-time key that is wrapped by the item's key, so the
  user key does lead to it. `name` and the other fields are then null. The SDK writes it only when the account's
  *security state version* is 2 or more. That belongs to Bitwarden's second key scheme (COSE user key, signed security
  state), which VaultKit does not offer: it answers `securityState: null`, so clients stay on field by field. The web does
  not decode blobs in stage 1.
- The rule in `cipher-routes.ts` that accepts a null `name` with an *EncString* `data` matches no format in these
  sources. The items Android made on the deploy therefore most likely are field by field with their own key; this is
  confirmed only when the user opens them on the web.
- The `bw` CLI 2026.11.2 gives the items it makes their own key too, and the web opens and edits them (tried 2026-12-25).
- An item the web cannot read (a sealed blob, an unknown EncString type, a wrong key) is **listed as "Item tidak
  terbaca"** with its reason, never hidden. It cannot be edited on the web, so it is never overwritten; it can be put in
  the trash and restored. When only some field fails, the rest is shown and editing is off as well.

### No lost data

- An edit starts from the item's full JSON as the server sent it and re-encrypts only the values that changed. Every
  other field keeps its bytes: passkeys, custom fields, password history, URI match settings, re-prompt, archive date, and
  fields VaultKit does not know. The view names what the form does not show (custom fields, passkeys).
- A changed password goes to the item's password history (last 5) and sets `passwordRevisionDate`, as the official
  clients do. A changed website gets a new `uriChecksum`: clients drop a website without a valid one when the item has its
  own key.
- **Stale saves.** A web write sends the `revisionDate` it read; the server refuses it with 409 when the item's is
  different: "Item ini sudah berubah di tempat lain...". The person keeps the form, and can load the newest version. Each
  save gets a later revision date than the one before. Bitwarden clients send `lastKnownRevisionDate`: a save more than one
  second off is refused with 400, the official server's rule (clients may drop the fraction of a second); a client that
  leaves it out saves as before.

### Pages' protection

- `src/project/head.tsx` adds a Content-Security-Policy `<meta>` to the SPA pages (built app only; Vite's dev server needs
  inline scripts): scripts, connections, and forms only to this origin, no plugins, no `<base>`. Styles allow inline (the
  UI library sets them). Checked on a production build: the pages work, an inline script and a request to another origin
  are blocked. It also sets `referrer: no-referrer`.
- **Needs the starter** (not possible from a project): response headers on the SPA pages. `frame-ancestors 'none'` /
  `X-Frame-Options: DENY` (another site can frame `/app` and trick clicks) does not work from a `<meta>`, and the policy
  should also cover the inline scripts above it. Wanted: a slot such as a filter `spa.headers` in `spaPage` (default:
  no headers).

### Session routes

Cookie session, same Origin, JSON; never a Bearer token in the browser. The vault is the signed-in account's, checked
in `server.ts`; another account's item answers 404, no vault 404, and a disabled vault 403 "Brankas ini dinonaktifkan."
Items use the Bitwarden JSON shape.

| Route | Purpose |
|---|---|
| `POST /api/vaultkit/unlock` | check the master-password hash, answer the wrapped user key |
| `GET /api/vaultkit/vault` | all items and folders, encrypted |
| `POST /api/vaultkit/ciphers`, `PUT/DELETE /api/vaultkit/ciphers/:id` | create, edit, delete for good (from the trash only) |
| `PUT /api/vaultkit/ciphers/:id/trash`, `.../restore` | trash and restore |
| `POST /api/vaultkit/folders`, `PUT/DELETE /api/vaultkit/folders/:id` | folders |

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
| `/app` | member | The vault, and the app's home. Before setup: a checklist (vault on, emergency sheet printed in this browser) and the master password form. Afterwards the vault's content comes first ("Web vault"); an unfinished checklist sits under it. `/app/vault` redirects here. |
| `/app/connect` | member | "Hubungkan aplikasi": server URL, how to set up each Bitwarden app, signed-in app count, the emergency sheet. Optional: not a step of the checklist. |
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
- **Rate limits.** Token endpoint: 5 failures per email+IP per 15 minutes, then 429 until the 15 minutes from the first
  one are over (`main`'s window). A successful login clears the count; `refresh_token` is not counted. One
  address may try at most 50 times in that window over all emails. Web unlock: the
  same per vault, on its own key, so neither locks the other out. Send access: 20
  per IP per minute. TOTP: 5 wrong codes lock two-step for 15 minutes. All through `main`'s `reserveAttemptKeys` and
  `clearAttemptKeys` (`src/features/auth/server.ts`) on its rowless `auth_attempts` table, with keys prefixed
  `vaultkit:`. No table of our own.
- **Secrets at rest.** The TOTP secret is encrypted with `SETTINGS_KEY` (the starter's secret-settings key). The API
  key and recovery code are stored as hashes.
- **Web vault.** See "Limit of a web vault" and "Pages' protection".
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

3. Open: response headers on SPA pages ("Pages' protection").

WebSocket upgrades under a `serverApi` prefix already work (server-manager's agents).

## Compatibility

Target: Bitwarden clients of the last 12 months. Each release records which client versions were tried:

| Client | Result |
|---|---|
| `bw` CLI 2026.11.2 | ✅ local (spike 2026-12-14): login, sync, create, edit, trash, fresh-client decrypt. ✅ local (2026-12-25): opens items and folders made on the web, its own items open and are edited on the web, a stale edit is refused, trash and restore |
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
3. (stage 5) R2 optional, or Workers KV instead: KV needs no payment card, but holds 25 MB per value and 1 GB in total on
   the free plan. Without a binding, attachments and file Sends are refused with a clear message (proposed), or
   required.
4. (stage 4) Notifications in the `Db` object (proposed, catatbareng's pattern), or a separate Durable Object (server-manager's
   relay).
5. Limits per account: items (proposed 10,000), attachment storage (proposed 1 GB), Sends (proposed 100 active).

## Acceptance of the web vault (stage 1)

| Id | Behaviour | Proof |
|---|---|---|
| W-01 | An item made with the web's crypto opens from the Bitwarden API's sync, and one made through the API opens on the web, with and without its own key | test |
| W-02 | An edit keeps unknown fields, passkeys, custom fields, URI match, and re-prompt byte for byte | test |
| W-03 | A stale web save answers 409 and changes nothing; a stale client save answers 400; without `lastKnownRevisionDate` it saves | test |
| W-04 | Another account's item or folder answers 404 on every session route | test |
| W-05 | A disabled vault answers 403; no session 401; a foreign Origin 403 | test |
| W-06 | The sixth wrong login within 15 minutes answers 429; refresh and other addresses keep working | test |
| W-07 | Restore works through both APIs; deleting for good needs the trash on the web | test |
| W-08 | TOTP matches the RFC 6238 vectors, and reads `otpauth://` and `steam://` | test |
| W-09 | Unlock, wrong password, create, edit, copy, TOTP, trash, restore, lock, automatic lock at 360 px and desktop | browser |
| W-10 | An item made on the web opens in the `bw` CLI and the other way round | CLI |
