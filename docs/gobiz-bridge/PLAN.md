# GoBiz Bridge Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- No remote deploy, secret change, real GoBiz login, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `GobizBridgeDb` RPC → thin routes. Crypto runs in routes,
  so Durable Object methods stay synchronous between a check and its write.

## Steps

### 1. Preparation
- [x] Branch `usecase/gobiz-bridge` from `main`.
- [x] Name the Worker and package `gobiz-bridge`, `APP_NAME` "GoBiz Bridge", class `GobizBridgeDb`.
- [x] Remove the `notes` example (migration `0002_notes` stays, as on the other use-case branches).
- [x] `DATA_KEY` secret (`.dev.vars.example`, `secrets.required`, tests).

### 2. Core without network
- [x] Migration `gb_0001_bridge`: `gb_merchants`, `gb_invoices`, `gb_callbacks`, `gb_rate_limits`.
- [x] QRIS: TLV, CRC16, static payload check, dynamic payload (`features/qris/emv.ts`).
- [x] External API with HMAC auth, rate limit, and the kriskris envelope and error codes.
- [x] Dashboard API: merchants CRUD, API key and callback secret shown once, invoice list.
- [x] Tests: `qris`, `external`, `merchants` (reference vectors, auth failures, dedup per outlet, ownership).

### 3. GoBiz connection and polling
- [ ] Capture the portal's OTP login (HAR) and probe it from the Worker; decide OTP vs password-only.
- [ ] GoBiz client: login, rotating refresh, outlet discovery; sessions sealed per merchant.
- [ ] Durable Object alarm: poll while invoices are pending, match, expire.
- [ ] `gobiz_offline` when the session is dead.

### 4. Callbacks
- [ ] Queue, signed delivery, retries 1m/5m/30m/2h/12h, `test.ping` from the dashboard.

### 5. Dashboard UI
- [ ] `/app/merchants`: list, tabs Umum (keys, callback), GoBiz, QRIS; invoice monitor.
- [ ] `/admin`: overview across users.

### 6. Public guide
- [ ] `/panduan` for this instance (API, callback, examples with this host).

## Log

- 2026-11-09: OTP login requested from the start. The reference says the OTP path was held back for
  server requests and its recon notes are missing, so step 3 starts with a probe instead of guessing.
