# VaultKit Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Spike: [SPIKE.md](./SPIKE.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read `docs/vaultkit/HANDOFF.md`, SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step. Each step ends with commits prefixed `vaultkit:`.
3. Run `bun install && bun run check && bun run test` before continuing. If one fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- `check` and `test` green at the end of the step. `bun run init-project --check` passes.
- New behaviour goes test-first. Write the failing test, watch it fail, then implement.
- Each new protocol shape is checked against NodeWarden (`~/.opensrc/repos/github.com/shuaiplus/NodeWarden/main`)
  before it is written.
- Steps marked **client check** end with a run of the `bw` CLI against local dev (HTTPS proxy, see HANDOFF).
- No push, deploy, secret change, or PR without asking the user.
- No `Co-Authored-By` lines in commits.

## Steps

### 0. Preparation
- [x] Review of NodeWarden against the starter and the `usecase/*` branches.
- [x] Spike: the `bw` CLI against a plugin under `/api/bw` ([SPIKE.md](./SPIKE.md)).
- [x] Write SPEC, PLAN, HANDOFF.
- [x] Review of SPEC and PLAN; findings folded in (see Log).
- [x] User confirms open decisions 1–2 (SPEC "Open decisions").
- [x] Preview release `vaultkit/v0.1.0` (the spike as it is) so deploy and the web installer can be tried.

### 1. Real clients without CORS (go/no-go)
The biggest unknown (SPIKE finding 4) does not depend on the `main` change, so it comes first.
- [ ] Deploy a test Worker (user's account, user's go-ahead) or run a tunnel. Record which.
- [ ] One desktop client, Android and/or iOS: server URL with `/api/bw`, log in, create, edit, sync on a second
  device. Record versions and results in SPEC "Compatibility".
- [x] Decide go/no-go with the user: **go** (2026-12-15). Desktop and iOS are tried along the way.

### 1b. Server URL at the root
- [x] `serverApi.rootPaths` on `main` (PR #21, merged 2026-12-15).
- [x] Two-segment `rootPaths` on `main` (PR #22, merged 2026-12-15): claiming all of `api` broke the shared
  `tests/authz.test.ts`.
- [x] VaultKit claims `identity`, `notifications`, `icons`, `attachments`, `config`, and Bitwarden's `api/<x>` by
  name; config reports the root; tests sign in and sync at the root; guard test for every vault route.
- [x] Release `vaultkit/v0.2.0`.
- [x] Redeploy, and log in from the extension and Android with server URL `https://<host>` (v0.2.1: Android creates
  items too).

### 2. CORS change on `main`, then the browser extension
On a `feat/server-api-cors-headers` branch from `main`, with the starter's own tests. PR to `main` waits for the user.
- [x] `serverApi.cors` takes `{ allowHeaders }` (default unchanged). Tests in `tests/` with a synthetic plugin.
  `docs/plugins/SPEC.md` updated (PR #23).
- [x] `check-branches` green, PR merged (2026-12-15), merged into `usecase/vaultkit` by Actions. `.fails` dropped;
  `cors.allowHeaders` in `plugin.ts`; the preflight test covers `/api/bw` and root paths. Released `vaultkit/v0.3.0`.
- [ ] Chrome or Firefox extension on the test Worker: log in, create, edit, sync. Record in SPEC "Compatibility".

### 3. Accounts tied to the starter
Decisions 1–2 (SPEC). Each sub-step is one or more `vaultkit:` commits, test-first, `check` and `test` green.

**3.1 Email login and the link column.**
- [x] `src/project/config.ts`: `login: 'email'`; `disabled: ['notes', 'mcp']` (user, 2026-12-15). Shared tests
  still pass (`src/project/testing.ts` gives them email accounts).
- [x] Migration `vaultkit_0003_accounts` (`after: ['auth']`): `users.email` (`TEXT COLLATE NOCASE`, unique index),
  as ulaslink does; `vaultkit_accounts.user_id` (`REFERENCES users(id) ON DELETE CASCADE`, unique where not null)
  and `disabled_at`. SQLite cannot add a NOT NULL reference to filled rows, so `user_id` stays nullable: a vault
  without one cannot log in.
- [x] Upgrade of spike data, in the same migration: link a vault to the starter account whose email equals the
  vault's. If none matches and there is exactly one unlinked vault and exactly one admin without an email, give that
  admin the vault's email and link them (the deploy at `vaultkit.websiap-dev.workers.dev`: the admin then signs in
  to `/login` with that email and their current account password). Test both cases and the no-match case.

**3.2 Vault setup through the starter.**
- [x] RPC `vaultkitSetup(userId, input)` (write): one vault per account; the email comes from `users.email`, never
  from the body; refused while the account has none. Same checks as the spike's register (`parseKdf`, EncStrings,
  public key), PBKDF2 only (SPEC).
- [x] `POST /api/vaultkit/setup` (session, JSON) and `GET /api/vaultkit/status` (exists, email, item and folder counts,
  created, last change; the page builds the server URL). No sync time is stored yet.
- [x] Both register endpoints under `/api/bw` answer 403 `ErrorModel`. `scripts/register.ts`
  stayed as the source of 3.5 and was removed there. The tests'
  `register()` helper signs a starter account in (`bootstrapAdmin`/`accountSession`) and calls the setup route.

**3.3 Who may log in.**
- [x] Token (password and refresh) and `bearerAccount` refuse a vault without `user_id`, with `disabled_at`, or whose
  starter account is inactive (`users.active = 0`). Tests for each, including an access token issued before.

**3.4 Account deletion.**
- [x] Deleting the starter account removes the vault, its ciphers, folders, and refresh tokens (cascade). Test it.
  A `userDeleted` hook comes with R2 (step 6).

**3.5 Browser crypto.**
- [x] `src/features/vaultkit/app/crypto.ts` (browser code, WebCrypto only): from a master password and email,
  PBKDF2-SHA256 600,000 → master key; master-password hash (PBKDF2 1 round); HKDF stretch; new user key wrapped as
  EncString type 2; RSA-2048 pair, private key wrapped. From `scripts/register.ts`.
- [x] Tests in workerd: a vault made by the module through `/api/vaultkit/setup` signs in at the token endpoint, and
  the module unwraps the returned `Key` and private key with the same password (a wrong password fails the MAC).

**3.6 `/app/vault` page.**
- [x] `client.ts`: nav entry "Brankas" in `/app`. Page, before setup: what the master password is, that nobody can
  recover it, password twice (at least 12 characters, a strength hint), a checkbox "Saya mengerti", then setup with a
  progress note (PBKDF2 takes a moment). Offer the emergency sheet (a printable page: email, server URL, a blank line
  for the password).
- [x] After setup: server URL `https://<host>` with a copy button, how to set up each Bitwarden app, counts, and
  last change.
- [x] **Client check** (local): the admin turns the vault on in `/app/vault`; the `bw` CLI 2026.11.2 logs in at the
  root URL, creates and reads an item.
- [ ] **Client check** (deploy, after 3.7): Firefox extension, Android, Chrome.

**3.7 Release.**
- [ ] SPEC (People and accounts, Data), HANDOFF, `AGENTS.project.md` updated. Release `vaultkit/v0.4.0` with the
  user's go-ahead; the user upgrades the deploy and signs in to `/login` by email.

## Stages from 2026-12-25

The user set this order (web vault first). The open work of the earlier steps 4 to 9 is spread over it; nothing was dropped.
Steps 1 to 3 above keep their numbers, and their open client checks still stand.

### Stage 1. Daily use on the web
SPEC "Web vault". Plugin `src/features/vaultkit/`.
- [x] Find out what Android's `data` field holds (SPEC "What the web can read").
- [x] Server: session routes under `/api/vaultkit/**`, stale-save check (web and `lastKnownRevisionDate`), restore in both
  APIs, delete for good from the trash only.
- [x] Token endpoint and unlock rate limits (`reserveAttemptKeys`, keys `vaultkit:`).
- [x] Browser: item crypto (own key or user key), edits that keep unknown fields, TOTP, password generator.
- [x] Browser: unlock, lock, automatic lock; list, search, filters, view, forms, folders, trash.
- [x] `/app/connect`; checklist without "connect an app"; texts that said only the apps can read the vault.
- [x] CSP `<meta>` in `src/project/head.tsx` (replaced by the headers below).
- [x] Response headers for SPA pages (`frame-ancestors`, `X-Frame-Options`), SPEC "Pages' protection": `src/project/filters.ts`, the
  starter's filter `spa.headers`. Proven on a production build.

Exit: the owner manages the vault at `/app` without a Bitwarden app. Tests: W-01 to W-08. Browser: W-09. **Client
check**: W-10.

### Stage 2. Import, export, change the master password, complete the API
- [x] Web: import Bitwarden JSON and CSV and Chrome CSV; export; change the master password.
- [x] Ciphers API: partial, bulk move/delete/restore, purge, 30-day trash cleanup (on write, unlock, and login).
- [x] Import (`api/ciphers/import`) exporting `upload` (24 MB counts); a test sends a 1 MB JSON import.
  Folders and items in one write.
- [x] Account: profile update, keys, verify password, change master password, KDF change (PBKDF2 only, Argon2id
  refused), security stamp, key rotation (same `upload` limit). Each password-type change rotates the stamp.
- [x] Prelogin for an unknown email answers the default KDF parameters (test).
- [x] 413/415 from the starter under `/api/bw`: check how the CLI shows them; answer in `ErrorModel` shape if needed.
- [x] Limits per account (open decision 5): 10,000 items.
- [x] Contract tests per endpoint. **Client check** (`bw import`, `bw export`, password change then re-login, key rotation). Only the CLI was tried;
  a rotation or password change started in an official app was not.
- [x] Compatibility tests (no shared Bitwarden conformance suite exists; see Log 2026-12-15). Written by us in Vitest:
  - request shapes from the official clients' models (`bitwarden/android` `network/.../model/*JsonRequest.kt`,
    `bitwarden/clients` request classes), one fixture per client, the sealed `data` blob included;
  - the cases NodeWarden's `scripts/vault-compatibility.test.ts` found (revision dates in whole seconds and stale
    `lastKnownRevisionDate` (done in stage 1), blank passkey metadata, login aliases on sync, bulk ops only on owned
    items, concurrent saves, no resurrection after delete, linked field IDs on import), with the idea credited, not the
    code copied;
  - a `bw` CLI run (HTTPS proxy) for the end-to-end path: done by hand on 2026-12-26, not kept as a script.

### Stage 3. Two-step login and devices
TOTP only.
- [ ] TOTP: setup endpoints, challenge in the token endpoint, replay check, remember-device token, recovery code. Its
  rate limit (SPEC "Security").
- [ ] `vaultkit_devices` from the token endpoint (`deviceIdentifier`, `deviceName`, `deviceType`). Device list,
  sign out one, push-token endpoints stored for later. Refresh tokens bound to a device; signing it out drops them.
- [ ] `/app/vault/security`, `/app/vault/devices`. **Client check**: `bw login` with a code.

### Stage 4. Real-time sync
Needs open decision 4.
- [ ] Notifications hub: WebSocket under `/api/bw/notifications/hub`, token in `access_token`, SignalR handshake,
  JSON and MessagePack, ping. Messages for cipher, folder, send, and account changes, sent from `afterWrite`. The web
  vault refreshes too.
- [ ] **Client check** with two clients: an edit on one shows on the other without a manual sync.

### Stage 5. Attachments and Send
Needs open decision 3. Option: Workers KV instead of R2 (no payment card; 25 MB per value, 1 GB in total on the free plan).
- [ ] Storage binding (optional per decision), `src/project/env.d.ts`, `wrangler.jsonc`.
- [ ] Attachments v2 flow: create, upload (streamed to R2, no `formData()`), download with signed token, delete.
  Size limits. `userDeleted` and vault deletion remove the stored objects. `backupNote` client slot.
- [ ] Send: text and file, password, max access, expiry and deletion date, public access routes, rate limit (SPEC).
- [ ] **Client check**: `bw create attachment`, `bw send`.

### Stage 6. Admin and operations
- [ ] `/admin/vault`: list, disable/enable, delete with typed confirmation. `adminAccess`-aware.
- [ ] Icons endpoint with cache and private-host refusal, following flowkit's `ssrf.ts` and its tests.
- [ ] `src/project/installer.json` title and Indonesian description. README section for the project (client setup,
  limits, storage, backups).
- [ ] Full **client check** on the deployed test Worker with every client from step 2.

### Later
- API key (`client_credentials` grant) for the CLI, rotate it; **client check** `bw login --apikey`.
- Equivalent domains. PWA and offline use.
- Postponed: passkey login, login approval between devices, WebDAV/S3 backup, fill-assist.
- Not planned: organizations, SSO.

### Last. Release (only with the user's go-ahead)
- [x] `vaultkit/v0.5.0`: stage 1, the web vault (user, 2026-12-25).
- [x] `vaultkit/v0.6.0`: stage 2, import, export, change of the master password, the rest of the API (user, 2026-12-26).
- [ ] Tag the next version (the next minor after `vaultkit/v0.6.0`) per AGENTS.md "Releasing a project".

## Log

- 2026-12-26: Release `vaultkit/v0.6.0` approved (user): stage 2.
- 2026-12-26: Stage 2 built. Choices made on the way, all in SPEC: every web write of encrypted data names the vault's stamp (a page that opened
  the vault before a key rotation would otherwise save items nobody can open); duplicates compare everything a person sees, not name and
  user name; the trash is cleaned on writes, unlocks, and logins instead of by an alarm; `rotate-user-keys` (no proof of the password) is
  not served. Found with the CLI: Bitwarden's own CSV export writes `https://x/?a=1,2` in a way its own import splits in two; ours does not.
- 2026-12-25: Release `vaultkit/v0.5.0` approved (user): the web vault.
- 2026-12-25: Stage 1 built and tried locally: browser at 360 px and 1280 px (W-09), `bw` CLI both ways (W-10), and the
  page policy on a production build. Not proven: items made by the Android app on the user's deploy, and a real sealed
  blob. The tests for the server rules were written before the code, but a crash of the machine cut off the run that should
  have shown them failing.
- 2026-12-25: Web vault approved (user): SPEC's non-goal "a web vault" is reversed, and the open steps are regrouped into
  stages 1 to 6. The sealed `data` format was read from the official sources: it needs an account key scheme VaultKit does
  not offer, so the "likely cause" noted on 2026-12-15 (null `name` with an EncString `data`) matches no known format.
  v0.2.1 also accepted wrapped, PascalCase, and string-typed ciphers; which of these fixed Android is not known.
- 2026-12-14: Spike committed (`8a8bf3a`). The `bw` CLI works through `https://<host>/api/bw`. `bun run dev` hides
  CORS problems because Vite answers `OPTIONS` itself: check preflights in tests or on a deploy.
- 2026-12-15: Step 3 decisions (user): the deploy's vault email becomes the admin's login email; `notes` and `mcp`
  are disabled. Steps 3.1–3.6 done; `bw` CLI checked locally against a vault made in `/app/vault`.
- 2026-12-15: Go (user). CORS on `main` (PR #23) merged; `vaultkit/v0.3.0` allows Bitwarden's client headers.
  Chrome still to be tried on the deploy.
- 2026-12-15: v0.2.1 deployed: Android creates items; the null-`name`/`data` fix was the cause.
- 2026-12-15: No generic Bitwarden conformance suite exists. Vaultwarden's Playwright tests drive the web vault
  (which VaultKit does not have); NodeWarden's tests use its own storage; rwarden tests a client against a live
  account. Compatibility is tested from the official clients' request models and real clients (PLAN step 4).
  `bitwarden/android` sends `name` as nullable plus an encrypted `data` field: a cipher with null `name` and an
  EncString `data` is now accepted (likely cause of the Android "Item tidak valid").
- 2026-12-15: v0.2.0 deployed: Firefox extension and Android log in and sync at the root URL. Creating an item on
  Android answered "Item tidak valid" (browser works). No logs on the Worker, so the cause is unconfirmed: the cipher
  routes now accept the shapes NodeWarden notes (`cipher`/`Cipher` wrapper, PascalCase fields, type as a string) and
  the error names the field (never its value), so the Android app itself shows the reason if it still fails.
- 2026-12-15: Server URL moves to the root (user's request): `serverApi.rootPaths` added on `main` (PR #21). This
  replaces the decision below to keep `/api/bw`; `/api/bw` still works.
- 2026-12-15: v0.1.0 deployed by the user. Firefox extension and Android log in and sync through `/api/bw`. The
  user finds the `/api/bw` suffix awkward compared with other servers: serving at the root is being reconsidered.
- 2026-12-15: Server URL stays `https://<host>/api/bw`, decided with the user. Serving at the root (as Vaultwarden
  does by default) would need `main` to let a plugin own `/identity`, `/notifications`, and many `/api/*` prefixes, or
  a second domain. Revisit only if a client refuses a server URL with a path (PLAN step 1).
- 2026-12-14: Open decisions 1–2 accepted. Preview release `vaultkit/v0.1.0` of the spike, for trying deploy and
  the web installer; `src/project/installer.json` says it is a test version.
- 2026-12-14: Review of SPEC/PLAN. No `main` change for body size (`upload = { maxSize }` already raises the limit
  under `serverApi`). Rate limits reuse `auth_attempts`, so no `vaultkit_attempts`. v1 is PBKDF2 only: the browser
  crypto in `/app` cannot derive Argon2id, so `api/accounts/kdf` refuses it. Disabled accounts lose access at once.
  Real clients without CORS (desktop, mobile) moved before the `main` change.
- 2026-12-14: The JWT key is derived from `AUTH_PEPPER` (HKDF, info `vaultkit-jwt`) instead of adding a secret.
  Rotating `AUTH_PEPPER` signs every client out.
