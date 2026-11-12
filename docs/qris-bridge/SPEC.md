# QRIS Bridge Spec

A self-hosted rebuild of the kriskris.id payment bridge on this starter. Reference implementation: the
`gobiz-bridge` project (one-file Worker + D1 + cron). The public contract follows the kriskris guide
(https://kriskris.id/panduan) so an existing kriskris integration only changes its base URL and keys.

The bridge only records payments. Money goes straight from the payer into the merchant's own GoBiz
(GoPay Merchant) outlet. The bridge creates invoices, watches the outlet's transactions, matches payments
by exact amount, and notifies the merchant's server.

Unofficial: not affiliated with Gojek, GoTo, GoPay, or kriskris.id. It talks to the GoBiz merchant portal
the way the web dashboard does. That is a grey area under GoBiz's terms; the bridge can stop working if
the portal changes.

How it works inside, with diagrams: [ARCHITECTURE.md](ARCHITECTURE.md).

## Model

- The bridge has a single owner: an **admin** account manages every **merchant** from `/admin`. Merchants do not belong to a user
  (no `user_id`); other accounts (`member`) have no access to them. A merchant is one website or shop.
  New providers besides GoBiz are expected later, so a merchant belongs to the bridge, not to an account.
- **Merchant**: name, active flag, API key pair, callback URL and secret. It only issues invoices.
- **Connection**: one for the whole bridge, shared by every merchant: the GoBiz login (`gb_gobiz_sessions`), the chosen
  GoBiz outlet (`outlet_id`, `outlet_name`) and the outlet's static QRIS payload (`gb_connection`). Managed in
  Admin > Koneksi GoBiz. An account with one outlet gets it chosen at login.
- **Invoice**: belongs to one merchant and records the outlet it was created for (`outlet_id`).
- **Callback**: one row per delivery (`delivery_id`), kept for retries.

Uniqueness of pending totals is bridge-wide (there is one outlet), not per merchant: an incoming payment carries
only its amount, so all merchants share the same pool of totals.

## External API (kriskris-compatible)

Base path `/api/v1/external`. Exempt from the dashboard's session, Origin, and JSON rules
(`src/index.tsx`); every request is signed instead.

| Request | Result |
|---|---|
| `POST /invoices` `{amount, label?}` | 201 invoice |
| `GET /invoices/:id` | invoice |
| `GET /invoices/status?ids=a,b` (≤ 50) | array in the order of `ids`; unknown or foreign ids are `{id, found: false}` |
| `POST /invoices/:id/cancel` | invoice; only `pending` changes to `cancelled` |

Headers: `X-API-Key`, `X-Kriskris-Timestamp` (RFC 3339, within ±5 minutes), `X-Kriskris-Signature:
v1=<hex>` = HMAC-SHA256 with the API secret over five lines joined by `\n`: timestamp, METHOD, path, raw
query (empty line when none), hex(sha256(raw body)).

Invoice: `{id, status, amount, base_amount, unique_code, label, qr_payload, expires_at, paid_at}`.
`amount` is always the total the payer sees (`base_amount + unique_code`).

Rules:

- Amount: integer, Rp1.000 to Rp9.999.999.999 (EMV field limit; kriskris has no maximum of its own).
  Below the minimum: 422 `invalid_amount`. Not an integer: 400 `amount_required`.
- Label: optional, at most 64 characters, else 400 `label_too_long`. The reference truncated silently;
  the kriskris guide says validation errors are 400, so the bridge refuses.
- Unique code 10–99 at random, retried over all 90 codes against pending totals on the outlet; all taken:
  422 `duplicate_pending`.
- Lifetime 15 minutes. A pending invoice past its expiry keeps its total reserved until the poller has
  checked for its payment one last time and expired it (step 3). Reads never expire lazily, because a
  late-matched payment would otherwise land on a freed total.
- No connected outlet or no QRIS payload: 422 `gobiz_offline`.
- 60 requests per minute per API key (fixed window): 429 `rate_limited` with `data.retry_after` and a
  `Retry-After` header.

Envelope: `{ok: true, data}` or `{ok: false, error[, data]}`. Errors: 400 validation, 401
`invalid_api_key` / `timestamp_out_of_range` / `invalid_signature`, 404 `invoice_not_found`, 422 with
`data.code` in `invalid_amount`, `duplicate_pending`, `quota_exceeded` (unused: no deposit here),
`gobiz_offline`, 429, 500 `internal_error`.

QRIS: the outlet's static payload with tag 01 set to `12`, tag 54 set to the total (inserted in tag order),
and the CRC16-CCITT (tag 63) recomputed. Stored on the invoice at creation, so later edits to the
merchant's payload do not change issued codes.

## Manual invoices and pay links

The dashboard can create an invoice by hand (`created_via = 'dashboard'`), with the same rules as the API. The merchant's
server does not know these invoices, so they send no callbacks. Each gets a public pay page `/bayar/:id` (unguessable id,
noindex) with the QR as a server-rendered PNG; it shows the QR only while pending. API invoices have no pay page, because
their ids may appear in a website's own pages.

## Live updates

Dashboard and pay pages get change notices over WebSockets to the Durable Object (hibernation API, so idle
connections do not keep it running). SQLite triggers record changes; the object sends them after every write and
alarm run. Notices only say what changed; clients refetch with their normal, access-checked requests. Detecting a
payment still depends on the GoBiz poll (10 s); live updates remove the extra delay to the screen.

## Callbacks (step 4)

POST to the merchant's callback URL with `X-Kriskris-Event` (`invoice.paid`, `invoice.expired`,
`test.ping`), `X-Kriskris-Delivery`, `X-Kriskris-Signature: sha256=<hex>` (HMAC-SHA256 of the raw body
with the callback secret). Body includes `delivery_id`. Success is a 2xx within 10 seconds. Retries: 5
more, after 1 min, 5 min, 30 min, 2 h, 12 h, with the same `delivery_id`.

## GoBiz (step 3)

- Data calls: `POST api.gobiz.co.id/v1/merchants/search` (outlet discovery, cheapest session probe) and
  `GET api.gojekapi.com/merchant-analytics/v2/merchants/transactions` (amounts in cents).
- Session: access and refresh token, sealed in the database. Refresh tokens rotate: always store the new
  pair. A 401 means the session is dead: refresh once, else the owner must log in again.
- Login with **email + password** (`/goid/login/request` then `/goid/token` with `grant_type: password`)
  is proven from Cloudflare's network. The password is used once and never stored.
- **OTP login** (phone + SMS code, as kriskris does), the default in the dashboard. Shapes from
  AlfinAI/QrisMerchantID (MIT, live portal HARs Sep–Oct 2026): `POST /goid/login/request` with
  `{client_id, phone_number (bare national, 812…), country_code: "62"}` and no `login_type` answers
  `data.otp_token` (12 min, 4 digits); `POST /goid/token` with `{grant_type: "otp", data: {otp, otp_token}}`
  answers the same token pair as password login. The otp_token stays sealed on the server; the request's
  x-uniqueid is reused for the exchange. The reference noted the portal held back OTP for server
  requests: unverified from Cloudflare.
- The setting `gobiz.authBase` (Admin > Settings, https only; it was the var `GOBIZ_AUTH_BASE`) chooses the /goid/* host: api.gobiz.co.id (reference, proven from
  Cloudflare 2026-10-29) or portal.gofoodmerchant.co.id (browser portal from 2026-10-03).
- One session for the whole bridge (`gb_gobiz_sessions`, a single row), created from the dashboard. The account's
  outlets are stored at login; with exactly one it is chosen automatically, otherwise the owner picks one. Another
  account's login clears an outlet it cannot see (the QRIS payload stays).
- Polling runs in the Durable Object alarm every 10 seconds, only while the connected outlet has pending
  invoices; the reference used 1 minute to stay gentle with the portal. Per run: one outlet, at most 4 pages of
  50 transactions, to stay inside the Free plan's 50 subrequests with 20 callbacks.
- Poll first, then expire, so a payment in the last seconds is matched before its invoice expires.
- The setting `gobiz.appVersion` (Admin > Settings; it was the var `GOBIZ_APP_VERSION`) is the portal build id sent on auth calls; update it when logins fail.
- Matching: same outlet, `gross_amount / 100 == total`, not REFUND or PARTIAL_REFUND, transaction time no
  earlier than 120 s before the invoice, each transaction used once (`matched_tx_id` UNIQUE), oldest
  invoice first.

## Secrets

`DATA_KEY` (Worker secret) seals API secrets, callback secrets, and GoBiz tokens with AES-256-GCM. API keys
are stored only as a hash plus a 12-character prefix. Losing `DATA_KEY` means every merchant must rotate
keys and reconnect GoBiz.

## Out of scope

Deposit and per-transaction billing (kriskris SaaS only). The WordPress plugin: kriskris embeds its own
host; a fork with a configurable base URL is possible later, after checking its license.
