# QRIS Bridge Architecture

How the bridge works inside: which parts exist, where data lives, and how a payment travels from invoice to
callback. For the public contract (endpoints, error codes, limits) see [SPEC.md](SPEC.md); for progress see
[PLAN.md](PLAN.md). Diagrams are Mermaid and render on GitHub and in most editors.

## 1. The big picture

The bridge never holds money. The payer pays the merchant's own GoBiz outlet by QRIS; the bridge only
creates invoices with a unique total, watches the outlet's transactions, and tells the merchant's server
when one matches.

```mermaid
flowchart LR
  payer(["Payer<br/>e-wallet / m-banking"])
  site["Merchant website<br/>server"]
  owner(["Merchant owner<br/>browser"])

  subgraph cf["Cloudflare"]
    worker["Worker (Hono)<br/>src/index.tsx"]
    subgraph dobox["Durable Object QrisBridgeDb"]
      sqlite[("SQLite<br/>all tables")]
      alarm["Alarm<br/>poll · expire · callbacks"]
      ws["Hibernatable<br/>WebSockets"]
    end
  end

  gobiz["GoBiz portal APIs<br/>api.gobiz.co.id<br/>api.gojekapi.com"]
  outlet["Merchant's GoBiz outlet"]

  site -- "signed REST<br/>/api/v1/external" --> worker
  owner -- "dashboard /admin<br/>session cookie" --> worker
  payer -- "pay page /bayar/:id" --> worker
  worker -- "RPC" --> dobox
  alarm -- "read transactions" --> gobiz
  worker -- "login, outlet list" --> gobiz
  alarm -- "signed callbacks" --> site
  ws -. "change notices" .-> owner
  ws -. "status" .-> payer
  payer == "QRIS payment" ==> outlet
  outlet --- gobiz
```

There are two runtime pieces:

| Piece | Code | Job |
|---|---|---|
| **Worker** | `src/index.tsx`, `src/features/gb/routes/**` | HTTP entry. Checks access (session, Origin, signature), validates input, makes outbound calls that need no database lock (GoBiz login, sealing), then calls the Durable Object. |
| **Durable Object `QrisBridgeDb`** | `src/server/db.ts`, methods in `src/features/gb/plugin.ts` | The only owner of data. One instance (`idFromName('main')`) holds one SQLite database. Each operation is a typed RPC method that delegates to `src/features/<name>/server.ts`. It also runs the alarm (background work) and holds the WebSockets. |

There is no D1, KV, Queue, or cron trigger. The database is the Durable Object's built-in SQLite, and the
object's single alarm replaces a cron.

### Why one Durable Object

A Durable Object runs one request at a time, and its SQLite calls are synchronous. Every "check, then write"
in `features/*/server.ts` runs **without an `await` in between**, so it cannot interleave with another
request. That is what makes these safe without locks:

- two invoices never get the same total on one outlet,
- a transaction never pays two invoices,
- the alarm and a manual send never deliver the same callback twice.

## 2. Request routing

```mermaid
flowchart TD
  req["Incoming request"] --> api{"/api/*?"}
  api -- no --> pages{"path"}
  pages -- "/login /setup /signup /password" --> auth["Auth screens (SPA)"]
  pages -- "/admin/*" --> spa["Dashboard SPA<br/>needs session and role admin"]
  pages -- "/bayar/:id, /panduan, /" --> pub["Public pages (SSR)"]

  api -- yes --> ext{"/api/v1/external/*?"}
  ext -- yes --> sig["externalCaller()<br/>API key + timestamp + HMAC<br/>+ rate limit"]
  ext -- no --> browser["Browser rules<br/>same Origin, JSON body"]
  browser --> authp{"/api/auth/*?"}
  authp -- yes --> action["Auth action<br/>checks its own session"]
  authp -- no --> session["Session required<br/>/api/admin/* needs admin"]
  session --> owner["Route handler<br/>/api/admin/merchants/* is admin only"]
  sig --> handler["External route handler"]
  owner --> rpc[("Durable Object RPC")]
  handler --> rpc
```

Routes are files: `src/features/gb/routes/api/**/*.ts` and `src/features/gb/routes/public/**/*.tsx` export `GET`/`POST`/`PUT`/`DELETE`
handlers, and `src/index.tsx` mounts them by path (`[id]` becomes `:id`).

## 3. Data model

All times are epoch milliseconds. Columns ending in `_sealed` are AES-GCM ciphertext (section 9).
Schema: `src/features/gb/plugin.ts` (migrations).

```mermaid
erDiagram
  users ||--o{ auth_sessions : "logs in"
  gb_connection ||--o| gb_gobiz_sessions : "GoBiz login (one row)"
  gb_connection ||--o| gb_gobiz_otp : "pending SMS code (one row)"
  gb_merchants ||--o{ gb_invoices : issues
  gb_merchants ||--o{ gb_callbacks : receives
  gb_invoices ||--o{ gb_callbacks : "paid / expired event"

  users {
    int id PK
    text username
    text password_hash "PBKDF2 + AUTH_PEPPER"
    text role "admin | member"
  }
  gb_merchants {
    text id PK "m-xxxxxxxx"
    text api_key_hash "sha256, unique"
    text api_key_prefix "first 12 chars"
    text api_secret_sealed
    text callback_url
    text callback_secret_sealed
  }
  gb_connection {
    int id PK "always 1"
    text qris_payload "static QRIS"
    text outlet_id "chosen GoBiz outlet"
    text outlet_name
  }
  gb_gobiz_sessions {
    int id PK "always 1"
    text access_token_sealed
    text refresh_token_sealed
    text outlets "JSON list at login"
    text status "active | expired"
    int last_polled_at
    int updated_at "compare-and-set guard"
  }
  gb_gobiz_otp {
    text merchant_id PK
    text otp_token_sealed
    text device_id
    int attempts "max 5"
    int expires_at
  }
  gb_invoices {
    text id PK "inv-xxxxxxxxxxxx"
    text merchant_id FK
    text outlet_id "copied at creation"
    int base_amount
    int unique_code "10-99"
    int total "base + code"
    text qr_payload "dynamic QRIS"
    text status
    text created_via "api | dashboard"
    text matched_tx_id "UNIQUE"
  }
  gb_callbacks {
    text delivery_id PK
    text merchant_id FK
    text event
    text payload "exact signed body"
    int attempts
    int next_attempt_at
    int delivered_at
  }
```

Supporting tables: `gb_rate_limits` (fixed windows for API keys and OTP requests), `gb_live_events` (a
change log filled by triggers, section 8), `auth_attempts` (login throttling), and `_migrations`.

**One connection, shared by every merchant.** The bridge has a single GoBiz login, outlet and QRIS payload
(`gb_connection`, `gb_gobiz_sessions`). A payment only carries an amount, so unique totals are reserved per
`outlet_id` (invoices keep the outlet they were created for, even if the connection later changes).

## 4. Connecting a GoBiz outlet

The owner links a GoBiz account once from the dashboard (Admin > Koneksi GoBiz). OTP by SMS is the default; email and
password also work (`/api/admin/gobiz/login`). The password is used once and never stored. An account with one outlet
gets it chosen at login.

```mermaid
sequenceDiagram
  autonumber
  actor O as Owner (dashboard)
  participant W as Worker
  participant DB as Durable Object
  participant G as GoBiz /goid

  O->>W: POST /gobiz/otp {phone}
  W->>DB: hitRateLimit (3 per 10 min per merchant)
  W->>G: /goid/login/request {phone_number, country_code 62}<br/>x-uniqueid = new device id
  G-->>W: otp_token (about 12 min)
  W->>W: seal(otp_token) with DATA_KEY
  W->>DB: saveGobizOtp(sealed token, device id)
  W-->>O: masked phone, code length, timers
  Note over O: otp_token never reaches the browser

  O->>W: POST /gobiz/otp/verify {otp}
  W->>DB: takeGobizOtp (counts the attempt first, max 5)
  W->>W: unseal(otp_token)
  W->>G: /goid/token grant_type=otp (same device id)
  G-->>W: access_token + refresh_token
  W->>G: POST /v1/merchants/search (outlet list)
  W->>W: seal both tokens
  W->>DB: saveGobizSession(tokens, outlets)
  W-->>O: connection {account, outlets}

  O->>W: PUT /api/admin/gobiz {outlet_id}
  W->>DB: chooseGobizOutlet (must be in the stored list)
```

Code: `src/features/gb/routes/api/admin/gobiz*`, `src/features/gb/gobiz/admin/Connection.tsx` (UI), `src/features/gb/gobiz/client.ts` (HTTP calls),
`src/features/gb/gobiz/server.ts` (storage). Two portal values move without notice and are
settings, edited in Admin > Settings (section "GoBiz") with no deploy: `gobiz.appVersion` (X-AppVersion) and `gobiz.authBase`
(the /goid/* host, https only). The login routes run in the Worker and ask the bridge object for them (`gobizConfig()` RPC); the
poller reads them inside the object, so a change applies to the next login or poll.

The bridge is **ready to issue invoices** when the connection has a static QRIS payload (`PUT /api/admin/gobiz/qris`,
kept when disconnecting), a chosen outlet, and an active GoBiz session. Otherwise invoice creation answers `gobiz_offline`
for every merchant.

## 5. The payment flow

This is the heart of the bridge.

```mermaid
sequenceDiagram
  autonumber
  participant S as Merchant server
  participant W as Worker
  participant DB as Durable Object
  actor P as Payer
  participant G as GoBiz
  participant CB as Merchant callback URL

  S->>W: POST /api/v1/external/invoices {amount: 50000}
  W->>W: verify API key, timestamp, signature
  W->>DB: createInvoice
  Note over DB: pick unique code 10-99 so that<br/>total is not pending on this outlet<br/>build dynamic QRIS for total
  DB->>DB: scheduleAlarm (poll in 10 s)
  DB-->>S: 201 {id, amount: 50037, qr_payload, expires_at}
  S->>P: shows QR for Rp50.037
  P->>G: pays Rp50.037 by QRIS into the outlet

  loop every 10 s while invoices are pending
    DB->>G: GET merchant transactions (outlet, since oldest pending - 5 min)
    G-->>DB: transactions (gross_amount in cents)
    DB->>DB: match: same total, not a refund,<br/>not used before, oldest invoice first
  end
  DB->>DB: invoice paid, matched_tx_id set,<br/>queue invoice.paid callback
  DB->>CB: POST invoice.paid (signed)
  CB-->>DB: 2xx
```

### 5.1 Unique code

Incoming payments carry no reference, only an amount. So each invoice adds a random **unique code** from 10
to 99 to the base amount, chosen so the **total** differs from every other pending invoice on the same
outlet (`pickUniqueCode` in `src/features/gb/invoices/server.ts`). If all 90 codes are taken for that base
amount, creation fails with `duplicate_pending`.

`amount` in API responses is always the total the payer sees; `base_amount` and `unique_code` are its parts.

### 5.2 Dynamic QRIS

The merchant uploads the outlet's **static** QRIS once. For each invoice, `buildDynamicQris`
(`src/features/gb/qris/emv.ts`) rewrites it:

```mermaid
flowchart LR
  a["Static payload<br/>TLV fields"] --> b["Drop tag 63 (CRC)"]
  b --> c["Tag 01 = 12<br/>dynamic, one-time"]
  c --> d["Tag 54 = total<br/>inserted in tag order"]
  d --> e["Append 6304 and<br/>recompute CRC16-CCITT"]
  e --> f["qr_payload stored<br/>on the invoice"]
```

The result is stored on the invoice, so later edits to the merchant's static payload never change codes
already issued.

### 5.3 Matching rules

`matchPayments` (`src/features/gb/gobiz/match.ts`) pairs pending invoices of one outlet with transactions:

| Rule | Why |
|---|---|
| `gross_amount / 100 == total` exactly | The unique total is the only link between payment and invoice. |
| Status is not `REFUND` or `PARTIAL_REFUND` | Refunds also appear in the transaction list. |
| Transaction time ≥ invoice `created_at` − 120 s | Allows clock skew, rejects old payments of the same amount. |
| `matched_tx_id` not used before (UNIQUE column) | One payment pays one invoice, even across polls. |
| Oldest invoice first | Deterministic when totals could repeat over time. |

`paid_at` is the settlement time when GoBiz reports one, else the transaction time.

### 5.4 Invoice lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: createInvoice (API or dashboard)
  pending --> paid: poll finds a matching transaction
  pending --> expired: alarm, after expires_at (15 min) and a last poll
  pending --> cancelled: cancel by API or owner
  paid --> [*]
  expired --> [*]
  cancelled --> [*]
  note right of paid
    API invoices queue invoice.paid.
    Dashboard invoices send no callback.
  end note
  note right of expired
    API invoices queue invoice.expired.
  end note
```

Only `pending` can change. A cancel that arrives after payment returns the paid invoice unchanged.

A pending invoice past `expires_at` **keeps its total reserved** until the alarm has polled one last time
and then expired it. Reads never expire lazily; otherwise a payment made in the final seconds could land on
a total that was already handed to a new invoice.

## 6. The alarm: background work

The Durable Object has one alarm. `runAlarm` (`src/features/gb/bridge.ts`) does the work in a fixed order, then
points the alarm at the next due time. When nothing is due, the alarm is deleted: no pending invoices means
no requests to GoBiz at all.

```mermaid
flowchart TD
  start(["alarm fires"]) --> poll["1. poll()<br/>the connected outlet, if it has pending invoices<br/>up to 4 pages x 50 transactions each"]
  poll --> match["match and mark paid<br/>queue invoice.paid"]
  match --> expire["2. expireInvoices()<br/>pending past expires_at -> expired<br/>queue invoice.expired"]
  expire --> claim["3. claimDueCallbacks()<br/>up to 20, lease 60 s"]
  claim --> send["send in parallel<br/>recordAttempt()"]
  send --> sched["4. scheduleAlarm()"]
  sched --> next{"anything due?"}
  next -- "pending + active session" --> t1["now + 10 s"]
  next -- "earliest expiry" --> t2["expires_at"]
  next -- "next callback retry" --> t3["next_attempt_at"]
  next -- "callback batch was full" --> t4["now"]
  next -- nothing --> del["deleteAlarm()"]
  t1 & t2 & t3 & t4 --> min["alarm = earliest of these"]
  min --> flush["live.flush()<br/>push change notices"]
  del --> flush
```

Details that matter:

- **Poll before expire,** so a payment in an invoice's last seconds is matched before the invoice expires.
- **Subrequest budget.** The Free plan allows 50 outbound requests per invocation:
  20 callbacks + 1 outlet × (4 pages + 1 refresh + 4 pages after refresh) = 29.
- **One outlet, one poll.** `pollTargets` returns the connected outlet only when it has pending invoices and the
  session is active.
- **The alarm only moves earlier.** Every write calls `scheduleAlarm`. Pushing the alarm later on each new
  invoice would starve polling while invoices keep arriving; an early alarm just runs and reschedules.

### 6.1 Expired GoBiz tokens

GoBiz token responses carry no expiry, so a `401` on a data call is the only signal that a session died.

```mermaid
flowchart TD
  a["fetchTransactions(access token)"] --> b{"401?"}
  b -- no --> ok["applyTransactions<br/>recordPoll(error = null)"]
  b -- yes --> c{"refresh token stored?"}
  c -- no --> dead["expireSession<br/>status = expired"]
  c -- yes --> d["refreshTokens()<br/>GoBiz rotates the pair"]
  d --> e{"storeTokens<br/>compare-and-set on updated_at"}
  e -- "session changed meanwhile<br/>(owner logged in again)" --> skip["drop this result"]
  e -- stored --> f["fetchTransactions(new token)"]
  f --> g{"401 again?"}
  g -- yes --> dead
  g -- no --> ok
  dead --> off["new invoices answer gobiz_offline<br/>owner must log in again"]
```

Other errors (network, HTTP 5xx) are written to `last_error` and retried on the next poll; the session stays
active.

The compare-and-set on `updated_at` exists because a poll awaits network calls. If the owner logs in again
during that time, the poller's older tokens and verdicts must not overwrite the fresh session.

## 7. Callbacks

When an API invoice is paid or expires, a row is added to `gb_callbacks` with the **exact body** that will
be sent. Every attempt sends and signs that same body with the same `delivery_id`, so the merchant can
deduplicate. Dashboard invoices send no callbacks, because the merchant's server does not know them.

```
POST <callback_url>
Content-Type: application/json
X-Kriskris-Event: invoice.paid
X-Kriskris-Delivery: <delivery_id>
X-Kriskris-Signature: sha256=<hex HMAC-SHA256(raw body, callback secret)>
```

```mermaid
stateDiagram-v2
  [*] --> queued: enqueueCallback
  queued --> sending: claimDueCallbacks (lease 60 s)
  sending --> delivered: 2xx within 10 s
  sending --> waiting: non-2xx, timeout, redirect, network error
  waiting --> sending: after 1 m, 5 m, 30 m, 2 h, 12 h
  waiting --> failed: 6th send failed
  failed --> queued: owner clicks "Kirim ulang"
  delivered --> [*]
```

- **Lease.** Claiming a row moves `next_attempt_at` 60 s forward before sending. A `test.ping` sent right
  away from the dashboard and the alarm can never send the same row at the same time; if a sender dies, the
  lease runs out and the alarm retries.
- **No redirects.** `redirect: 'manual'` and a 3xx counts as failure, so a signed body never goes to an
  address the merchant did not configure.
- Code: `src/features/gb/callbacks/server.ts` (queue), `src/features/gb/callbacks/deliver.ts` (HTTP send).

## 8. Live updates

Dashboards and pay pages update within moments of a change, without polling the server every second.

```mermaid
sequenceDiagram
  participant B as Browser (dashboard or pay page)
  participant W as Worker
  participant DB as Durable Object
  participant T as SQLite triggers

  B->>W: WebSocket /api/live or /bayar/:id/live
  W->>W: check session (or that the invoice is public)
  W->>DB: fetch(upgrade) with tags<br/>admin or invoice:inv-...
  DB-->>B: 101 Switching Protocols (hibernatable)

  Note over DB,T: any write, e.g. the alarm marks an invoice paid
  T->>T: INSERT INTO gb_live_events
  DB->>DB: done() / after alarm: live.flush()
  DB->>B: {"type":"changed","merchants":{"m-..":["invoice"]}}
  B->>W: refetch affected queries (normal access checks)
```

- **Triggers, not code paths,** record changes (`gb_0005_live_events`). No write path can forget to notify.
- **Notices carry no data,** only what changed per merchant. The client refetches through its normal,
  access-checked API, so a socket can never leak a record.
- **Tags decide who hears what:** `admin` for every merchant, `invoice:<id>` for
  one pay page. The Worker route chooses the tags after checking access; the object trusts them.
- **Hibernation.** Clients ping every 30 s and the runtime answers `pong` itself, so idle sockets do not wake
  or bill the object.
- **Fallbacks.** If the socket drops, the client reconnects with backoff (1 s up to 30 s). Meanwhile the
  dashboard lists keep a slow poll and the pay page checks `/bayar/:id/status` every 5 s.

Detection speed is still bounded by the 10 s GoBiz poll; live updates only remove the extra delay from the
server to the screen.

## 9. Security and secrets

### 9.1 Authenticating the merchant's server

Every external API request is signed (`src/features/gb/external/http.ts`):

```mermaid
flowchart LR
  subgraph client["Merchant server"]
    c1["timestamp<br/>METHOD<br/>path<br/>raw query or empty<br/>hex(sha256(body))"] --> c2["join with \n"]
    c2 --> c3["HMAC-SHA256<br/>with API secret"]
    c3 --> c4["X-Kriskris-Signature: v1=hex"]
  end
  subgraph bridge["Bridge"]
    b1["X-API-Key -> sha256 -> find merchant"] --> b2["timestamp within ±5 min?"]
    b2 --> b3["unseal API secret<br/>rebuild the same string"]
    b3 --> b4["constant-time compare"]
    b4 --> b5["rate limit 60/min per key"]
  end
  c4 --> b1
```

The timestamp window limits replays; the body hash binds the signature to the exact payload.

### 9.2 What is stored how

| Value | Stored as | Why |
|---|---|---|
| User password | PBKDF2-SHA256 of HMAC(password, `AUTH_PEPPER`) | Only needs checking, never reading. |
| Dashboard session token | SHA-256 hash | Same. Cookie holds the token, the DB only its hash. |
| API key | SHA-256 hash + first 12 characters | Looked up by hash; the prefix lets the owner recognise it. |
| API secret | **Sealed** with `DATA_KEY` | Needed to verify every request signature. |
| Callback secret | **Sealed** | Needed to sign every callback. |
| GoBiz access / refresh token | **Sealed** | Needed for every poll and refresh. |
| GoBiz OTP token | **Sealed**, deleted after login | Needed once for the code exchange. |
| GoBiz password | Not stored | Used once at login. |

API key, API secret, and callback secret are shown **once** when generated; generating a new one replaces the
old at once.

### 9.3 The two Worker secrets

```mermaid
flowchart LR
  pepper["AUTH_PEPPER"] --> pw["password hashes"]
  dk["DATA_KEY"] --> kdf["SHA-256('qris-bridge:data:' + DATA_KEY)"]
  kdf --> aes["AES-256-GCM key"]
  aes --> sealed["v1.base64(iv + ciphertext)<br/>api_secret_sealed<br/>callback_secret_sealed<br/>access/refresh_token_sealed<br/>otp_token_sealed"]
```

`seal`/`unseal` live in `src/features/gb/crypto.ts`. Each value gets a fresh random 12-byte IV, and GCM rejects any
tampered ciphertext.

**Back up `AUTH_PEPPER` and `DATA_KEY`.** There is no key rotation. Losing `DATA_KEY` makes every sealed value unreadable:
each merchant must generate a new API key and callback secret, and the owner must log in to GoBiz again. Losing
`AUTH_PEPPER` invalidates every password.

A third key, `SETTINGS_KEY`, belongs to the starter's settings system (`docs/settings/SPEC.md`): it encrypts secret *settings* only, in a different format. It does not touch merchant data, and merchant data is not a setting (it is one row per merchant, not one value per declared key), so `DATA_KEY` stays as it is. Losing `SETTINGS_KEY` only means re-entering saved secret settings in Admin > Settings.

Local development fills all three in `.dev.vars` (`bun run dev`, from `.dev.vars.example`); production sets them
with `bunx wrangler secret put`.

## 10. Code map

```
src/
├── index.tsx                  Hono app: middleware, access rules, route mounting, SPA shells
├── server/
│   ├── db.ts                  QrisBridgeDb Durable Object: RPC methods, alarm, WebSocket accept
│   ├── bridge.ts              Alarm work: poll GoBiz, expire, send callbacks, schedule
│   ├── live.ts                WebSocket tags, flush of gb_live_events
│   ├── crypto.ts              HMAC, hashing, seal/unseal (DATA_KEY)
│   ├── migrations.ts          Schema, append-only
│   └── qr-png.ts              QR image for pay pages
├── features/
│   ├── external/http.ts       Signature check and envelope for /api/v1/external
│   ├── invoices/              Unique code, create/cancel/expire, pay page, rate limits
│   ├── gobiz/                 client.ts (portal HTTP), server.ts (sessions, poll targets), match.ts
│   ├── callbacks/             Queue, retries, signed delivery
│   ├── qris/emv.ts            TLV parse, CRC16, static -> dynamic QRIS
│   ├── merchants/             Merchant CRUD, credentials, dashboard screens
│   ├── live/                  Message types and browser client
│   ├── overview/              Admin overview of the whole bridge
│   ├── guide/                 Public integration guide (/panduan)
│   └── auth/                  Accounts and sessions (from the starter)
└── routes/
    ├── api/v1/external/       Merchant server API (signed)
    ├── api/admin/merchants/   Dashboard API (admin session)
    ├── api/admin/             Admin API
    ├── api/live.ts            Dashboard WebSocket
    └── public/bayar/[id]/     Pay page, QR PNG, status, WebSocket
```

Each feature follows the same split: `contract.ts` (types and validation shared with the browser),
`server.ts` (runs inside the Durable Object, synchronous SQL), `http.ts` (Worker-side helpers), and `app/` or
`public/` for UI.

Tests live in `tests/` and run inside workerd with a fake GoBiz portal (`tests/gobiz.test.ts`,
`tests/external.test.ts`, `tests/callbacks.test.ts`, `tests/live.test.ts`, and others).

## 11. Known limits

- **Unofficial.** The bridge calls the GoBiz portal the way its web dashboard does. Portal changes can break
  login or polling; the settings `gobiz.appVersion` and `gobiz.authBase` are the first knobs to check.
- **Not yet verified against the real portal** (see PLAN.md): OTP login from Cloudflare, the outlet list
  shape, and a real payment.
- **Detection delay** is up to about 10 s plus GoBiz's own delay in listing a transaction.
- **Throughput per outlet:** at most 90 pending invoices with the same base amount at once (one per unique
  code).
- **One Durable Object** holds all data. That is simple and consistent; `database()` in `src/server/db.ts` is
  the single place to change if sharding is ever needed.
