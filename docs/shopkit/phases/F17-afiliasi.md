# Phase 17 — Stage 3: Afiliasi (Step 16k: Program and Members)

Build notes for **16k ONLY** (program settings, terms versioning, members, `/daftar-afiliasi`, `/akun/afiliasi`, permissions, privacy, deletion).
No order attribution (`16l`), no commissions/payouts (`16m`), no link maker/totals/exports (`16n`).
Base: `ac788d37b7` (`shopkit/v0.4.0` released at `771b6b0c31`; migrations `shopkit_0001`–`0054` locked — never edit them).

## 1. Migration `shopkit_0055_affiliates` (new tables only)

No columns on `shopkit_orders` or `shopkit_discounts`, and no commission/payout tables yet.

- `shopkit_affiliate_terms`:
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `version INTEGER NOT NULL UNIQUE`
  - `body TEXT NOT NULL` (Markdown, rendered via `markdown.ts` `renderPage` — HTML disabled)
  - `created_by INTEGER REFERENCES users(id) ON DELETE SET NULL`
  - `created_at INTEGER NOT NULL`
- `shopkit_affiliates`:
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `customer_id INTEGER REFERENCES shopkit_customers(id) ON DELETE SET NULL`
  - `code TEXT NOT NULL UNIQUE` (uppercase `A-Z0-9`, auto-generated 8 chars without `0/O/1/I`, or staff-edited 3–20 chars, no separators)
  - `status TEXT NOT NULL CHECK(status IN ('waiting', 'pending_terms', 'active', 'rejected', 'stopped'))`
  - `payout_method TEXT NOT NULL DEFAULT 'bank' CHECK(payout_method IN ('bank', 'balance'))`
  - `bank_name TEXT`, `bank_number TEXT`, `bank_owner TEXT` (erased on `deleteCustomer`)
  - `reason TEXT NOT NULL DEFAULT ''` (rejection or stop reason; visible to the affiliate)
  - `agreed_version INTEGER` (latest version agreed by this member; cleared on `deleteCustomer`)
  - `agreed_at INTEGER` (cleared on `deleteCustomer`)
  - `decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL`
  - `decided_at INTEGER`
  - `created_at INTEGER NOT NULL`, `updated_at INTEGER NOT NULL`
  - Partial unique index: `CREATE UNIQUE INDEX shopkit_affiliates_customer ON shopkit_affiliates(customer_id) WHERE customer_id IS NOT NULL`
  - List index: `CREATE INDEX shopkit_affiliates_status ON shopkit_affiliates(status, id DESC)`
- `shopkit_affiliate_agreements`:
  - `id INTEGER PRIMARY KEY AUTOINCREMENT`
  - `affiliate_id INTEGER NOT NULL REFERENCES shopkit_affiliates(id) ON DELETE CASCADE`
  - `customer_id INTEGER REFERENCES shopkit_customers(id) ON DELETE SET NULL`
  - `version INTEGER NOT NULL`
  - `agreed_at INTEGER NOT NULL`
  - Index: `CREATE INDEX shopkit_affiliate_agreements_aff ON shopkit_affiliate_agreements(affiliate_id, version DESC)`
  - Erased (`DELETE`) when the customer is deleted; `shopkit_affiliate_terms` stays intact.
- `shopkit_affiliate_retired_codes`:
  - `code TEXT PRIMARY KEY` (uppercase)
  - `retired_at INTEGER NOT NULL`
  - Holds every code replaced by staff or belonging to a deleted customer so no code is ever reused.

None of these tables go in `plugin.rowlessTables`; all are included in backups.

## 2. Settings (`src/features/shopkit/settings.ts`, all `hidden: true`)

Keeping `shopkit.affiliate` non-public (`hidden: true`) ensures zero change to public JSON/HTML responses while off (`TC-30`).

| Key | Default | Rule |
|---|---|---|
| `shopkit.affiliate` | `false` | Program master switch. Cannot turn ON while terms are empty. |
| `shopkit.affiliateQuery` | `'affiliate'` | `^[a-z0-9_]{2,20}$`, not in `RESERVED_QUERY_CODES`, not starting with `utm_`. |
| `shopkit.affiliateSep` | `'-'` | `'-' \| '_' \| '.'` |
| `shopkit.affiliateName` | `'Program Afiliasi'` | 1–80 chars |
| `shopkit.affiliateDays` | `30` | integer `1`–`365` (Masa Aktif) |
| `shopkit.affiliateRate` | `10` | number `0.1`–`90` (Komisi %, up to 1 decimal place) |
| `shopkit.affiliateReseller` | `false` | boolean (Hitung pembelian reseller) |
| `shopkit.affiliateMinPayout` | `50000` | integer `1`–`100000000` (Pembayaran Minimal) |
| `shopkit.affiliatePayoutDay` | `0` | integer `0`–`31` (`0` = Tidak Ada) |
| `shopkit.affiliatePayoutMode` | `'bank'` | `'bank' \| 'balance' \| 'both'`; `'balance'`/`'both'` require `shopkit.balance === true` |
| `shopkit.affiliateSignup` | `true` | boolean (whether `/daftar-afiliasi` accepts new applications while active) |
| `shopkit.affiliateAutoApprove` | `false` | boolean (`false` = staff approve first, `true` = instant `active`) |
| `shopkit.affiliateOrigin` | `''` | stored origin for emails |

### Reserved Query Codes (`RESERVED_QUERY_CODES`, audited from `src/features/shopkit/`)

- **Storefront pages:** `q`, `urut`, `hal`, `v`, `sebelum`, `s`, `bayar`, `next`, `token`, `page`, `rpage`
- **Checkout links (`checkout-link.ts`):** `p`, `d`
- **Duitku return & Google sign-in:** `reference`, `resultcode`, `merchantorderid`, `code`, `state`, `scope`, `error`, `authuser`, `prompt`, `hd`
- **Misc store/app params:** `type`, `format`, `auto`, `kupon`, `coupon`, `ref`, `preview`, `id`
- **Tracking / campaigns:** prefix `utm_` (and exact `utm`), `gclid`, `gbraid`, `wbraid`, `dclid`, `gad_source`, `gad_campaignid`, `fbclid`, `fb_action_ids`, `fb_action_types`, `fb_source`, `ttclid`, `msclkid`, `yclid`, `mc_cid`, `mc_eid`, `twclid`, `li_fat_id`, `sclid`

## 3. Rules & Shared Functions (`src/features/shopkit/affiliate-contract.ts`)

- **Active check (single shared function for `16l`):**
  `isAffiliateCodeActive(programEnabled, status, agreedVersion)` returns `true` iff `programEnabled && status === 'active' && agreedVersion !== null`.
- **Codes:**
  - Generated: 8 chars from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no `0/O/1/I`, no separators).
  - Staff edit: 3–20 chars matching `^[A-Z0-9]+$` (uppercased on input, no separators).
  - Checked case-insensitively against both `shopkit_affiliates.code` and `shopkit_affiliate_retired_codes.code`.
  - When staff change a member's code, the old code is inserted into `shopkit_affiliate_retired_codes` inside the same transaction and immediately stops working.
- **States:**
  - `waiting` (`Menunggu persetujuan`): applied on `/daftar-afiliasi` when auto-approve is off.
  - `pending_terms` (`Belum setuju syarat`): added by staff (`Jadikan Afiliasi`); must accept latest terms at `/akun/afiliasi` before becoming `active`.
  - `active` (`Aktif`): approved/auto-approved or accepted terms.
  - `rejected` (`Ditolak`): reason required (5–200 chars); customer may apply again on `/daftar-afiliasi` (reuses the same row, resetting to `waiting` or `active`, keeping code unique/unchanged? Let's keep the same row and generate a code only once on creation or keep it so no code is wasted/reused).
  - `stopped` (`Dihentikan`): reason required (5–200 chars); staff may restart (`Aktifkan lagi` → `active` if `agreed_version !== null`, else `pending_terms`).
- **Terms versioning:**
  - Saving settings with a trimmed `terms` body different from the latest row creates `version = max + 1`. Unchanged body creates no version.
  - Cannot turn `enabled: true` when no terms exist and submitted `terms` is empty (`422`).
  - Updating terms does NOT deactivate existing members: they remain `active` under their `agreed_version` (still readable at `/akun/afiliasi`) and see the new version with a button `"Setujui Syarat Terbaru"`.
- **Bank account validation & masking:**
  - Reuse `cleanBankNumber` from `points-contract.ts` (digits/spaces/dots/dashes, 5–30 digits, stored digits only) and `maskBankNumber` from `rewards.ts`.
  - `bank_name` (2–40 chars), `bank_owner` (2–80 chars).
  - Bank numbers/owners/names leave the server **only** for `affiliate.payout` (or the affiliate's own non-staff session). List endpoints always mask `bankNumber` and omit `bankOwner` outside `affiliate.payout`.
- **Existing store pages (`daftar-reseller` pattern):**
  - Store pages in Shopkit live under `/halaman/:slug` (`routes/public/halaman/[slug].tsx`), never `/:slug`.
  - Therefore an existing store page with slug `daftar-afiliasi` remains completely intact and reachable at `/halaman/daftar-afiliasi`, with zero collision with `/daftar-afiliasi`. Proven by test in `affiliates.test.ts`.

## 4. Permissions, Menus, Routes, Emails

- **Permissions (`permissions.ts`):**
  - `affiliate.view` (`Lihat afiliasi`)
  - `affiliate.manage` (`Atur afiliasi`) — prereqs: `affiliate.view`, `customer.view`
  - `affiliate.payout` (`Cairkan komisi`) — prereq: `affiliate.view`
  - No limited staff gets any of these automatically; routes without a rule stay refused.
- **Menus & Tabs:**
  - `Apps > Afiliasi` (`/admin/app/affiliate`, `affiliate.manage`, always listed in `APP_LINKS`).
  - `Pelanggan > Afiliasi` (`/admin/affiliate/list`, `affiliate.view`, shown in `CUSTOMER_LINKS` and `navVisible` only while program is on or at least one member exists: `affiliateOpen`).
  - Tabs on `/admin/affiliate/list`: **`Anggota`** (`/admin/affiliate/list`) and **`Program`** (`/admin/affiliate/program`, `affiliate.manage`). `Komisi` and `Pencairan` are omitted until `16m`/`16n` (no empty tabs).
- **Admin API routes (`/api/admin/shopkit/`):**
  - `GET/PUT affiliate` (`affiliate.manage`) — app & program settings + latest terms + versions count
  - `GET affiliates` (`affiliate.view`) — member list (state filter, search, 20/page; bank always masked, owner omitted without `affiliate.payout`)
  - `POST affiliates` (`affiliate.manage`) — `Jadikan Afiliasi` for a `type === 'login'` customer (`pending_terms`)
  - `GET affiliates/:id` (`affiliate.view`) — detail (full bank fields ONLY with `affiliate.payout`)
  - `POST affiliates/:id` (`affiliate.manage`) — actions: `approve`, `reject` (reason), `stop` (reason), `restart`, `code` (change code, retiring old)
- **Storefront pages & API routes:**
  - `GET /daftar-afiliasi` — 404 while off; sign-in prompt with safe `next=%2Fdaftar-afiliasi`; Manual/guest cannot join; terms + payout method + bank (if `'bank'`) + `"Saya setuju"`.
  - `POST /api/shopkit/affiliate/join` — own session only (`403` for `Login Sebagai Pelanggan`), rate limit `10/15m` via `reserveAttemptKeys`, idempotent/atomic inside `transactionSync` (double click / two tabs → one membership).
  - `GET /akun/afiliasi` — 404 while off and no membership; redirects guests to `/akun/masuk?next=%2Fakun%2Fafiliasi`; small form for 16k: state, code, agreed terms (readable) + latest terms & agree button if outdated, payout method / bank account (masked for staff `Login Sebagai Pelanggan`).
  - `POST /api/shopkit/affiliate/agree` — own session only (`403` for staff), records agreement to latest terms version (moves `pending_terms` → `active` or updates `agreed_version`).
  - `PUT /api/shopkit/affiliate/payout` — own session only (`403` for staff), updates payout method & bank account.
  - All API answers send `Cache-Control: private, no-store`; unknown and foreign memberships answer identically (`404`); no answer reveals whether an arbitrary email is an affiliate.
- **Emails (hidden in `listEmailTemplates` while affiliates are off):**
  - `staff_affiliate_application` (`Pendaftaran Afiliasi Baru`, staff)
  - `affiliate_approved` (`Afiliasi Disetujui`, buyer)
  - `affiliate_rejected` (`Afiliasi Ditolak`, buyer)
  - (`Komisi Dicairkan` joins in `16m`.)
- **Customer deletion (`customers.ts`):**
  - Inserts member's `code` into `shopkit_affiliate_retired_codes` (if not already present).
  - Erases `bank_name`, `bank_number`, `bank_owner`, `reason`, `agreed_version`, `agreed_at`, sets `customer_id = NULL`, `status = 'stopped'`, and deletes `shopkit_affiliate_agreements` rows for that member.
  - (In `16m`, deletion will also refuse when commissions wait or are unpaid.)

## Notes for later steps

- **16n:** Add `Jadikan Afiliasi` directly on the customer's own admin detail page (`/admin/customer/:code/detail`) so staff do not have to type `C-xxxxx`.
- **Starter breadcrumb limitation:** `NavItem` in starter `src/ui/pages.ts` supports only one `path` prefix (`{ path, href, label, icon, group, shortLabel }`), so `/admin/affiliate/list` displays `Admin > Home` instead of `Admin > Pelanggan`. Leave starter untouched.

## 6. Step 16l: Whose order (`shopkit_0056_order_affiliates`)

- **Migration `shopkit_0056_order_affiliates`:**
  - `ALTER TABLE shopkit_discounts ADD COLUMN affiliate INTEGER NOT NULL DEFAULT 0;`
  - `CREATE TABLE shopkit_order_affiliates (order_id PRIMARY KEY REFERENCES shopkit_orders(id) ON DELETE CASCADE, affiliate_id NOT NULL REFERENCES shopkit_affiliates(id), rate REAL NOT NULL, source CHECK IN ('link','coupon'), coupon_code TEXT, no_commission_reason CHECK NULL OR IN ('own_purchase','reseller'), created_at INTEGER NOT NULL)` + index `shopkit_order_affiliates_aff(affiliate_id, order_id DESC)`.
  - No column on `shopkit_orders`; no row for orders without an affiliate, clicks, drafts, or PO List orders.
- **Browser script & consent:**
  - `affiliateHeadScript(queryCode)` emitted synchronously inside `<head>` in `site/Document.tsx` **only** while `shopkit.affiliate` is on (omitted when off -> HTML identical to `0.4.0`). Cached via `storefrontCacheOf(sql).affiliateQuery`.
  - `shopkitSaveAffiliateSettings` moved out of `NON_STOREFRONT_WRITES` (stays in `NON_DISCOVERY_WRITES`).
  - `/product/[slug]` 301 redirect preserves `url.search`.
  - On `Tolak` (`site/tracking.ts`), `localStorage['shopkit.afiliasi']` is removed immediately; subsequent links store in `sessionStorage` and vanish when the browser closes.
- **Coupons & privacy:**
  - `COUPON_INPUT_MAX = 51` (`30 + 1 + 20`) across `checkout-link.ts`, `preview.ts`, `order.ts`, and `CheckoutPage.tsx`.
  - Exact coupon match wins; else split at last separator (`-`, `_`, `.`). Never offered in `couponChoices` or applied automatically; bare coupon refused (`Kupon ini dipakai bersama kode afiliasi.`) while on, unknown while off.
  - Signed-in affiliate: own coupon refused (`Kode afiliasimu sendiri tidak bisa dipakai.`), own link skipped (older valid code of another affiliate still counts). Email/phone-only match behaves identically to a stranger (`TC-68`) and records `no_commission_reason = 'own_purchase'`.
  - `orderFor` (`staff-access.ts`) strips `affiliate` without `affiliate.view`. After customer deletion, order shows `Akun pelanggan dihapus`.
- **Measured lifecycle (`AFF_16L_COSTS`):**
  - Off: **112 read / 67 written** (= `0.4.0`).
  - On, no code: **112 read / 67 written** (0 extra reads/writes).
  - On, link click: **118 read / 69 written**.
  - On, affiliate coupon: **124 read / 71 written**.
- **Tests:** `src/features/shopkit/order-affiliates.test.ts` (TC-53..TC-56, TC-68, script unit tests, backup restore, cost) + Chromium TC-57 HAR check (port `5198`, 1280 & 360 px). Note: 3 same-origin preloaded assets (`site.css`, `tracking.js`, `main.js`) sent the initial document `Referer` before the inline script ran; all 3 external tracking requests sent origin-only `Referer` and no affiliate code.

## 7. Step 16m Part 1: Commission ledger, refusal, Ubah Komisi, alarm (`shopkit_0057_commissions`)

- **Tables (no tax field; Part 2 payouts pending review):**
  - `shopkit_commissions` (`order_id` PK, `affiliate_id`, `rate`, `source`, `coupon_code`, `net`, `amount`, `state`, `staff_cancelled`, `cancel_reason`, `ready_at`, `ready_day`, `paid_payout_id`, `updated_at`) + indexes `aff_state`, `state_order`, partial `pending_ready`, partial `ready_day`.
  - `shopkit_commission_entries` (append-only; `id`, `affiliate_id`, `order_id`, `delta`, `after`, `kind`, `effective_day`, `base_day`, `reason`, `actor_id`, `idempotency_key` UNIQUE, `at`).
    - `base_day`: order's own `ready_day` for `'order'`/`'order_adjust'` (so a refund on 4 Jan of an order ready on 3 Jan never lowers December's payout), `'0000-01-01'` for staff minus (lowers next payout immediately), `effective_day` for staff plus (month after).
  - `shopkit_commission_counts` (5-row `WITHOUT ROWID`, trigger-maintained for O(1) tab counts).
  - `shopkit_affiliate_balances` (per-affiliate `total_balance`, `ready_unpaid`, `pending_amount`, `paid_total`).
  - `shopkit_commission_jobs` (alarm pacing: 200/step, 1 min apart, 3,000/day).
- **Rules & findings:**
  - `settleOrder` previously returned early when `paid_at === null` or `customer_id === null`; both now call `settleCommission` (guarded by `hasAnyOrderAffiliate` `WeakMap` cache).
  - `pointsWhen === 'paid'` applies only when `earns === 1`; commission always waits for arrival + `Masa tunggu`.
  - Math uses integer tenths: `Math.floor((net * Math.round(rate * 10)) / 1000)`.
  - Staff refusal (`affiliate.manage`) allowed only on `'waiting_payment'`/`'pending'` (reconciles against `now` first); sets `staff_cancelled = 1` permanently.
  - `Ubah Komisi` (`affiliate.manage`): non-zero integer `|delta| <= 10_000_000`, reason 5–200 chars, idempotency key, `seenBalance` 409 check, floor `>= 0` (`"Komisi yang belum dicairkan tidak cukup."`); works for stopped members and while program is off.
  - `tab Komisi` sends `buyerName`/`buyerRegion` only when caller also holds `order.view`.
  - `deleteCustomer` refused while any commission is `waiting_payment`/`pending`/`ready` or `total_balance !== 0` (TC-63).
- **Measured (`COMM_16M_COSTS`):** off cold **113/67** (+1 one-time DO check), off warm **112/67**, affiliate link order **158/88** + alarm **20/14**, 5,000-commission `tab Komisi` **85 read** (`all` and `pending`).
- **O1–O5 repairs (`2df60c2906`):** `commissionDue` returns `job.next_at` alone while waiting (no hot loop); `affiliateDeleteBlockReason` refuses only on `waiting_payment`/`pending` or `total_balance !== 0` (actionable copy); `shopkit_commissions_aff_order(affiliate_id, order_id DESC)` added to unreleased `0057` (`473`/`92` read vs `2,259`); `Program` tab notice shows `Masa tunggu` + `Anggap sampai setelah` + link to `Apps > Poin Loyalitas`; `TC-31` uses real `createOrder`/`paymentAction`/`shippingAction`.

## 8. Step 16m Part 2: Payouts, `Batalkan Pencairan`, Home reminder, optional `Potongan pajak (Rp)` (`shopkit_0058_affiliate_payouts`)

- **Table:** `shopkit_affiliate_payouts` (`affiliate_id`, `method`, `gross_amount`, `tax_amount` with `CHECK(>= 0 AND < gross_amount)`, `net_amount` with `CHECK(= gross_amount - tax_amount)`, `months`, `cutoff_day`, `paid_date`, `note`, `bank_name`/`bank_number`/`bank_owner` snapshot erased on `deleteCustomer`, `status`, `cancel_reason`, `cancelled_by`, `cancelled_at`, `balance_entry_id`, `idempotency_key` UNIQUE, `actor_id`, `created_at`). Indexes: `aff`, `status`, partial `shopkit_commissions_payout`, partial `shopkit_affiliate_balances_pos`.
- **Payable cutoff (`payableForAffiliate`):** `total_balance - sum(delta)` of this month's entries (`effective_day >= monthStart AND base_day >= monthStart AND (kind IN ('order', 'order_adjust') OR (kind = 'staff' AND delta > 0))`), clamped to `[0, total_balance]`. Including `'order_adjust'` guarantees a same-month refund of a this-month order never lowers last month's payout (Case C), while a refund of an old-month order lowers the next payout (Case D).
- **Execution (`createPayoutBatch`):** capped at `25` affiliates/request; each affiliate runs in its own `transactionSync`; idempotent (`${idempotencyKey}:${affiliateId}`); `seenAmount` 409; `Pembayaran Minimal` checked on gross before tax; `stopped` members & switched-off program still payable; `bank` accepts optional integer `Potongan pajak (Rp)` (`0 <= tax < gross`, no tax computed/suggested); `balance` requires `shopkit.balance` on, refuses tax `> 0`, posts `postBalance` (`kind: 'commission'`) in the same transaction.
- **Cancel (`cancelPayout`):** reason `5–200` chars; once only (`409`); returns full gross (`payout_cancel`); reverts orders via `settleCommission` (so fully refunded orders become `'cancelled'`); Saldo payouts check `effectiveBalanceOf` and refuse cleanly if spent/expired/deleted.
- **Home reminder (`payoutReminderCount`):** from `Tanggal Pencairan` (clamped to last day of month) through end of month, returns count of `ready` commissions while `> 0` (`affiliate.payout` only; 0 commission reads when `payoutDay = 0`).
- **Measured (`PAYOUT_500_5K_COST`):** 500 affiliates, 5,000 commissions (4,000 old, 1,000 this month): **2,261 read** (`count: 20`, `total: 500`).
- **P1–P6 repairs (`b76294c77c`):** `seenMethod` + bank snapshot 409 check; `payoutReminderCount` counts eligible affiliates cached in `WeakMap<SqlStorage>` + day (`"N afiliator menunggu dicairkan"`); bank cancel refused after customer delete; cancelled idempotency key returns 409; `anonymizeCustomerAffiliate` erases payout `note`/`cancel_reason` and ledger payout reasons; `PayoutList.tsx` always reloads, uses server `today`, and formats dates (`31 Des 2026`).

## 9. Step 16n Part 1: Affiliate portal (`/akun/afiliasi`) & admin `Jadikan Afiliasi`

- **Storefront `/akun/afiliasi` (`AffiliatePage.tsx`, `affiliates.ts`, `routes/api/shopkit/affiliate/{commissions,adjustments,payouts}.ts`):**
  - `buildAffiliateLink`: own-shop addresses only (relative `/...` or matching `origin`), replaces existing `queryCode`, keeps other params & `#hash`, refuses other hosts/schemes/protocol-relative paths.
  - Tabs: `Tautan` (only when `active`: home link, product picker, URL maker, coupons with separator, plain-word rules), `Komisi` (paged commissions + `Penyesuaian` staff entries), `Pencairan` (tax split shown only when `taxAmount > 0`, masked bank, no internal note/actor), `Syarat` (terms & payout/bank settings).
  - Strictly `LIMIT 21` (`hasMore`) paging using existing indexes — measured `PORTAL_16N_COSTS` (500 commissions, 100 payouts): **`viewRead: 11`, `commRead: 25`, `payRead: 24`, `adjRead: 3`**.
  - Zero buyer/order/product/internal-note PII in JSON or HTML; takes no `affiliateId` param so cross-affiliate access is impossible.
  - Admin `CustomerAffiliateCard.tsx` (`GET /api/admin/shopkit/customers/:code/affiliate`, `affiliate.view`; `Jadikan Afiliasi` button requires `affiliate.manage`).
- **Tests:** `src/features/shopkit/payouts.test.ts` (Case C/D, tax bounds, min on gross, Saldo payout & cancel refusal, bulk isolation, idempotency, permissions, bank snapshot deletion, Home reminder clamping, extended `TC-31` across 2 months & year turn with own books, 500/5,000 cost).
- **Q1–Q6 repairs (`e2406ce42e`):** `parseAffiliatePage` clamps `[1, 100_000]` on all 8 affiliate paging routes; `agree.ts` returns refreshed `view` with `products`/`coupons`; empty bank warning with link to `Syarat` tab; rules always mention PO List orders and own purchase + reseller sentence; `buildAffiliateLink` accepts own-shop host without scheme; `useRef(false)` double-click guards across all 7 Stage 3 forms/cards.

## 10. Step 16n Part 2: Exports, `Komisi Dicairkan` email, and Stage 3 proof

- **Exports (`exports.ts`, `routes/api/admin/shopkit/export/[kind].ts`, `permissions.ts`, `plugin.ts`):**
  - `affiliate_transactions` (`Transaksi Afiliasi`, `<ExportMenu>` in `CommissionList.tsx`): keyset-paged (`EXPORT_PAGE_SIZE = 500`, max `50,000`), includes `Penyesuaian` rows (`AFFILIATE_ENTRY_LABELS`), formula-safe via `table-file.ts` `safeText`.
  - `affiliate_payouts` (`Pencairan Afiliasi`, `<ExportMenu>` in `PayoutList.tsx`): keyset-paged, includes `Komisi`, `Potongan Pajak`, and `Ditransfer`, with full bank account & owner.
  - `affiliate_transactions` requires `data.export` + `affiliate.view`; `affiliate_payouts` requires `data.export` + `affiliate.payout`. Both return `404` while program is off and no members exist.
- **Email `affiliate_paid` (`Komisi Dicairkan`, `email-templates.ts`, `notifications.ts`, `payouts.ts`):**
  - Queued once per succeeded payout in `createPayoutBatch(..., origin)`; `affiliate-payouts/index.ts` calls `mailDeliverSoon(c)` whenever at least one payout succeeds so delivery starts immediately and schedules retry alarms. Variables: `payout_months`, `payout_date`, `payout_amount_lines` (3 lines when `tax > 0`, single `Jumlah:` line when `tax === 0`), `payout_target` (masked bank or `Saldo toko`).
  - Not queued for duplicate idempotency keys, refused payouts, or deleted customers.
  - **`Batalkan Pencairan` sends NO email** (SPEC does not ask for one; verified in `stage3-proof.test.ts` and documented in `SPEC.md`).
- **Stage 3 Proof (`src/features/shopkit/stage3-proof.test.ts`):**
  - Upgrade `0.4.0` (up to `0054`) → `0055`–`0058` preserving all rows; all 11 Stage 3 tables included in backup/restore (none in `rowlessTables`).
  - Off parity (no `<head>` script, 4 affiliate email templates hidden, exports `404`).
  - Exports CSV/XLSX formula escaping, tax split columns, `Penyesuaian` rows, masked vs full bank.
  - `Komisi Dicairkan` email variants (tax split / plain / Saldo, 0 on dup/cancel/deleted).
  - `TC-63` deletion hygiene: zero PII left in any affiliate table after zeroing commission balance and deleting customer.
  - `TC-62` HTTP permission matrix: all 17 admin Stage 3 routes (`401`/`403`) + 3 storefront routes (`404` for guests).
- **Free Plan Cost Summary (1,000 orders/day with 300 by affiliates + 10,000 public visits/day; limits: 5M read / 100k written):**
  - Base lifecycle (off, warm): `112 read / 67 written` (`113/67` cold first boot).
  - Affiliate link lifecycle + alarm: `158 + 20 = 178 read / 88 + 14 = 102 written` (delta `+66 read / +35 written`).
  - 1,000 orders/day (700 regular + 300 affiliate): **`131,800 read` (`2.6%`) / `77,500 written` (`77.5%`)**. *(With Stage 1 points also on: ~`90,500` written/day, `90.5%`.)*
  - 10,000 public visits/day: ≤ **`60,000 read` (`1.2%`) / `0 written`** (warm cache `0/0`).
  - Portal/admin: `viewRead: 11`, `commRead: 25`, `payRead: 24`, `adjRead: 3`; `guestSignupRead: 16`, `akunSummaryRead: 3`, `customerViewRead: 17`, `codeChangeRead: 3`; `tab Komisi` 5k: `85 read` (`O3` aff filter: `473`/`92`); `tab Pencairan` 500/5k: `2,261 read`; `Home` reminder cached: ≤ `2 read`.

## 5. Files

- **New:**
  - `src/features/shopkit/affiliate-contract.ts` (pure types, validators, `RESERVED_QUERY_CODES`, `isAffiliateCodeActive`, code generator)
  - `src/features/shopkit/affiliates.ts` (DO-only logic)
  - `src/features/shopkit/routes/api/admin/shopkit/affiliate/index.ts`
  - `src/features/shopkit/routes/api/admin/shopkit/affiliates/index.ts`
  - `src/features/shopkit/routes/api/admin/shopkit/affiliates/[id].ts`
  - `src/features/shopkit/routes/api/shopkit/affiliate/join.ts`
  - `src/features/shopkit/routes/api/shopkit/affiliate/agree.ts`
  - `src/features/shopkit/routes/api/shopkit/affiliate/payout.ts`
  - `src/features/shopkit/routes/public/daftar-afiliasi.tsx`
  - `src/features/shopkit/routes/public/akun/afiliasi.tsx`
  - `src/features/shopkit/routes/admin/app/affiliate.tsx`
  - `src/features/shopkit/routes/admin/affiliate/list.tsx`
  - `src/features/shopkit/routes/admin/affiliate/program.tsx`
  - `src/features/shopkit/admin/AffiliateSettings.tsx`
  - `src/features/shopkit/admin/AffiliateList.tsx`
  - `src/features/shopkit/site/AffiliateSignup.tsx`
  - `src/features/shopkit/site/AffiliatePage.tsx`
  - `src/features/shopkit/affiliates.test.ts`
- **Edited:**
  - `src/features/shopkit/migrations.ts` (`shopkit_0055_affiliates`)
  - `src/features/shopkit/settings.ts` (13 hidden `shopkit.affiliate*` keys)
  - `src/features/shopkit/permissions.ts` (`affiliate.*`, `ROUTES`, `PAGES`, `MENUS`)
  - `src/features/shopkit/email-templates.ts` (3 member emails)
  - `src/features/shopkit/notifications.ts` (hide affiliate templates while off, `affiliate` template variables)
  - `src/features/shopkit/customers.ts` (erase PII & retire code on `deleteCustomer`)
  - `src/features/shopkit/cache.ts` (`NON_STOREFRONT_WRITES` / `NON_DISCOVERY_WRITES`)
  - `src/features/shopkit/plugin.ts` (RPC entries)
  - `src/features/shopkit/access-client.ts`, `client.ts`, `routes/api/admin/shopkit/access.ts`, `admin/SectionNav.tsx`
  - `src/features/shopkit/routes/public/akun/index.tsx` (link card when affiliate is on or member exists)
  - `src/features/shopkit/site/main.tsx` (register `affiliateSignup` and `affiliate` islands)
  - `src/features/shopkit/upgrade.test.ts`, `src/features/shopkit/stage1-proof.test.ts` (`ADDED_AFTER_0_2_0` + `0.4.0 -> 0055` check)
