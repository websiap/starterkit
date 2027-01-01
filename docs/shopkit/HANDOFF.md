# Shopkit handoff

## Where the work stands (2027-01-01)

Branch `usecase/shopkit` (this worktree: `/Users/fadlee/Projects/websiap-starterkit-shopkit`). Released: `shopkit/v0.1.0` (`cc30da1d86`),
`shopkit/v0.1.1` (`1a49621359`), `shopkit/v0.2.0` (`7d02cbc37b`), `shopkit/v0.3.0` (`72a12eeb5f`), `shopkit/v0.3.1` (`5e1c7e5d39`), and
`shopkit/v0.4.0` (`771b6b0c31`: Paket B Stage 2 — Saldo Pelanggan, rolling expiry per `PADG 32/2025`, paying with balance, `Sisa bayar`
across screens/emails/reports/exports, mixed refunds, points into balance, installer listing & `0.4.0` release notes; CI green, Release
workflow green, `0.4.0` complete in the installer). `origin/usecase/shopkit` is at `771b6b0c31`. **`shopkit_0054_point_convert` and
everything before it are released — never edit them.**
Phases 0 to 10, 12, 14 (PO List), step 13 (Pre Order, paid in full), Phase 15 steps 15a to 15i (Paket A), and Phase 16 steps 16a to 16j
(Stage 1 and Stage 2) of [PLAN.md](PLAN.md) are done and released; Phase 11 (Import from Berdu) is put off by the user.

**Stage 3 (Paket B affiliates: steps `16k`, `16l`, `16m`, and `16n` Parts 1 & 2, incl. R1–R2 repairs) is DONE locally** (13 commits on top of `771b6b0c31`: `ac788d37b7` -> `acd3dda465` -> `e78ef74672` -> `0535b08507` -> `663d14f032` -> `ac7b92de97` -> `2df60c2906` -> `41e5a70572` -> `b76294c77c` -> `d7c2a9fc28` -> `e2406ce42e` -> `cc0b862bb2` + R1–R2/`0.5.0` prep commit; **not pushed, not tagged, not released**; unreleased migrations `shopkit_0055`–`0058`):
- `16m Part 2` (`41e5a70572`) + **P1–P6 (`b76294c77c`)**: `shopkit_0058_affiliate_payouts`, `payouts.ts` (`seenMethod` + bank snapshot 409, cached `WeakMap<SqlStorage>` affiliate-count Home reminder `"N afiliator menunggu dicairkan"`, bank cancel refused after customer delete, cancelled idempotency key 409, `anonymizeCustomerAffiliate` erases `note`/`cancel_reason` & payout ledger reasons, server `today` in store timezone & short dates `31 Des 2026`). Measured `PAYOUT_500_5K_COST`: **2,261 read**.
- `16n Part 1` (`d7c2a9fc28`) + **Q1–Q6 (`e2406ce42e`)**: `/akun/afiliasi` (`buildAffiliateLink` own-shop only incl. host without scheme, product picker, coupons, balance, `Komisi`/`Penyesuaian`/`Pencairan` tabs with `LIMIT 21` `hasMore` paging, tax split only when `> 0`, masked bank, empty bank warning, PO List + own-purchase rules, zero buyer/order/product/internal-note PII in JSON & HTML), `CustomerAffiliateCard.tsx` (`Jadikan Afiliasi`), `parseAffiliatePage` `[1, 100_000]` clamping, `agree.ts` refreshed view, `useRef(false)` double-click guards. Measured `PORTAL_16N_COSTS`: **`viewRead: 11`, `commRead: 25`, `payRead: 24`, `adjRead: 3`**.
- `16n Part 2` (`cc0b862bb2`) + **R1–R2 & `0.5.0` prep**: keyset-paged formula-safe exports `Transaksi Afiliasi` (`affiliate_transactions`, `affiliate.view`) and `Pencairan Afiliasi` (`affiliate_payouts`, `Komisi`/`Potongan Pajak`/`Ditransfer`, **requires `affiliate.payout`** + `data.export`), `affiliate_paid` (`Komisi Dicairkan`) email (`affiliate-payouts/index.ts` calls `mailDeliverSoon(c)` when at least one payout succeeds; `Batalkan Pencairan` sends no email), `stage3-proof.test.ts` (upgrade `0.4.0 → 0055–0058`, 11 tables in backup/restore, off parity, exports, email variants + delivery/alarm trigger, `TC-63` zero PII, `TC-62` 17-admin/3-storefront matrix), Stage 3 Free Plan cost table & `TC-53`–`TC-68` links in `SPEC.md`, `## 0.5.0` notes in `src/project/release-notes.md` (1,824 chars ≤ 2,000), and `Program Afiliasi` added to `src/project/installer.json` (`418` chars; app version itself comes solely from git tag `shopkit/v0.5.0` / `RELEASE_VERSION` per `scripts/lib/build-info.ts` — there is no version field in `package.json` or `src/project/`).
- **Not checked:** real SMTP delivery for `affiliate_paid` (and live mail retry after payout); 360 px re-shot after shortening tab labels/adding `pr-8`; `waiting`/`pending_terms`/`rejected`/`stopped` states and `Jadikan Afiliasi` click in browser; real iPhone & Duitku mixed order; `scripts/release.ts` zip build for `0.5.0`.
- Starter `NavItem` supports only one `path` prefix, so breadcrumb on `/admin/affiliate/*` stays `Admin > Home`.

**Nothing is waiting to be pushed for Stage 2.** Next: review R1–R2 commit, tag/release `shopkit/v0.5.0` when approved, and try `0.4.0`/`0.5.0` on one real shop (real mailbox, real Duitku mixed order, real iPhone).

Stage 2 commits included in `shopkit/v0.4.0` (`5e1c7e5d39..771b6b0c31`):
- `dd2232358f` — mark `0.3.1` released in HANDOFF
- `0f4174f7db` — 16f Part 1: `shopkit_0050_balance`, `balance-contract.ts`, `balance.ts`, `ledger.ts` (`postBalance`), `Apps > Saldo Pelanggan`, `CustomerBalanceCard`, `/akun/saldo`, `balance_added` (default off), `balance.*` permissions, `balance.test.ts`
- `e75ce964de` — Bank Indonesia compliance hints (texts only) in `Apps > Poin Loyalitas` (`Tidak hangus` + reward `requires === 'bank'`)
- `bbca119abf` — 16f Part 2: rolling balance expiry (`PADG 32/2025 art. 47 (2) d`), `shopkit_0051_balance_expiry`, `shopkit.balanceMonths` (12, 1–60), `balance_expiring` (default ON), `balanceDue` (O(1), 9 rows read at 5k), `runBalanceAlarm`, `SPEC.md` Decision 23 + TC-79..TC-81, `balance-expiry.test.ts`
- `ec32ff96b9` — 16f docs/log + initial 16g audit
- `264db4112b` — 16f repairs F1–F3 + read-only `/admin/app/balance` for `balance.view`
- `b5558472ee` — test-only new-year date fixes (`bugbash-030.test.ts`, `points-admin.test.ts`, `stage1-proof.test.ts`)
- `8a7fd57176` — **16g** (`shopkit_0052_order_balance` `ADD COLUMN` only, `dueOf`/`ORDER_DUE_SQL`, `effectivePaymentMethod`/`ORDER_METHOD_SQL`, idempotent `holdOrderBalance`/`returnOrderBalance`/`reclaimOrderBalance`, checkout balance UI + `seenBalance` + `checkoutKey` + `allowPartial`, invoice `Sisa bayar`, Duitku & staff late payment reclaim, 16i guards, `order-balance.test.ts`)
- `fa9cdf250a` — **16g review fixes G1–G3** (`refundableTotalOf` single rule for late-Duitku `balance_state = 'returned'` refunds/turnover/points/dialogs, `reduceStockOn = 'shipment'` respected on full balance, `staff_new_order` queued on full balance)
- `546e0ec656`, `d58563cdc2` — **16h** (`Sisa bayar` across admin detail/list, print/thermal, emails/WhatsApp via `{{ balance_used }}`/`{{ amount_due }}` + `renderOrderTemplate`, report/Home `balanceUsed`, export `Saldo Dipakai`/`Sisa Bayar` at end, fixes 5a–5e, `order-balance-screens.test.ts`)
- `7979ed9b24` — **16h review fixes H1–H4** (`amountToPayOf` / `isAwaitingPayment` / `isMoneyReceived`, unconditional `{{ order_price }}` rewrite outside `Total:` lines incl. subjects, COD line removed from packing slip, `Saldo` method filter gated on `balanceOn() || balanceUsed()`)
- `a5c32a5ef8`, `f2d326b978` — **16i** (`shopkit_0053_mixed_refunds` `ADD COLUMN` only, `splitRefund`, `isCodReturned`, balance-first mixed/PO refunds + atomic `Batalkan Refund`, `Ubah Metode`/`Ubah Total`/`Edit Order`/`shipping_cost` on mixed orders, customer deletion allowed for paid/finished held orders, returned COD hidden everywhere, `Refund Saldo`/`Refund Uang` export columns, `mixed-orders.test.ts`)
- `606fe2d16f` — **16i review fixes J1–J4** (`reject_refund`/`cancel_refund` reclaim returned balance via `reclaimOrderBalance` or refuse with SPEC text; `refundPreview` returns `toBalance`/`toMoney`/`customerDeleted` consumed by all three refund dialogs via `useRefundPreview` + `RefundSplitNote`; pending Duitku links keep `status = 'pending'` and `check_at` while `prepare()` skips links `<= max(event.at)` and `applyTransaction` normalizes `unique_code`/`total` on late `refund_requested` matches; `ONLINE_MIN` scoped to `balance_used > 0`)
- `dcd5524b5e` — **16j part 1** (points into balance: `shopkit_0054_point_convert` `ADD COLUMN` only with `balance_entry_id` + `shopkit_point_conversions`; settings `pointsUse`/`pointsValue`/`pointsAutoBalance`; manual `POST /api/shopkit/points/convert` with own-session TC-52, rate limit, idempotency, stale 409; `Langsung jadi saldo` inside `ledger.ts` `post()` covering minuses first and skipping `carry`/closed/off/deleted/non-login; `refundPreview.balanceUntouched`; `COUNT_DAILY_LIMIT_AUTO = 3_000`; `Saldo`-only wording across admin/storefront/emails/exports; `points-convert.test.ts`).
- `c7bd94d208` — **16j review repairs K1–K5** (confirm dialog + 409 `autoConvertWarning` before auto-converting waiting points; shared `3,000/day` `auto_budget` across `count`/`ready`/`rate` in auto mode; `"Sisa <n> poin"` / `"Diubah jadi saldo Rp<x>"` / `"Dari <n> poin"` wording; `AdjustPointsDialog` auto-convert preview + toast; K5 refund warning under `paid`; exact independent books in 3,000-step random simulation).
- `1c734dc173` — **16j part 2 (Stage 2 proof)** (`stage2-proof.test.ts`: TC-62 HTTP permission matrix, TC-52 privacy, TC-64 `0.3.1` + full Stage 2 backup/restore with continuation & `reconcileBalances`, TC-65 row costs vs `0.3.1` baseline + 500-customer expiry alarm; live `shopkit/v0.3.1` → `HEAD` HTTP upgrade on port `5198` with byte-for-byte `export-031.csv` parity; TC-66 Chromium proof at 1280 & 360 px for Default & Berdu ways; `## 0.4.0` in `src/project/release-notes.md`).
- `771b6b0c31` — **release `0.4.0`** (`src/project/installer.json` adds Saldo Pelanggan; raised timeouts on 5 slow tests; pushed, tagged `shopkit/v0.4.0`, CI & Release green, complete in the installer).

Last run (2027-01-01): `bun run check` pass; `bun run init-project --check` pass; full 2-shard suite on `1c734dc173` **161 files, 1,380 passed, 8 skipped, 0 failed** (shard 1: 81/687/7; shard 2: 80/693/1); `771b6b0c31` passed CI and Release workflow (plus 5 updated test files **97/97** locally).
16j part 2 measured costs (`stage2-proof.test.ts`, see `phases/F16-paket-b.md`): lifecycle everything off = **112/67** (matches `0.3.1`), balance + points ON (`paid`) = **165/76**; checkout off/bal = **55/24** vs **72/33**; mixed refund = **38/21**; cancel refund = **42/18**; manual convert = **28/19**; 500-customer expiry alarm = **3 batches, 4,506/3,000** (`balanceDue` = **3/3 read**); `countStep` (50 orders) auto OFF/ON = **2,524/304 (`6.08`/o)** vs **4,076/956 (`19.12`/o)**.
16g measured costs (see `phases/F16-paket-b.md`): migration `ADD COLUMN` only = **370 read / 2–4 written** at 5k & 50k orders (recreating `payment_method` would write **100,378** at 50k); checkout off = **72/24**, on unused = **75/22**, on used = **92/31**; order lifecycle off = **111/67** (points off) / **168/78** (points on).
16f measured row costs (see `phases/F16-paket-b.md`): at 5k customers / 50k entries, `balanceOverview` cold = **46 read**, `customerBalance` = **36 read**,
`storeBalance` = **15 read**, `adjustBalance` = **16 read / 14 written**, `reconcileBalances` = **60,004 read** (`ok: true`, 50,001 entries), order lifecycle off = **110/67** (unchanged);
5k balances expiring in one day: `balanceDue` = **9 read** (O(1) with `INDEXED BY`), `balanceOverview` (all 5k expiring soon) = **5,046 read**, alarm = **25 batches, 45,211 read, 30,001 written**.
Note: `--maxWorkers=2` per shard is ~3.5× faster than `--maxWorkers=3` on this machine. Earlier Stage 1 proof run: `stage1-proof.test.ts` (7 tests), `store-points.test.ts` (10 tests, including 250-state B4 parity), `rewards.test.ts` (33 tests), `points.test.ts`, `turnover.test.ts`, and `upgrade.test.ts` (4 tests) passed **85/85** across all 5 shifted clocks (`2026-12-31 23:59`, `2027-01-01 00:01`, `2027-01-31 12:00`, `2027-02-01 12:00`, `2028-02-29 12:00` WIB); 64-seed extended fuzz sweep passed **64/64**. Row costs (see `phases/F16-paket-b.md`): `settleOrder` points off = 7/2, points on (`when: 'paid'`) = 23/5 (45/6 at 500c/5k orders); `redeemReward` = 23/17 (120/12 at 200 entries / 100 orders / 50 requests / 20 rewards); `pointsDue` (after day pass finishes, 1k & 5k customers) = 13/0 (9 at 500c); `countPreview` (5k orders) = 5,002/0; `listRedemptions` page 1 (1k requests) = 1,040/0 (540 at 500); `customerPoints` = 23/0 (empty) / 105/0 (20 entries); `customerDeleteInfo` = 9–14/0; `refundPreview` = 2–11/0; Home = +2 read off / +3 read on (0 without `point.view`, 55/0 at 5k); Order detail = 0 extra on page load; `pointsSummary` (`/akun`) off = 0/0, on = 9/0; `storeRewards` (`/akun/poin`, 200 entries / 100 orders / 50 requests / 20 rewards) = 176/0 (83/0 at 500c/5k); `count5000` (26 batches) = 164,108/30,029; `close500` (3 steps) = 46,652/2,001; `expiring` (10 steps) = 26,518/3,010.

Seen in Chromium at 1280 and 360 px on a throwaway copy (Paket A): a guest writes, changes, and deletes a review on the invoice page; stars on
cards and the product page; staff hide with a reason, reply, and show again; menus of limited staff accounts; feature off; tracking from the
product page to one Purchase with made-up ids and nothing sent (PLAN's log, 15g and 15h); Apps > Google Merchant; and a product page opened
from a feed link.
Seen in Chromium at 1280 and 360 px, light and dark, on a throwaway copy (port 5197, 16d part 2, 48 screenshots, 0 console/page errors, 0 360 px overflows):
Apps > Poin Loyalitas off view (TC-30), Hak Akses (4 permissions), `1 Januari` count-preview, Aturan (yearly, tidak hangus, empty-group warning, next-period hints),
Hadiah (image upload via `ImagesField`, 3 rewards: none/bank/address, sticky footer fixed), Jadwal (windows + request-count note), Home waiting badge,
Penukaran Hadiah list & detail (masked for `point.view` with privacy note, full for owner/`point.redeem`, approve/finish/reject from Disetujui with consequence text),
customer Poin card & Ubah Poin, delete-customer refused (waiting request) & allowed (points lost), refund dialog (minus warning & silent no-change),
limited staff (`point.view`, `point.redeem`, `point.edit`, `point.manage`, none, `order.refund`), and **Refund Ditolak** (tab, detail buttons, fulfill page).

Seen in Chromium at 1280 and 360 px, light and dark, on a throwaway copy (port 5198, 16e part 1 + R1–R8, 21 + 12 screenshots, 0 console/page errors, 0 360 px overflows):
guest redirect `/akun/poin` -> `/akun/masuk?next=%2Fakun%2Fpoin` and back; R3 open redirect blocked (`/\evil.example/x` -> `/akun`); Budi `/akun` link card and `/akun/poin` (light & dark, uploaded reward image, 60-char reward, `1.000.000` points/stock, sold out, 2-step bank & address redeem, 360 px confirm step, dark dialogs, cancel dialog); R1 price 409, `requires` `none -> bank` 409, hidden-reward close-only state; R2 cancel 409 after staff approval (closes & refreshes); R4 non-earning group at 360 px; R5 qty clear/retype & stock/max errors; history page 2 (>20 rows, neutral `Dibatalkan` badge) and R8 `?page=99` recovery button; window open with limit reached and closed next window; Siti negative balance (`−15`); Rina empty state (0 points, no history); staff `"Login Sebagai Pelanggan"` read-only banner (masked bank, hidden address, no redeem/cancel buttons).

Seen in Chromium at 1280 and 360 px on a throwaway copy (port 5198, 0.3.0 bug-bash, 0 console/page errors): Ubah Poin 200-char unbroken reason reproduced overflow (`scrollWidth` 1573 vs `clientWidth` 446 at 1280 px, 1791 vs 350 at 360 px, `Simpan Poin` off screen) and verified fixed (`446/446`, `358/358`, `fieldSizing: "fixed"`); `NumberInput` lenient default on product price (`85.000` → append `0` → `85.0000` → `Simpan` saved `850.000`; note `ProductForm`'s `Simpan` is `type="button"`) and `strict` mode on Ubah Poin (`1.500` → focus `1500` → append `0` → blur `15.000`; `"1.5"`/`"-1"` error + text kept on blur; `"1.5"` blocked on Enter without blur); `Keluar` on `/akun` cleared `shopkit.buyer` + `shopkit.signedIn` keeping `shopkit.cart`; guest checkout empty after logout, guest keeps own details without `signedIn`, new account (`Rina Baru`) does not inherit guest address; sole reseller group delete dialog shows both points warnings; Refund dialog shows `"Memeriksa poin pelanggan…"` then `"Poin pelanggan tidak bisa diperiksa. Refund tetap bisa dilanjutkan."` on 500 without disabling `Refund Order`.

Not checked: real ids at Meta, TikTok, and Google (15j; their test views show what arrives); Google, Meta, or TikTok reading the feed (only
well-formed XML with Google's fields); feed CPU time on Cloudflare (numbers and fallback in PLAN's log, 15i); Google reading the product's
structured data; the "Order Dikirim" email arriving with its link; a real resi; a search engine reading the sitemap of a deployed store (all
need a deployed store); real multi-day alarm rollover of the count job and arrival window on Cloudflare (pacing and closing covered by unit tests and throwaway clock-shifted browser flow); 409 stale-stock reload in `RewardDialog` in browser (covered by API/unit tests); PO List item-refund in the live `0.2.0` HTTP upgrade script (covered by `turnover.test.ts` TC-32).

Seen in Chromium (`agent-browser`, throwaway copy on port 5198, 16f, 1280 & 360 px, 0 overflows, all screenshots inspected): `Apps > Saldo Pelanggan` off/on/`Masa berlaku saldo`/`Akan hangus (30 hari)`/`Cocokkan` (`Semua saldo cocok`), customer detail `Saldo` card (`Berlaku sampai 31 Desember 2027.`) + `Ubah Saldo` dialog (exact hint about corrections/gifts not advance payments, new date preview `31 Desember 2027`), `/akun` Saldo link card, `/akun/saldo` (`Berlaku sampai` + prolonged note + history row), and BI compliance hint under `"Tidak hangus"` in `Apps > Poin Loyalitas`. Throwaway copy deleted and port 5198 confirmed free.

Seen in Chromium (`agent-browser`, throwaway copy on port 5198, 16j TC-66, 1280 & 360 px, 0 console errors, 0 overflows, all screenshots inspected; server stopped): Default way (`use: 'both'`, `when: 'arrived'`: `Apps > Saldo Pelanggan`, `Apps > Poin Loyalitas`, customer detail, `/akun/poin` manual convert `5` pts → `Rp5.000`, `/akun/saldo` `Berlaku sampai 1 Januari 2028`, `Dari 5 poin`, `© 2027 Shopkit`) and Berdu's way (`use: 'balance'`, `autoBalance: true`, `when: 'paid'`: `Apps > Poin Loyalitas` K5 amber refund warning, `/akun/poin` Saldo-only hiding Rewards/Schedule tabs while keeping existing `RD-7KLM8L`, history showing `Diubah jadi saldo Rp5.000` once & `Sisa X poin`, full-balance `#270101000006` paid immediately + auto-converted `5` pts → `Rp5.000`, part-balance `#270101000007` unpaid `Sisa yang harus ditransfer Rp10.849` then refunded `Rp52.000` = `saldo Rp50.000, uang Rp2.000`, `/akun/saldo` `Rp55.000`, admin order detail & customer detail).

Never seen in the browser: emails arriving, "Catat tindakan", paying a PO order online, bundle pages on a phone, a real iPhone.

## Next

1. **Try `0.4.0` on one real shop** (real mailbox receiving balance emails, real Duitku callback on a mixed order, and a real iPhone).
2. **Review local `16k` commit, then Paket B Stage 3 step `16l`** (order attribution & affiliate code handling in checkout/browser) — steps `16l`–`16n` not started yet.
3. **PLAN.md, Phase 15, step 15j** (proof outside the tests), once the user gives accounts at Google, Meta, and TikTok and an explicit go
   for a deploy.
4. Berdu's trial store is deleted around 2027-01-01. Anything else worth reading there must be read before.
5. The installer's page for Shopkit (`docs/installer/content/shopkit.md`, another branch) needs changes for 0.1.1: the region list is fetched
   "otomatis, sekali, saat Home toko baru dibuka", and three points of "What does not work yet" are gone.
6. Duitku's callback, on a deployed Worker (it cannot reach localhost). The rest is proven against the real sandbox (2026-12-22). The keys are
   only in one computer's local database; enter them again in Pengaturan aplikasi after a deploy.
7. After Paket B, the user wants partner tiers. Otherwise to pick: Phase 11, courier rates from a provider, Pre Order follow-ups (the estimate
   on printed invoices and packing slips, or DP; research in `research/berdu-notes.md`, "Pre Order"), or another item from "Later" in PLAN.md.
   Still undecided from `websiap-nicostore`: a single-page adaptive product form, a generic Indonesian `docs` plugin, and an Indonesian
   `scripts/seed.ts`.

## Known, left as is

- Every order clears the storefront cache (stock may have changed), so a busy store rebuilds it often. With 500 products and 5,000 orders:
  home 6,000 rows when not cached, 30-day sales report 35,000. Admin Home (`5,045 → 55` read at 5,000 orders) and unfiltered admin order list
  (`shopkit_0049_order_counts`: `43–302` COLD at 5k except `active` p5 `1,702`) are now indexed/counted. Search (`?q=`) on order list still scans
  `haystack` (5,041 at 5k, 50,041 at 50k).
- Two simultaneous Bayar Sekarang clicks can open two Duitku pages; paying online after reporting a transfer marks the pending report accepted.
- A manual sync to a new region version deletes and writes everything again (estimated 60,000 to 80,000 rows written, near the Free Plan's
  100,000 a day). `GET regions` (Pengaturan > Pengiriman and General) counts all regions: about 19,000 rows read per view.
- Admin pages still say digital products go "lewat email" while mail is off (`DigitalFields`, `ProductForm`, reseller approve dialog). Staff
  who fill in the shipping cost afterwards must tell the buyer themselves: no email exists for it.
- A store that saved its reseller form before 0.1.1 keeps the old intro, which promises an email (the release notes say so).

## Decisions from the user (2026-12-12)

Manual courier rates first (no provider API), bank transfer only (no gateway; Duitku added 2026-12-13), physical products only (digital added
later), every staff admin has full access (until limited in Hak Akses, since 2026-12-13).

Region data (2026-12-12): source is cahyadsn's data (github.com/cahyadsn/wilayah for names and github.com/cahyadsn/wilayah_kodepos for postal
codes, both MIT, Kepmendagri No 300.2.2-2138 Tahun 2025; checked: every village has a postal code, about 1.6 per kecamatan). Served by the
`usecase/wilayah` app, not bundled here. Shopkit never calls that API at checkout: it keeps a local copy at kecamatan level with postal
codes (about 7,800 regions), refreshed by a sync button in admin; address search and per-kecamatan rates run on that copy, and orders store
full region names so code changes cannot break them.

## What exists

- Single plugin `src/features/shopkit/` (tables `shopkit_*`, migrations `shopkit_0001` to `shopkit_0054` — all released in `0.4.0`, RPC methods `shopkit*`).
- **Paket B Stage 2 (16f–16j, released in `shopkit/v0.4.0`)**: `balance-contract.ts` (pure validators, `addMonthsClamped`, `isBalanceExpired`, `effectiveBalanceAmount`,
  `nextBalanceValidUntil`, `formatBalanceDate`), `balance.ts` (`balanceSettings`, `saveBalanceSettings`, `balanceOverview`, `reconcileBalances`,
  `customerBalance`, `adjustBalance`, `balanceSummary`, `storeBalance`, `effectiveBalanceOf`, `expireCustomerBalanceIfNeeded`, `balanceDue`,
  `runBalanceAlarm`, `holdOrderBalance`, `returnOrderBalance`, `reclaimOrderBalance`, `returnBalanceRefund`, `reclaimBalanceRefund`), `payment.ts` (`dueOf`/`ORDER_DUE_SQL`,
  `effectivePaymentMethod`/`ORDER_METHOD_SQL`, `refundableTotalOf`, `splitRefund`, `isCodReturned`, `amountToPayOf`, `isAwaitingPayment`, `isBalanceClosed`), `ledger.ts` (`postBalance`, `balanceOf`, `maybeAutoConvertPoints` — sole writer), `points.ts` (`convertPoints`, `waitingAutoConvertImpact`, shared `auto_budget`),
  `admin/BalanceSettings.tsx`, `admin/CustomerBalanceCard.tsx`, `site/BalancePage.tsx`, `site/CheckoutPage.tsx` (balance tick + `Saldo` method + `seenBalance` + `checkoutKey`),
  `routes/admin/app/balance.tsx` (read-only for `balance.view`), `routes/public/akun/saldo.tsx`, `routes/api/shopkit/points/convert.ts`, `routes/public/invoice/[number].tsx` (`Sisa bayar`),
  `balance.test.ts`, `balance-expiry.test.ts`, `order-balance.test.ts`, `order-balance-screens.test.ts`, `mixed-orders.test.ts`, `points-convert.test.ts`, `stage2-proof.test.ts`, `shopkit_0050_balance`–`shopkit_0054_point_convert` (released).
- **Paket B (16a + 16b + 16c + 16d + 16e part 1)**: `turnover.ts` (pure `netOf`, `arrivedDay`, `readyAt`), `settle.ts` (`settleOrder`, `recount`),
  `ledger.ts` (sole writer), `points.ts` (periods, `settlePoints`, idempotent `closeCustomerPeriod`, paced `count` job 200/step 1m apart 8,000/day,
  `countPreview`, `runPointsAlarm`, `pointsDue`, settings with `today`/`timeZone`, `customerPoints`, rate-limited `adjustPoints`), `rewards.ts` (rewards/windows/redemptions,
  `orderRewards`, `rewardSchedule`, `redemptionsWaiting`, `maskBankNumber`, `pointsExpiringDue`/`sendPointsExpiringNotices` with persisted cursor,
  `pointsSummary`, `storeRewards`),
  `points-contract.ts` (pure validators requiring `seenStock` and `seenStatus`, shared `rewardAvailability` and `parseRedeemPayload`), `exports.ts` (keyset-paged `points` and `redemptions`),
  `routes/api/admin/shopkit/{points,rewards,reward-windows,redemptions}/`, `customers/[code]/{points,delete-info}.ts`,
  `orders/[number]/refund-preview.ts`, `routes/api/shopkit/points/{index,[code]}.ts`, `routes/public/akun/poin.tsx`, `site/PointsPage.tsx`, admin screens (`admin/PointsSettings.tsx`, `admin/RedemptionList.tsx`, `admin/RefundPointsWarning.tsx`,
  `admin/points-ui.ts`, `routes/admin/app/points.tsx`, `routes/admin/customer/redemption.tsx`, plus cards/dialogs in `Home.tsx`, `CustomerList.tsx`,
  `CustomerDetail.tsx`, `OrderPayment.tsx`, `OrderItemRefund.tsx`), `turnover.test.ts`, `points.test.ts`, `rewards.test.ts`, `points-admin.test.ts`,
  `points-ui.test.ts`, `store-points.test.ts`, `stage1-proof.test.ts`, `shopkit_0043_turnover`–`shopkit_0047_store_points_indexes` (pushed at `1c0fae0737`), `shopkit_0048_orders_unshipped` (local).
- **Paket A**: reviews (`review.ts`, `reviews.ts`, `site/reviews.tsx`), tracking (`tracking.ts`, `marketing.ts`, `site/tracking.ts`,
  `site/track.ts`, `site/purchase.ts`), Lacak (`tracking-link.ts`), Checkout Links (`checkout-link.ts`), sitemap/robots (`sitemap.ts`,
  `sitemap-copy.ts`), Google Merchant feed (`feed.ts`, `feeds.ts`).
- Rating & Review is off by default (Pengaturan > General, Fitur). So is the feed (Apps > Google Merchant); **its address holds a token, so
  never paste a real one in a log, a commit, or a report**. Price on the product page and in the feed come from one function (`offerOf`, `feed.ts`).
- **Lacak, which couriers are proved** (each courier's own site, opened 2026-12-27 with made-up number `CONTOH0012345678`, desktop and phone;
  no real resi tried, so no page with a real status was seen):
  - Number in address works: J&T, AnterAja, Pos Indonesia, TIKI (desktop only: returns 403 to headless browser used for phone check), Ninja,
    Lion Parcel, SPX, ID Express.
  - Only tracking page, number copied: JNE (form with Turnstile), SiCepat (ignores address), Wahana (captcha).
- **Tests**: `order.sample.ts` (`readyStore`, `BUYER`, `productInput`), `po.sample.ts` (`poShop`, `inMain`, `restored`, `dayOf`, `alarm`),
  `upgrade.test.ts` (`ADDED_IN_0_2_0`, `ADDED_AFTER_0_2_0`, TC-64). Keep adding post-0.2.0 migrations to `ADDED_AFTER_0_2_0`.

## Good to know

- Tracking (Apps > Pelacakan) does nothing until an id is filled in. Its tag libraries read more than they are told, so a page that shows or
  takes a buyer's data never says `tags: true` (SPEC "Pelacakan"). To check it in a browser without sending anything: download `fbevents.js`,
  `events.js` (and the `static/` files it asks for), and `gtag/js` once, answer every non-store request yourself, and start Chromium with
  `--host-resolver-rules="MAP * ~NOTFOUND , EXCLUDE localhost"` (requests made while a page closes are not intercepted).
- Throwaway store for browser checks: copy `git ls-files` and `node_modules` to a temp folder and run `dev` on a free port (or copy
  `.wrangler/state` and `.dev.vars` too, and delete the copy afterwards). Playwright's Chromium is in `~/.cache/ms-playwright` (macOS:
  `~/Library/Caches/ms-playwright`); install `playwright-core` in a temp folder and pass `executablePath`.
- A new `/api/admin/shopkit` route needs a rule in `permissions.ts`; without one, limited staff are refused.
- Product lists are cached in Durable Object memory (`cache.ts`); searches are not, and pages may be a minute old.
- Review writes change the stars on cached cards (`refreshStars` in `cache.ts`); a new place that shows cards must be in that list.
- Sitemap and feed have their own cache that orders do not clear: `NON_DISCOVERY_WRITES` in `cache.ts`. A new menu needs its group and place
  in `src/project/config.ts` too.
- **A new write that changes orders or stock outside a `write(...)` method (the alarm, `steps`) must call `invalidateStorefrontCache` itself:
  `afterWrite` does not run for it.**
- Dev server for this worktree: usually `bun run dev --port 5175 --strictPort`; on 2026-12-14 the user ran it on 5173. Other worktrees use the
  same ports: check `lsof -nP -iTCP:<port> -sTCP:LISTEN` and the process's cwd before a browser check. Local account `admin` / `Password123!@#`;
  store "Toko Berkah", address, prefix `TB-`.
- `tests/backup-lock.test.ts` (from main) sometimes times out in a full `bun run test` under load and logs about 14 intentional "uncaught
  exception" stacks (it calls every shopkit RPC without arguments). Under load a few starter tests can time out at 5 s; rerun those files
  before suspecting a lock bug.
- Berdu trial store used for research: `berkah.berdu.pw` (dummy data listed at the end of `research/berdu-notes.md`). Import sample columns
  are written in SPEC.md ("Import and export"); sample files were downloaded to a session scratchpad only.
- `usecase/donations` uses `wilayah.id` through a cached Worker proxy (`src/features/donations/region.ts`); `wilayah.id` sends no CORS headers.
  The wilayah app (`usecase/wilayah`, release `wilayah/v0.1.0`) is meant to offer a compatible shape: export `/api/v1/export/districts.json`,
  version `/api/v1/version.json`, details in its `docs/wilayah/SPEC.md` ("Files"). Its search endpoint is rate limited; sync uses export only.
- Reusable pieces across branches: nothing on `main` or other branches provides Indonesian region data, courier rates, carts, or customer
  accounts. Paket A references: reviews, consent bar, Meta and GA4 (`usecase/kioslink`), TikTok tag (`usecase/donations`, commit `d3d878b177`,
  no longer in its tree), sitemap (`usecase/urunjawab`, `usecase/blog`). Reusable: R2 media (`usecase/event` `src/features/event/media.ts`,
  `app/image.ts`), Duitku (`usecase/event`, `usecase/infaqlink`, `usecase/donations`), QRIS matching (`usecase/qris-bridge`), `mail` plugin
  (`main`), password and attempt helpers (`src/features/auth/server.ts`).
- Local sample data notes describe the computer they were made on; another computer starts with its own:
  - WSL (2026-12-22): `shopkit.poList` on, group Gold, periods "Seri Kisah Nabi, cetakan 3" (shown in store), "Uji tindak lanjut", "Uji email",
    "Laporan uji", and "Uji variasi dan kuota kecil" (payment open, order `261222000004` for 5 of 12 unpaid), reseller Toko Buku Al Hikmah
    (`alhikmah@example.com` / `Agen-Rahasia-1`).
  - macOS: synced to region version `20260213-2cd4808e`; store address Karang Pilang, Kota Surabaya, 60222; courier "Kurir Toko" (all Indonesia
    30.000/kg, Jawa Timur 15.000/kg, Kota Surabaya flat 10.000); Ambil di Toko on; staff `kasir` (limited); pages Tentang Kami, Cara Order,
    Khusus Agen; bundle Paket Outfit Santai; digital product Ebook Resep Nusantara (paid order `TB-261213000008`); customer Dewi Lestari
    (`dewi.reseller@example.com` / `Dewi-Reseller-2026`, group Agen); open reseller signup; Checkout Tertinggal (Rina Wati); `TB-261213000009`
    (unpaid online order, fake Duitku key); mail off (no SMTP). Orders `TB-261213000001` (Kaos L/Putih + 2 Topi, Kurir Toko, transfer, kode
    unik 130, reported, confirmed Terbayar, shipped in two parts JNE REG `JNE0012345678/9`, Semua Sampai, returned 1 Topi `JNE-RTR-001` Retur
    Diterima with stock back), `TB-261213000002` cancelled, `TB-261213000003` (Dewi) expired, `TB-261213000004` (Rina) edited (2 Topi + Kaos
    M/Hitam, unpaid), `TB-261213000005` (`wati@example.com` / `Rahasia-Toko-123`), `TB-261213000006` (guest Rina, 3 Tote Bag, Buka Toko +
    Gratis Ongkir, paid and refunded Rp94.611), `TB-261213000007` (from draft `DR26121301`, Budi, 2 Topi normal Rp45.000: before drafts used
    reseller prices), `TB-261214000001` (Uji Pre Order, Tote + Topi, paid 14 Dec 2026, ready 28 Dec). Budi Bisa Login
    (`Budi-Rahasia-1`, group Agen, Topi Rp38.000). Discounts Buka Toko (`BUKA10`, 10% max Rp20.000, min Rp50.000) and Gratis Ongkir (automatic,
    min Rp100.000). Payments: BCA/Mandiri, kode unik add up to 500, COD on. Products: Kaos Polos Katun (`P-30JdI`, 2×2 variations, category
    "Atasan") + two catalogs; Topi Baseball Bordir (harga coret); Tote Bag Kanvas (grosir ≥10, 14-day pre-order); Jaket Hoodie Fleece (stok 0).
    Pre Order is on locally.
- Tailwind in dev does not see classes from files created while the server runs: restart the dev server.
- ego-browser cannot resize the viewport; for mobile checks use Playwright's Chromium, installed outside the repository.
- zsh: in `git show "${B}:path"` keep the braces; `$B:s...` is read as a zsh modifier.
