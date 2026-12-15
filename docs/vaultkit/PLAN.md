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
Needs open decisions 1–2.
- [ ] `src/project/config.ts`: `login: 'email'`, disable `notes` (and `mcp` unless tools are wanted). Shared tests
  still pass (project `testing.ts` if helpers need it).
- [ ] Migration: `user_id` (unique, `REFERENCES users ON DELETE CASCADE`), `disabled_at`. The spike's
  first-account rule and the register endpoints are removed. `/api/bw` registration answers 403.
- [ ] `POST /api/vaultkit/setup` (session): one vault per starter account, email taken from the account.
- [ ] Login and refresh refuse disabled starter accounts and disabled vaults; `bearerAccount` refuses their access
  tokens at once (checks `disabled_at` and `users.active`).
- [ ] Route-protection test: every route under `/api/bw` outside SPEC's public list answers 401 without a token.
- [ ] `userDeleted` hook (no R2 yet: a no-op with a test that the vault rows are gone).
- [ ] Browser crypto `app/crypto.ts` (from `scripts/register.ts`) with tests against known vectors (a vault made by
  the module opens in the `bw` CLI).
- [ ] `/app/vault` page: explanation, master password twice, emergency sheet, then the status view (server URL with
  a copy button). **Client check.**

### 4. Complete vault API
- [ ] Ciphers: partial, trash/restore, bulk move/delete/restore, purge, 30-day trash cleanup (alarm or on write).
- [ ] Import (`api/ciphers/import`) exporting `upload = { maxSize: 32 MB }`; a test sends a 1 MB JSON import.
  Folders and items in one write.
- [ ] Account: profile update, keys, verify password, change master password, KDF change (PBKDF2 only, Argon2id
  refused), security stamp, key rotation (same `upload` limit). Each password-type change rotates the stamp.
- [ ] Prelogin for an unknown email answers the default KDF parameters (test).
- [ ] 413/415 from the starter under `/api/bw`: check how the CLI shows them; answer in `ErrorModel` shape if needed.
- [ ] Limits per account (open decision 5).
- [ ] Contract tests per endpoint. **Client check** (`bw import`, `bw edit`, password change then re-login).
- [ ] Compatibility tests (no shared Bitwarden conformance suite exists; see Log 2026-12-15). Written by us in Vitest:
  - request shapes from the official clients' models (`bitwarden/android` `network/.../model/*JsonRequest.kt`,
    `bitwarden/clients` request classes), one fixture per client;
  - the cases NodeWarden's `scripts/vault-compatibility.test.ts` found (revision dates in whole seconds and stale
    `lastKnownRevisionDate`, blank passkey metadata, login aliases on sync, bulk ops only on owned items, concurrent
    saves, no resurrection after delete, linked field IDs on import), with the idea credited, not the code copied;
  - a scripted `bw` CLI run against local dev (HTTPS proxy) for the end-to-end path.

### 5. Devices and notifications
Needs open decision 4.
- [ ] `vaultkit_devices` from the token endpoint (`deviceIdentifier`, `deviceName`, `deviceType`). Device list,
  sign out one, push-token endpoints stored for later.
- [ ] Refresh tokens bound to a device; signing a device out drops its tokens.
- [ ] Notifications hub: WebSocket under `/api/bw/notifications/hub`, token in `access_token`, SignalR handshake,
  JSON and MessagePack, ping. Messages for cipher, folder, send, and account changes, sent from `afterWrite`.
- [ ] `/app/vault/devices`. **Client check** with two clients: an edit on one shows on the other without a manual sync.

### 6. Attachments and Send
Needs open decision 3.
- [ ] R2 binding (optional per decision), `src/project/env.d.ts`, `wrangler.jsonc`.
- [ ] Attachments v2 flow: create, upload (streamed to R2, no `formData()`), download with signed token, delete.
  Size limits. `userDeleted` and vault
  deletion remove R2 objects. `backupNote` client slot.
- [ ] Send: text and file, password, max access, expiry and deletion date, public access routes, rate limit.
- [ ] **Client check**: `bw create attachment`, `bw send`.

### 7. Two-step login, API key, rate limits
- [ ] Login, Send-access, and TOTP rate limits (SPEC "Security") with `main`'s `reserveAttemptKeys` on
  `auth_attempts`, keys prefixed `vaultkit:`.
- [ ] TOTP: setup endpoints, challenge in the token endpoint, replay check, remember-device token, recovery code.
- [ ] API key (`client_credentials` grant) for the CLI. Rotate.
- [ ] `/app/vault/security`. **Client check**: `bw login` with a code, `bw login --apikey`.

### 8. Admin and operations
- [ ] `/admin/vault`: list, disable/enable, delete with typed confirmation. `adminAccess`-aware.
- [ ] Icons endpoint with cache and private-host refusal, following flowkit's `ssrf.ts` and its tests.
- [ ] `src/project/installer.json` title and Indonesian description. README section for the project (client setup,
  limits, R2, backups).
- [ ] Full **client check** on the deployed test Worker with every client from step 2.

### 9. Release (only with the user's go-ahead)
- [ ] Tag the first complete version (next minor after the preview, e.g. `vaultkit/v0.2.0`) per AGENTS.md "Releasing a project branch".

## Log

- 2026-12-14: Spike committed (`8a8bf3a`). The `bw` CLI works through `https://<host>/api/bw`. `bun run dev` hides
  CORS problems because Vite answers `OPTIONS` itself: check preflights in tests or on a deploy.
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
