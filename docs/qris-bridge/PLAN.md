# QRIS Bridge Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- No remote deploy, secret change, real GoBiz login, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `QrisBridgeDb` RPC → thin routes. Crypto runs in routes,
  so Durable Object methods stay synchronous between a check and its write.

## Steps

### 1. Preparation
- [x] Branch `usecase/qris-bridge` from `main`.
- [x] Name the Worker and package `qris-bridge`, `APP_NAME` "QRIS Bridge", class `QrisBridgeDb`.
- [x] Remove the `notes` example (migration `0002_notes` stays, as on the other use-case branches).
- [x] `DATA_KEY` secret (`.dev.vars.example`, `secrets.required`, tests).
- [x] 2026-11-09: merged the starter's settings system (docs/settings/). Decision (user): keep `DATA_KEY` for merchant data. Switching to `SETTINGS_KEY` would make every sealed value unreadable (different key derivation, format, and AAD) and the data is per merchant, not settings. `SETTINGS_KEY` is a third secret, used only by the settings system. The `GOBIZ_APP_VERSION` and `GOBIZ_AUTH_BASE` vars stayed in `wrangler.jsonc` at first.

### 2. Core without network
- [x] Migration `gb_0001_bridge`: `gb_merchants`, `gb_invoices`, `gb_callbacks`, `gb_rate_limits`.
- [x] QRIS: TLV, CRC16, static payload check, dynamic payload (`features/qris/emv.ts`).
- [x] External API with HMAC auth, rate limit, and the kriskris envelope and error codes.
- [x] Dashboard API: merchants CRUD, API key and callback secret shown once, invoice list.
- [x] Tests: `qris`, `external`, `merchants` (reference vectors, auth failures, dedup per outlet, ownership).

### 3. GoBiz connection and polling
- [x] OTP login (SMS code): shapes from AlfinAI/QrisMerchantID (MIT), which documents them from live portal HARs (Sep–Oct 2026).
  Migration `gb_0003_gobiz_otp`; the otp_token is sealed on the server between the two steps, the device id (x-uniqueid) is reused for the
  exchange, 5 attempts per code, 3 codes per 10 minutes. The dashboard offers OTP (default) or email+password.
- [x] Tests: phone normalization, request/exchange shapes, otp_token never sent to the browser, attempts, expiry, rate limit.
- [ ] **OTP not verified live, and not from Cloudflare.** The reference noted the portal held back OTP for server requests;
  QrisMerchantID runs from user machines. If GoBiz refuses it from Cloudflare, set `gobiz.authBase` to `https://portal.gofoodmerchant.co.id` in Admin > Settings,
  then a newer `gobiz.appVersion`; otherwise email+password remains.
- [x] OTP form checked in a browser on an isolated local state (the user's own local data was left untouched), with the two GoBiz
  endpoints stubbed in the page: phone validation, code step (masked phone, timers, resend), GoBiz error shown, connected state with
  the outlet picker. Fixed: a pasted code with spaces was cut by maxLength before the non-digits were removed.
- [x] Migration `gb_0002_gobiz_sessions`; GoBiz client ported from the reference (password login, rotating refresh, outlet list, transactions).
- [x] Dashboard (now one connection for the bridge, see 2026-11-12): log in (password used once, never stored; 5 attempts/min), choose an outlet from the account's list, disconnect.
- [x] Alarm polls every 10 s while a connected outlet has pending invoices (one outlet, 4 pages per run), matches, then expires.
- [x] 401 → one refresh, rotated pair stored compare-and-set; refresh failure marks the session expired; `gobiz_offline` until login again.
- [x] Tests (`tests/gobiz.test.ts`) against a fake portal: login, sealed storage, outlet choice, matching rules, shared outlet, refresh, expiry, transient errors, no polling when idle, stale-poller writes dropped.
- [x] Login form checked in a browser (render only).
- [ ] **Partially verified against the real portal.** The owner has received a real payment (stated 2027-01-01); the live outlet list shape (`hits[].name` is a guess; falls back to the id) remains unverified.

### 4. Callbacks
- [x] Queue in `gb_callbacks`, signed delivery (`sha256=` HMAC of the raw body), no redirects, 10 s timeout.
- [x] Retries 1m/5m/30m/2h/12h with the same `delivery_id`; claim lease so the alarm and an immediate send never double-send.
- [x] Durable Object alarm: expires invoices (queues `invoice.expired`) and sends due callbacks; wakes only when work is due.
- [x] `test.ping` from the dashboard with the result; "Kirim ulang" for a delivery that gave up.
- [x] Tests (`tests/callbacks.test.ts`): signature and field order, failure and retry schedule, lease, expiry via alarm, retry endpoint.
- [x] Checked by hand: `test.ping` from the UI reached a local receiver that verified the signature with Node's own HMAC.

### 5. Dashboard UI
- [x] `/app` home: merchant count, ready count, four setup steps.
- [x] `/admin/merchants`: list with setup progress; new merchant dialog.
- [x] Merchant pages with route tabs (each list keeps its own URL state): Umum (profile, API key, callback secret shown once, test.ping, delete), Outlet & QRIS (live payload check, GoBiz status placeholder), Tagihan, Callback.
- [x] Checked in a browser on a fresh local database: setup, create merchant, API key dialog, callback secret, test.ping, QRIS check (bad CRC refused, valid saved), callback list; console clean. The kriskris guide's bash signing example was accepted by the local server.
- [ ] Invoice list with real rows not seen in a browser yet (needs a connected outlet, step 3).
- [x] QRIS from an image: upload, drag-and-drop, or paste a screenshot into the payload field. Decoded on the device (the browser's
  BarcodeDetector when it reads QR codes, else `jsqr` loaded only on demand, 130 kB); the image is never uploaded. Checked in a browser,
  both decoders: clean PNG, a tilted noisy JPEG photo, a transparent PNG, a non-QRIS QR (refused with a message), an image without a QR.
- [x] Fixed for privacy-hardened Firefox (user's LibreWolf: `privacy.fingerprintingProtection` with `+AllTargets`): canvas readback is
  randomized without an error, so jsQR saw noise. JPEG and PNG are now decoded in JavaScript (`jpeg-js`, `fast-png`, loaded on demand);
  only other formats use a canvas, and a tampered canvas gets its own message. Reproduced and verified with Playwright Firefox and the
  same prefs, in dev and in the production build (where jpeg-js only has a default export): the user's QRIS poster, palette / 1-bit /
  16-bit / gray+alpha / transparent PNGs, a JPEG photo, WebP (message), negatives. `tests/qr-image.test.ts` covers the PNG unpacking.
- [x] `/admin`: QRIS Bridge overview across users (`GET /api/admin/bridge`): merchants ready / total, GoBiz sessions, invoices in the
  last 24 h with the paid sum, failed callbacks, and a "Perlu perhatian" list (expired session, poll error, callbacks that gave up)
  with the owner. Refreshes every 30 s. Tests: `tests/overview.test.ts`. Checked in a browser, empty and with seeded problems.

### 7. Manual invoices and contextual docs
Decided with the user: manual invoices send no callbacks; buyers get the QR and a public pay link; /panduan stays as the
reference; examples in bash, Node.js, and PHP.
- [x] Migration `gb_0004_invoice_source` (`created_via`: api | dashboard). Callbacks only for API invoices.
- [x] Tagihan tab: "Tagihan manual" dialog, source filter, invoice sheet (live status, QR, pay link, download, cancel, API call for it).
- [x] Public pay page `/bayar/:id` (dashboard invoices only, noindex): amount, countdown, QR, steps, save QR; polls every 5 s and
  reloads when the status changes; no QR once not payable. QR PNG rendered on the server (`src/features/gb/qr-png.ts`, uqr + own PNG
  encoder) because canvas output is unreliable in privacy-hardened browsers.
- [x] Contextual docs from one source (`features/guide/snippets.ts`), also used by /panduan: new-key dialog "Coba sekarang" with the
  real key and secret, API key "Cara memakai API", Tagihan "Buat & pantau lewat API" and per-invoice calls, Callback payload and
  verification. Language choice is shared across panels and remembered.
- [x] "Panduan API" link in the app and admin sidebars (new tab) and on the app home.
- [x] Tests: `manual-invoices`, `qr-png` (PNG decodes back to the exact payload). Every snippet ran for real in bash, Node.js 26,
  and PHP 8.3 against a local server: credential check, create and poll until final, one/batch/cancel. Browser: manual invoice →
  sheet with QR → pay page → cancel from the dashboard → pay page switched to "dibatalkan" by itself; docs panels and the new-key
  dialog; language sync.
- [ ] Pay page in the "paid" state not yet checked in a browser by us (the owner has received a real payment, stated 2027-01-01); covered by the same template as the other states.

### 8. Live updates (WebSocket)
- [x] Migration `gb_0005_live_events`: triggers on invoices (insert, status), callbacks (insert, attempts/delivered), and GoBiz
  sessions (status, error, delete) record changes; `src/features/gb/live/server.ts` sends them to hibernatable WebSockets after every write
  (`QrisBridgeDb.done`) and every alarm run, then deletes them. Pings are answered by the runtime (auto-response).
- [x] `GET /api/live` (admin session + same Origin): tag `admin`. `GET /bayar/:id/live`: one manual invoice.
- [x] Client (`features/live/app/live.ts`): one socket per tab, refetches the changed merchant's queries, catches up on connect,
  reconnects with backoff (1 s … 30 s), "Live" badge on the Tagihan tab. Polling stays as the fallback (60 s while live; 5/30 s
  without). Pay page: WebSocket first, 5 s polling while it is down.
- [x] Tests (`tests/live.test.ts`): access rules, per-user and admin delivery, poller and alarm changes, pay page channel, ping.
- [x] Measured in a browser: an API invoice appears in the list in ~370 ms (was up to 30 s), a status change in ~310 ms (was up to
  5 s), the pay page switches in ~400 ms. Production build (vite preview): server restart → badge falls back, then reconnects
  without a page reload.

### 6. Public guide
- [x] `/panduan` (SSR, public): setup, signing, create/read/cancel, rules and errors, callbacks, moving from kriskris. Limits and timers
  come from the code; examples use the serving host; the sample `qr_payload` is a real dynamic QRIS for amount = base + code.
- [x] The page's own bash, Node.js, and PHP examples were copied from the rendered page and run: the bash and Node requests were accepted
  by a local server (signature valid), and both callback verifiers accept a right signature and reject a wrong one.
- [x] Public home and header link to the guide and the dashboard.

## Log

- 2026-11-09: GoID auth host is a var (`GOBIZ_AUTH_BASE`): the reference used api.gobiz.co.id (proven 2026-10-29), QrisMerchantID saw the
  browser portal on portal.gofoodmerchant.co.id from 2026-10-03.

- 2026-11-09: The alarm only moves earlier. Re-setting it on every write would push polling back forever while invoices keep arriving faster than 10 s.

- 2026-11-09: `ListSpec.tieBreaker` added to the starter's list helper (default `id`), because `gb_callbacks` is keyed by `delivery_id`.
- 2026-11-09: Invoices and callbacks are separate routes, not tabs on one page: list state lives in the URL, so two DataTables on one page would share it.

- 2026-11-09: OTP login requested from the start. The reference says the OTP path was held back for
  server requests and its recon notes are missing, so step 3 starts with a probe instead of guessing.
- 2026-11-09: The two portal values are now settings (user's request), section "GoBiz" in Admin > Settings: `gobiz.authBase` (default `https://api.gobiz.co.id`, https only because the login sends credentials there) and `gobiz.appVersion` (default `platform-v3.128.0-a941d748`, letters, digits and `._+-` only so it is a safe header value). The defaults are the values the `vars` had, so nothing changes until an admin edits them. The `vars` block, the `GOBIZ_*` env types, `DEFAULT_AUTH_BASE`, `DEFAULT_APP_VERSION`, and the env-based `gobizConfig` are gone. `gobizConfig(sql)` (`features/gobiz/server.ts`) reads the settings; the three login routes ask the bridge object over RPC (`gobizConfig()`), the poller calls it directly inside the object. `tests/gobiz-settings.test.ts` (8): defaults, save and read back (trailing slash removed), validation, admin only, and that password login, the OTP request, and the poller's token refresh use the saved host and app version.
- 2026-11-12: Renamed the product from GoBiz Bridge to QRIS Bridge (package, Worker, `APP_NAME`, `QrisBridgeDb`, `docs/qris-bridge/`). `gobiz` stays as the provider name (`features/gobiz`, `gb_gobiz_*`, `gobiz_offline`, portal URLs) because other providers are planned.
- 2026-11-12: Single owner (user's decision): `gb_merchants.user_id` and every `userId` parameter are gone (migration `gb_0001` edited in place, no deployed data). Merchant management moved to `/admin` (`/api/admin/merchants/**`, `routes/admin/merchants/**`), so the existing `/api/admin` guard replaces the ownership checks. `/api/live` is admin only (the `user:<id>` tags are gone), GoBiz login/OTP and manual invoice rate limits are per merchant, the overview no longer shows an owner. Starter files touched as little as possible: `/app` stays for non-admin accounts (a notice page, no live socket) and an admin opening `/app` is sent to `/admin` (one line in `index.tsx`); `auth.publicSignup`, the `member` role and Users stay as they are. Component files stayed in `features/*/app/` (Tailwind scans both). 232 tests pass, `tsc` clean, build succeeds.
- 2026-11-12: One connection for the whole bridge (user's decision: a single GoBiz account and outlet). The GoBiz session, OTP challenge, chosen outlet and static QRIS payload are no longer per merchant: `gb_gobiz_sessions` and `gb_gobiz_otp` have one row (`id = 1`), the new `gb_connection` holds `qris_payload`, `outlet_id`, `outlet_name`, and `gb_merchants` lost `qris_payload`, `outlet_id`, `outlet_name` (migrations edited in place, no deployed data). Merchants only have name, API key, callback. API moved from `/api/admin/merchants/:id/gobiz*` to `/api/admin/gobiz*` plus `PUT /api/admin/gobiz/qris`; UI moved from the merchant "Outlet & QRIS" tab to Admin > Koneksi GoBiz (`/admin/connection`, `features/gobiz/admin/Connection.tsx`). An account with one outlet gets it chosen at login. The poller reads one outlet (`pollTargets` returns at most one target), the Free-plan subrequest budget is 29. Live events for the connection carry no merchant (`gb_live_events.merchant_id` is nullable, the message has `gobiz: true`). The overview's attention list reports `session_expired` and `poll_error` for the connection (merchant fields null), and "ready" merchants need the shared connection. Login/OTP rate limits are bridge-wide. 237 tests pass, `tsc` clean, build succeeds.

