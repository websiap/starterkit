# F16 Paket B: build notes for 16a and 16b

Goal: every order has one correct turnover row, and points follow from it, over the turn of a year.

Status: not started. Rules: SPEC.md, "Paket B", from "The base" to the end of "Stage 1" (it wins over this file). Steps and exits: PLAN.md, Phase 16.
Line numbers below are of commit `7d02cbc37b`; find the function by name if they moved. Table and column names here are a design, not built yet:
change them when the code asks for it, and write down why in PLAN's log.

All paths are in `src/features/shopkit/`. Everything runs in the Durable Object, inside the transaction of the change that caused it.

## 16a. Turnover and the one door

### Files

- `turnover.ts`: pure functions, no SQL. `netOf(facts)`, `arrivedDay(facts, zone, arrivalDays)`, `readyAt(...)`. Days with `dayIn`, `dayStart`, `addDays` from
  `report.ts` (not the other `dayStart` in `order-admin.ts`); the zone is the setting `shopkit.timezone`.
- `settle.ts`: `settleOrder(sql, orderId, now = Date.now())` and `recount`. No `await`, no transaction of its own.
- Settings in `settings.ts`, hidden: `shopkit.arrivalDays` (3 to 60, default 14), `shopkit.waitDays` (0 to 60, default 7).

### Data: migration `shopkit_0043_turnover`

`shopkit_turnover`: `order_id` (primary key, references `shopkit_orders`, cascade), `customer_id`, `group_id` (both may be null), `paid_day` (`YYYY-MM-DD`), `net` (≥ 0),
`earns` (0/1), `period_id` (null until 16b), `ready_at` (ms, null: not known yet), `ready` (0/1). Indexes: `(customer_id, period_id)`, and
`(ready_at) WHERE earns = 1 AND ready = 0 AND ready_at IS NOT NULL`, so a store without points gets no alarm from it. No backfill: a migration that
writes a row per old order costs the day's write limit.

**`upgrade.test.ts` breaks with every new migration**: it takes all migrations not in `ADDED_IN_0_2_0` for old ones. Make a list of what is new after 0.2.0,
leave it out of the 0.1.1 set too, and add an upgrade from 0.2.0 (TC-64).

### What `settleOrder` does

1. Read the order and its turnover row. **`paid_at IS NULL` means it was never Terbayar: stop.** `markPaid` sets `paid_at`, and so do the two branches of
   `applyTransaction` that go straight to Ingin Refund. Nothing ever clears it, and Batalkan Refund keeps it. Do not use `payment_status` for this.
2. No customer and no row: stop. A row whose customer was deleted keeps following its order.
3. **Fixed at the first time**, then only read from the row: `group_id` (`shopkit_customers.reseller_group_id` now), `paid_day`, `earns`, `period_id`. In 16a `earns` is 0.
4. `net`, always from the order as it is now:
   - goods = `subtotal` − the sum of `shopkit_order_discounts.amount` where `shipping = 0`, at least 0;
   - shipping paid = `shipping_cost` − the discounts where `shipping = 1`, at least 0 (as in the `refund` case of `paymentAction`);
   - refunds = `orders.refund_amount` + the sum of `shopkit_order_items.refund_amount` (`itemRefunds`). They do not overlap: a whole refund leaves out what products got back;
   - held = `total` − refunds. If held ≤ shipping paid + max(0, `unique_code`): net = 0;
   - else net = max(0, min(goods, `total` − `unique_code` − shipping paid) − refunds).
   `unique_code` is negative when the store takes it off the total. `applyTransaction` sets it to 0 and lowers `total` before `markPaid`.
5. Ready. If the row says `ready = 1`, it stays. If its stored `ready_at` ≤ `now`, it became ready before this change, also when the alarm is late: set it to 1.
   Otherwise compute `ready_at` again from the order, and `ready = ready_at ≤ now`.
6. Write only when something differs.

`ready_at` = the start of day (arrived day + `waitDays` + 1). Arrived day, from the SPEC's table:

| Status | From |
|---|---|
| `refund_requested` (any shipping) | null |
| `delivered` | the latest `delivered` row in `shopkit_order_events` (there is no column for it) |
| `shipped` | latest `shopkit_shipments.created_at`, plus `arrivalDays` |
| `none` (digital) | `paid_at` |
| `return_received` | `shopkit_returns.received_at` |
| `refunded` with `unshipped`, `packed`, or `partial` | the latest `refunded` event |
| anything else | null |

Never earlier than `paid_at` (Bayar di Tempat is often paid after delivery).

### Where to call it

At the end of the transaction, once, when the action succeeded; not inside `markPaid`, whose callers change more afterwards. `paymentAction` and
`shippingAction` return from inside a `switch`: move the body into an inner function and settle after it.

| Function | File | Matters from |
|---|---|---|
| `paymentAction` (229), `shippingAction` (384) | `order-admin.ts` | 16a |
| `applyTransaction` (93), every branch that changes the order | `online.ts` | 16a |
| `requestRefund` (334) | `orders.ts` | 16a |
| `createOrder` (106), `reportPayment` (299), `cancelOrder` (320) | `orders.ts` | 16g; call it now, it costs one read |
| `editOrder` (595) | `order-admin.ts` | 16g; the same |
| `expireDue` (75) | `expiry.ts` | 16g; the same |
| `finalizeDraft` (90) | `drafts.ts` | 16g; the same |

`deleteCustomer` (`customers.ts`) sets `customer_id` to null in turnover, as it does for orders. `refreshPoResults` is the pattern to follow, not a list to copy:
it is not called on shipping changes. Before the step is done, run `rg "UPDATE shopkit_orders SET"` and `rg "refund_amount ="` again and account for every hit.

### `recount`

`recount(sql, { afterId, limit, fromDay }, now)` settles many orders in order of id and returns the last id. It must give what the calls gave: that is the check.

## 16b. Points

### Files

- `ledger.ts`: the only code that inserts into a ledger table. `amountOf` (the last row's `after`, or 0) and `post`. It takes a table from a fixed
  list, never from input. Balance and commission use it later, so keep points' rules out of it; build only what points need.
- `points.ts`: periods, `settlePoints`, closing, Ubah Poin, settings. Called by `settleOrder` after the turnover row is written.

### Data: migration `shopkit_0044_points`

- `shopkit_point_periods`: `first_day`, `last_day` (null: no end), `usable_until` (day, null: does not expire), `rupiah_per_point`, `closed_at`. Index `(first_day, last_day)`.
- `shopkit_point_entries`: `customer_id` (null after deletion), `period_id`, `delta` (not 0), `after`, `kind`, `order_id`, `reason`, `actor_id`, `at`. Indexes
  `(customer_id, period_id, id)` and `(period_id, customer_id)`. **`after` is per customer and period**, not per customer. Kinds now: `order`, `staff`, `expire`, `carry`; 16c adds the redemption's.
- `shopkit_settle_jobs`: `kind` (primary key), `from_day`, `after_id`: work done in batches by the alarm.

(Built in 16b: `settleOrder` takes optional `{ countFrom }` for the `count` job and closes an expired period before marking `ready = 1` or applying a post-closing refund; `shopkitSavePointSettings` also validates/saves `arrivalDays` and `waitDays`, restricts `pointsFrom` to today / 1 January of this year / unchanged stored date, drops pending `count`/`rate` jobs when switched off, and queues a batched `rate` job when rate changes on an empty open period; `usable_until` is inclusive — closes at the start of the day after it; `shopkitAdjustPoints` is wrapped in `rescheduled` and allows positive deltas on negative balances; `ledger.ts` accepts an optional `minAfter` check.)

Settings (hidden): `shopkit.points`, `pointsFrom` (day), `pointsFor` (everyone, or groups and "tanpa grup"), `pointsPer`, `pointsWhen` (arrived or paid), `pointsYearly`,
`pointsUntil` (month and day).

### Rules

- **Earns**: points are on, `paid_day` ≥ `pointsFrom`, the customer's `type` is `login`, and the group is chosen. Fixed in the turnover row.
- **Period**: found or made when the first earning row needs it. Yearly: 1 January to 31 December of `paid_day`. It keeps `rupiah_per_point` and `usable_until` of
  that moment; a changed setting updates a period only while it has no entries.
- **Points of an order's customer and period**: target = floor(sum of `net` where `earns = 1 AND ready = 1` ÷ `rupiah_per_point`); given = the sum of `delta` of kind `order` in
  that period; post target − given when it is not 0. Never add up points per order. "Tertunda" is the same with the waiting rows included, minus target.
- `pointsWhen` = paid: `ready_at` = `paid_at`.
- **Usable** = max(0, the sum over periods still usable on this day). Judge by the date, not by `closed_at`: the alarm may be late. Spending takes from the
  positive period that ends first.
- **Closing** a period, one customer at a time, and safe to run twice: waiting rows get the new period's id; what is above zero gets an `expire` row; what is below gets a
  `carry` row up to 0 and the same amount as `carry` in the new period; then settle the new period. After closing, a refund changes `net` only.
  If `settleOrder` meets an order of a period past its day that the alarm has not closed, it closes that customer first.
- **Switching on** writes `pointsFrom` and a job `count` from that day, also for "today" (orders paid earlier the same day). The job reads orders by id, 200 per
  step, and is the one place that may change `earns` and `period_id` of an existing row. It uses the group kept in the row, and today's group when there is no row.
- **A change of `arrivalDays`, `waitDays`, or `pointsWhen`** writes a job that settles the rows with `ready = 0` again.
- **Ubah Poin**: reason 5 to 200 characters, at most 1,000,000, the amount the staff member saw is sent along, not below zero.

### The alarm (`expiry.ts`)

- `scheduleAlarm`: add the earliest `ready_at` (with the partial index), the next closing, and "now" while a job or a closing has work left. `runAlarm`: one more part inside its
  `ctx.write`, with the same 200-row limit for each kind of work.
- **Methods that now move the alarm must be wrapped in `rescheduled`.** `shopkitOrderShippingAction` and `shopkitRequestRefund` in `plugin.ts` are not today.
- The alarm and `steps` do not trigger `afterWrite`. Points change nothing in the storefront's cache, so nothing is needed there.

### Db methods

| Method | Kind | Does |
|---|---|---|
| `shopkitPointSettings` | read | settings, and the running period |
| `shopkitSavePointSettings` | write, `rescheduled` | saves them, starts a job |
| `shopkitCustomerPoints` | read | per period: usable, Tertunda, last day; history, 20 per page |
| `shopkitAdjustPoints` | write | Ubah Poin |

The two writes go in `NON_STOREFRONT_WRITES` and `NON_DISCOVERY_WRITES` (`cache.ts`). Routes come in 16d (each with its rule in `permissions.ts`); tests call `database(env)` until then.

## Tests

- Helpers: `readyStore` and `BUYER` (`order.sample.ts`), `inMain`, `restored`, `dayOf` (`po.sample.ts`), `call`, `bootstrapAdmin` (`tests/helpers.ts`). The mail stays off without settings.
- **Time.** Shopkit's tests do not fake the clock: functions take `now`, and tests move `paid_at`, `created_at`, or an event's `at` with an `UPDATE` through `inMain`, then settle. Set the
  alarm with `state.storage.setAlarm(Date.now())` and run it with `runDurableObjectAlarm` (`notifications.test.ts`).
- **TC-31, written first.** A few orders of different kinds (transfer, Bayar di Tempat, digital, a PO List order, online through a faked Duitku answer as in `online.test.ts`). A
  random generator with a printed seed picks an order and an action, also actions that are refused. After each action compare all turnover rows, and from 16b
  the points, with what `recount` gives on the same data, then undo the recount (`transactionSync` that throws). Take one `settleOrder` call out and see it fail.
- TC-31 proves that no call is missing, not that the sums are right: both sides use `netOf`. **TC-32 and TC-33 therefore compare with numbers written by hand.**
  Include: a kode unik taken off, with a full refund and with Total Dikurangi Ongkir (0 both times); Ubah Total below the goods; a PO List product refunded alone, then the whole order.
- Run settle twice on every state: the second run writes nothing (`rowsWritten` of its cursors, or compare the rows).
- 16b: TC-35 with the zone Asia/Jakarta (the year turns at 17.00 UTC), TC-36 with the alarm late, closing run twice, and two periods open in January.

## 16c. Rewards (server side)

Goal: catalog, windows, redemptions, limits, bank/address privacy, `Poin Akan Hangus` and redemption emails. No admin screens (16d), no `/akun/poin` (16e), no balance.

Status: **in progress (2026-12-31; decisions 20 and 21 approved by the user).**

### Files

- `rewards.ts`: reward CRUD, window CRUD, redemption rules/state machine, privacy helpers (masking bank numbers, stripping personal data on customer deletion), `Poin Akan Hangus` alarm step (50 per step), redemption emails.
- `migrations.ts`: `shopkit_0045_rewards` (appended after pushed `0043` and `0044`; never edit `0043` or `0044`).
- `ledger.ts`: add `'redeem'` and `'redeem_refund'` (or `'redeem_return'`) to `PointEntryKind`; stays the sole writer.
- `points.ts`: `savePointSettings` checks `pointsUntil` against existing window end dates; `pointsDue`/`runPointsAlarm` include `Poin Akan Hangus`.
- `customers.ts`: `deleteCustomer` refuses while a redemption is `waiting` or `approved`, and erases bank/address snapshots (setting `customer_id = NULL`) once all are settled.
- `email-templates.ts`: add the 5 templates (`staff_redemption_new`, `redemption_approved`, `redemption_rejected`, `redemption_done`, `points_expiring`).
- `cache.ts`: add all new reward/redemption write RPCs to `NON_STOREFRONT_WRITES` and `NON_DISCOVERY_WRITES`.
- `plugin.ts`: add RPCs; wrap alarm-moving writes (`shopkitSaveRewardWindow`, `shopkitDeleteRewardWindow` if needed, etc.) in `expiry.rescheduled`.
- `settings.ts`: add hidden setting for schedule mode (`shopkit.rewardSchedule`: `'always' | 'windows'`, default `'always'`) and yearly max (`shopkit.rewardYearMax`: integer or 0/null for unlimited).
- `upgrade.test.ts`: add `shopkit_0045_rewards` to `ADDED_AFTER_0_2_0` and prove the `shopkit_point_entries` rebuild preserves existing rows, ids, and indexes.

### Data: migration `shopkit_0045_rewards`

1. Rebuild `shopkit_point_entries` to expand `kind` `CHECK` to include `'redeem'` and `'redeem_return'`, keeping exact column order, existing rows, ids, foreign keys, and both indexes (`shopkit_point_entries_customer_period`, `shopkit_point_entries_period`). Note: no `PRAGMA foreign_keys = OFF` needed when no other table references `shopkit_point_entries`.
2. `shopkit_rewards`: `id`, `name` (1–120), `points` (integer >= 1), `description` (text), `image` (R2 key or null), `stock` (integer >= 0 or null = unlimited), `visible` (0/1), `position` (integer), `requires` (`'none' | 'bank' | 'address'`), `created_at`, `updated_at`.
3. `shopkit_reward_windows`: `id`, `period_id` (FK `shopkit_point_periods(id)`), `name` (1–80), `first_day` (`YYYY-MM-DD`), `last_day` (`YYYY-MM-DD`, inclusive, >= `first_day`), `max_per_customer` (integer >= 1 or null = unlimited), `created_at`, `updated_at`. Index `(period_id, first_day, last_day)`.
4. `shopkit_redemptions`: `id`, `code` (unique, e.g. `RD-...`), `customer_id` (nullable after customer deletion), `reward_id` (FK `shopkit_rewards(id)`), `reward_name` (snapshot), `points_each` (snapshot), `qty` (integer >= 1), `points_total` (snapshot = `points_each * qty`), `window_id` (FK `shopkit_reward_windows(id)`, nullable for `'always'`), `limit_year` (TEXT `YYYY`: window's period year or request year), `status` (`'waiting' | 'approved' | 'done' | 'rejected' | 'cancelled'`), `requires` (`'none' | 'bank' | 'address'`), `bank_name` (nullable), `bank_number` (nullable), `bank_owner` (nullable), `address_json` (nullable snapshot of chosen address), `note` (note on `done`, e.g. transfer date / resi), `reject_reason` (reason on `rejected`, 5–200 chars), `actor_id` (last staff actor, nullable), `idempotency_key` (unique per customer when provided, stops duplicate retries), `created_at`, `updated_at`, `approved_at`, `done_at`, `rejected_at`, `cancelled_at`. Indexes: `(customer_id, status)`, `(status, id)`, `(customer_id, window_id)`, `(customer_id, limit_year)`.
5. `shopkit_redemption_points`: `redemption_id` (FK `shopkit_redemptions(id)` ON DELETE CASCADE), `period_id` (FK `shopkit_point_periods(id)`), `points` (integer > 0), PRIMARY KEY `(redemption_id, period_id)`. Tracks exactly how many points came from each period so partial-period closing returns work accurately.
6. `shopkit_point_expiry_notices`: `customer_id` (FK `shopkit_customers(id)` ON DELETE CASCADE), `period_id` (FK `shopkit_point_periods(id)`), `sent_at`, PRIMARY KEY `(customer_id, period_id)`. Ensures `Poin Akan Hangus` is sent once per customer and period (50 per alarm step).

### States and who may do what

- Customer (own session only; `staff_id !== null` refused with `"Masuk dengan akun pelanggan sendiri untuk melakukan ini."`; rate-limited 10 per customer per 15 min via `reserveAttemptKeys`):
  - **Create redemption** → `waiting` (`Menunggu`). Requires `shopkit.points === true`, valid `seen` matching current available total (`"Jumlahnya baru saja berubah. Muat ulang halaman."`), reward visible, stock sufficient, window open (first minute of `first_day` to last minute of `last_day` inclusive in store time zone), window/yearly limit not exceeded, required bank fields (bank, number, owner) or own address id (foreign address → 404). Takes points (through `ledger.ts`) and decrements stock in the same synchronous transaction. Optional `idempotency_key` returns the existing redemption without taking points/stock again.
  - **Cancel** (`Dibatalkan`): only own request (another customer → 404) while `waiting`. Gives stock back once; returns points per period (or voids closed period's share).
- Staff (permission enforcement in routes at 16d; RPCs take `actorId`):
  - `point.view`: list/get redemptions with **masked** bank number (e.g. `••••1234`) and no full address.
  - `point.redeem`: **Approve** (`waiting` → `approved`), **Done** (`approved` → `done` with note), **Reject** (`waiting` [and `approved`, see (b) below] → `rejected` with 5–200 char reason; gives stock back once, returns points per period or to the running period if closed); sees full bank number and address.
  - `point.manage`: reward & window CRUD, schedule mode & yearly max settings.
- Two staff acting at once: checked inside one synchronous transaction against current `status` (optimistic/atomic transition); the second gets 409 and writes nothing.

### Settling (a)–(f) from SPEC.md

- **(a) Which periods' points a redemption in a window may use (and in January when two periods are usable):**
  - SPEC line 827: *"In January two periods can be usable: spending takes from the one that ends first."*
  - **Settled (confirmed by `t7`):** Spending takes from **ALL** currently usable periods, soonest-ending first (`usable_until ASC NULLS LAST, id ASC`). A period below zero gives nothing; positive periods give points up to the overall usable total `max(0, sum(balance over usable periods))`. The window decides only when and how often.
- **(b) Redemption taking points from two periods on Ditolak / Dibatalkan (and Ditolak from Disetujui):**
  - SPEC lines 849–851: *"Ditolak and Dibatalkan give points and stock back. If their period has closed meanwhile, the points go to the running one when staff refused, and are void when the customer cancelled (the page says so before)."*
  - Handled per period using `shopkit_redemption_points` and `isPeriodUsable(period, today)` (by date, even when alarm is late): an open period gets its own share back; a closed period's share goes to the running period on `Ditolak` and is void on `Dibatalkan`.
  - **Settled (SPEC decision 20):** allow `Ditolak` from both `waiting` (`Menunggu`) and `approved` (`Disetujui`), never from `done`/`rejected`/`cancelled`; customer `Dibatalkan` stays `waiting` only.
- **(c) Which year "maximum per customer per year" counts (and requests vs qty):**
  - SPEC lines 843–845 & TC-40 (line 1133): *"Windows of 1 and 2 with 2 per year allow once mid-year and once at the end, or twice at the end, and no more."*
  - For yearly periods in window mode, `limit_year` = the window's period year (`period.first_day.slice(0, 4)`), so a period-2026 window in January 2027 counts toward 2026 as TC-40 requires. For `Kapan saja` mode and for **non-expiring (`yearly = false`)** periods, `limit_year` = calendar year of the request day in store time zone (`dayIn(now, timeZone).slice(0, 4)`). Refused and cancelled requests do not count.
  - **Settled (SPEC decision 21):** count **requests** (`count(*)`), not `SUM(qty)`.
- **(d) Points switched off, reward hidden/repriced, window changed/deleted, `Berlaku sampai` before window end:**
  - Points off (SPEC line 801–803, settled with `t7`): no new redemption requests, **no customer cancel**, and no `Poin Akan Hangus` emails; waiting/approved requests can still be answered by staff (returning points and stock on `Ditolak`).
  - Reward hidden/repriced (SPEC lines 841, 1030–1031): existing requests keep their snapshot (`reward_name`, `points_each`, `points_total`) unaffected; a reward with any request can be hidden, not deleted.
  - Window changed/deleted: overlapping windows in the same period are refused (SPEC line 845); a new window is accepted only for **this year or next year** (validated before creating any period row); a window for a running or next year whose period does not exist yet creates that period via `findOrCreatePeriod` (never overlapping); a window with any existing request cannot be deleted (409) or moved to another period; lowering `max_per_customer` blocks new requests beyond the new cap without touching existing ones.
  - Future empty period (settings change): `savePointSettings` updates every unclosed period with **no entries** that is either running or has not begun yet (`first_day > today`), so pre-creating a window for next year never freezes next year's rate/`Berlaku sampai`. When switching to **"tidak hangus"** (`yearly = false`): if the running period has entries, the earliest empty future period becomes the single open-ended period (`last_day = NULL, usable_until = NULL`); if the running period is empty and a future empty period has no windows, the future empty period is deleted and the running one becomes open-ended (if it has windows, switching is refused so periods never overlap).
  - `Berlaku sampai` before window end (SPEC line 821): `savePointSettings` checks only **editable** periods (unclosed periods with no entries that this save actually changes); periods that already have entries keep their own `usable_until`. `saveRewardWindow` validates bounds before creating any period row.
  - Reward stock snapshot (P2/P3): `shopkit_redemptions.stock_taken` records whether/how much stock was deducted (`0` when unlimited), so switching unlimited→limited never inflates stock on reject/cancel. `saveReward` requires matching `seenStock` whenever changing stock (409 `"Jumlahnya baru saja berubah. Muat ulang halaman."`).
- **(e) Customer deleted while a request waits:**
  - SPEC lines 1018–1020 & TC-63 (line 1156): `deleteCustomer` refuses while a redemption is `waiting` or `approved` (telling staff to settle it first). Once all are `done`/`rejected`/`cancelled`, deletion succeeds, sets `customer_id = NULL`, and erases `bank_name`, `bank_number`, `bank_owner`, and `address_json` from `shopkit_redemptions` (bank/address are kept until customer deletion, not cleared on `done`, so staff still have them if a transfer bounces).
- **(f) Refund making points negative while a request waits, and negative debt in one period during January:**
  - SPEC lines 831–833: points and stock were already taken at request time (line 847), so the refund takes the order's points back making the ledger negative; the waiting request stays valid and is never taken back from balance or delivered rewards. If later refused/cancelled while open, returned points offset the negative balance.
  - **Settled (confirmed by `t7`):** Use ONE shared helper `usablePointsOf(balances) = max(0, sum(balances))` in both `customerPoints` (`totals.usable`) and `redeemReward`. With `2026 = -10` and `2027 = +50`, both show and allow spending at most `40`.

### Alarm work: `Poin Akan Hangus`

- Runs inside `runPointsAlarm` (`expiry.ts`) only when `shopkit.points === true`, `sendsEmail(sql, 'points_expiring')`, and a store `origin` is available (from `shopkit.pointsOrigin` or latest order's `origin`):
  - For each unclosed yearly period where `today >= addDays(usable_until, -30)` and `today <= usable_until`:
  - `shopkit_point_periods` persists `warn_done_day`, `warn_pass_day`, and `warn_after_id` (added in unpushed `shopkit_0045_rewards`).
  - `pointsExpiringDue` reads **only** `shopkit_point_periods` (`O(periods)`, independent of customer count): it answers `now` only while a day's pass is unfinished (`warn_done_day !== today`), else `dayStart(addDays(today, 1), timeZone)` while `today < usable_until`, stopping at `usable_until`.
  - `sendPointsExpiringNotices` resumes an unfinished pass from `warn_after_id` (scanning chunks of 200 distinct customers via covering index `shopkit_point_entries_period(period_id, customer_id)` and sending up to 50 notices per alarm step), so earlier customers are not re-read. It loads open periods once outside the customer loop. When a pass reaches the end of the period, it writes `warn_done_day = today, warn_pass_day = NULL, warn_after_id = 0`.
  - Never sent to customers with `usableTotal <= 0`, invalid email, never twice, and never after closing day (`today > usable_until`, even when alarm runs late).
  - **Mail off / template off / no origin / no email:** `pointsExpiringDue` returns `null` (or skips those customers) so the alarm **never loops** and writes **no** fake notice row.
  - **Customer gets first points inside the 30-day window:** if today's pass already finished (`warn_done_day === today`), that customer receives one notice on the **next day's** pass (stopping at `usable_until`).
  - Otherwise `pointsExpiringDue` returns `dayStart(addDays(usable_until, -30), timeZone)` for upcoming periods.

#### Measured row costs (1,000 and 5,000 customers × 5 entries each, `shopkit_0045_rewards`)

| Query / step | 1,000 customers | 5,000 customers | Scaling |
|---|---:|---:|---|
| `pointsDue` (after day pass finishes) | 13 read / 0 written | 13 read / 0 written | `O(periods)` (was 8,018 read at 1,000 before fix C) |
| `sendPointsExpiringNotices` batch 1 (50 sent) | 2,030 read / 301 written | 2,030 read / 301 written | `O(batch)` |
| `sendPointsExpiringNotices` batch 2 (50 sent, resumed) | 2,012 read / 301 written | 2,012 read / 301 written | `O(batch)` |
| `sendPointsExpiringNotices` full day pass (all told) | 8,016 read / 1 written | 40,036 read / 1 written | `O(entries)`, once per day (last 30 days) |
| `usablePeriodsOf` (1 customer, 5 entries) | 3 read / 0 written | 3 read / 0 written | `O(open periods)` |
| `closingStep` (1 batch of 200 on Feb 1) | 7,415 read / 600 written | 31,415 read / 600 written | Scans period per batch (once a year) |
| `countStep` (1 batch of 200) | 5,816 read / 1,001 written | 5,816 read / 1,001 written | `O(batch)` |
| `readyStep` (1 batch of 200) | 4,216 read / 401 written | 4,216 read / 401 written | `O(batch)` |
| `dueReadyStep` (1 batch of 200) | 4,213 read / 400 written | 4,213 read / 400 written | `O(batch)` |
| `rateStep` (1 batch of 200) | 2,617 read / 1 written | 2,617 read / 1 written | `O(batch)` |

`EXPLAIN QUERY PLAN` for `EXPIRING_CUSTOMERS_SQL`: `SEARCH shopkit_point_entries USING COVERING INDEX shopkit_point_entries_period (period_id=? AND customer_id>?)`, then primary-key lookups on `shopkit_point_entries`, `shopkit_customers`, and covering autoindex lookup on `shopkit_point_expiry_notices`.

### Privacy & bank/address rules

- Bank fields stored only when `requires === 'bank'`; address snapshot only when `requires === 'address'`.
- Never logged, never put in `shopkit_customer_events` or `shopkit_order_events`, never sent in emails to staff or anyone else.
- List view / `point.view` returns masked number (`••••` + last 4 digits, or `••••` if ≤ 4 digits) and no full address; full values only for `point.redeem` detail and the owning customer.
- Another customer's request or saved address answers `null` (mapped to 404).

### Planned Db methods (16c)

- Rewards & windows (admin): `shopkitListRewards`, `shopkitSaveReward`, `shopkitDeleteReward`, `shopkitListRewardWindows`, `shopkitSaveRewardWindow`, `shopkitDeleteRewardWindow`, `shopkitSaveRewardSchedule` (rescheduled if needed).
- Customer: `shopkitStoreRewards` (read: available rewards, usable points, next window, own requests), `shopkitRedeemReward` (write, rescheduled), `shopkitCancelRedemption` (write, rescheduled).
- Staff: `shopkitListRedemptions` (read, masked bank when `!full`), `shopkitGetRedemption` (read, masked when `!full`), `shopkitActRedemption` (write, rescheduled).

### Planned tests (16c)

- Red-first tests in `rewards.test.ts`: TC-39 (concurrent points, stock, window limit, yearly limit, idempotency key/double-click), TC-40 (windows 1 & 2, max 2/yr), TC-41 (refuse/cancel refund once, closed-period refuse→running vs cancel→void, two-period split where only one closed), all state transitions & concurrent staff actions, window inclusive first/last minute edges in store time zone, points-off behavior, privacy (bank masking, no leaks in events/emails/logs, 404 for foreign request/address, `staff_id !== null` refused), emails (once each, off when disabled/mail off, `Poin Akan Hangus` 50-per-step batching, skip `<= 0`, skip past closing), customer deletion refusal & personal data scrub, `upgrade.test.ts` rebuild proof with existing rows/ids/indexes + `ADDED_AFTER_0_2_0`, extended randomized fuzz test (6 seeds in suite, 60+ sweep by hand), 5 shifted clocks (`2026-12-31 23:59`, `2027-01-01 00:01`, `2027-01-31`, `2027-02-01`, `2028-02-29`), and 6+ intentional rule breaks.

## 16d Part 1: admin API, permissions, pacing, refund preview, deletion, exports

Status: **complete (2026-12-31).** No React screens, menus, or cards yet (Part 2).

- **Migration `shopkit_0046_count_pacing`** (appended after pushed `0043`–`0045`): adds `next_at`, `day`, `done_today`, `done_total`, `total` to `shopkit_settle_jobs`, and partial index `shopkit_orders_paid_at ON shopkit_orders(paid_at) WHERE paid_at IS NOT NULL`.
- **Permissions** (`permissions.ts`): `point.view`, `point.redeem`, `point.edit`, `point.manage` (exact SPEC labels); `VIEWS` includes `point: 'point.view'`; no limited staff gets any by default; every new route has a rule (guarded by `staff.test.ts` and `points-admin.test.ts`).
- **Contract** (`points-contract.ts`): `parseRewardPayload` (`seenStock` required on `PUT /rewards/[id]`; validates `image` with `MEDIA_KEY`, single validator reused by `saveReward`), `parseRewardsOrder` (requires exact full list of reward IDs; 409 otherwise; `PUT /rewards/[id]` never touches `position`, new rewards go last), `parseRedemptionAction` (`seenStatus` required on `POST /redemptions/[code]`), `parseAdjustPointsPayload` (rate-limited 10/15m per customer in `adjustPoints`), `parseRefundPreview`.
- **Media & cleanup**: `unusedMedia` (`products.ts`) now includes `shopkit_rewards.image`; `saveReward`/`deleteReward` return `unusedImages` and `rewards/[id].ts` calls `removeUnused`; `POST /api/admin/shopkit/media` accepts `point.manage`; `deleteResellerGroup` strips the deleted group id from `shopkit.pointsFor`.
- **Privacy**: `formatRedemption` masks `bankNumber` and hides `bankOwner` (`null`) and `address` (`null`) whenever `!full` (including staff `Login Sebagai Pelanggan`). `listRedemptions` ALWAYS passes `full = false` and excludes bank/owner/address from search `q`. `GET /redemptions/[code]` and `GET /export/redemptions` return full bank/owner/address ONLY for `point.redeem`.
- **Points off (F1)**: `GET /redemptions`, `GET /export/redemptions`, and `HomeView.redemptionsWaiting` stay open while off only when a request is `waiting` or `approved` (`hasOpenRedemption`); finished requests' detail returns `404` while off.
- **Refund preview (V1, N1)**: `POST /orders/[number]/refund-preview` requires only `order.refund` (per SPEC) and omits `currentBalance`/`nextBalance` unless `point.view` is granted. `pointsMinus` measures only how much THIS refund pushes the signed usable total across ALL open/unclosed periods further below zero: `max(0, min(0, usableBefore) - (usableBefore - pointsLost))`.
- **Deletion**: `GET /customers/[code]/delete-info` (`customer.delete`) reuses `deleteBlockReason` with `deleteCustomer` and returns `{ canDelete, reason, waitingRedemptions, pointsLost }`.
- **Paced count job (J1)**: `COUNT_BATCH = 200`, `COUNT_STEP_MS = 60_000`, `COUNT_DAILY_LIMIT = 8_000`; `pointsDue` returns `countJob.next_at ?? now` so order expiry, POs, mail, and ready points are never delayed; hitting the daily cap jumps `next_at` to `dayStart(addDays(today, 1), timeZone)` with zero no-progress wakeups; new orders paid during the job are counted once. Switching off mid-count replaces `'count'` with `'count_stopped'` (ignored by `pointsDue` and `busy`, exposed as `countStopped` on `GET /points`, cleared on next start/finish) so no more points accrue while off and the screen can tell staff the prior count did not finish; switching back on with `1 Januari` resumes without double-counting, with `hari ini` leaves earlier orders uncounted.
- **Exports**: `points` and `redemptions` added to `exports.ts` / `export/[kind].ts` (`data.export` + `point.view`; full bank only with `point.redeem`), keyset-paged in chunks of 500 up to 50,000 rows, formula-safe via `table-file.ts` (duplicate loops removed from `exportTable`).

### Measured row costs (1,000 customers, 5,000 paid orders, 1,000 redemptions)

| Query / route | Rows read | Rows written | Notes |
|---|---:|---:|---|
| `GET /points` (`pointSettings`) | 14 | 0 | Constant |
| `GET /points/count-preview` (`countPreview`) | 5,002 | 0 | Covering partial index `shopkit_orders_paid_at` |
| `GET /rewards` (`listRewards`) | 3 | 0 | Constant per reward |
| `GET /rewards/schedule` (`rewardSchedule`) | 2 | 0 | Constant |
| `GET /redemptions` page 1 (no `q`) | 1,040 | 0 | Dropped unused `LEFT JOIN` from `count(*)` (was 2,040) |
| `GET /redemptions?q=` | 4,000 | 0 | Scans 1,000 requests with customer join for `LIKE` |
| `GET /redemptions/[code]` | 2 | 0 | Unique index |
| `GET /home` `redemptionsWaiting` | 1,000 | 0 | Counts `waiting` index rows (only when `point.view` & on/any) |
| `GET /customers/[code]/points` | 23 | 0 | Paginated 20/page |
| `GET /customers/[code]/delete-info` | 14 | 0 | Uses indexes |
| `POST /orders/[number]/refund-preview` | 11 | 0 | Uses `order_id` PK + `netOf` |
| `exportPointsPage` (500 rows) | 1,501 | 0 | Keyset `id > ?` |
| `exportRedemptionsPage` (500 rows) | 1,001 | 0 | Keyset `id > ?` |

## 16d Part 2: admin screens

Status: **complete (2026-12-31).** All admin screens built using existing Shopkit patterns (`SectionNav`, `ImagesField`, `ExportMenu`, `Sheet`, `AlertDialog`, `Dialog`, `Tabs`).

- **Access state without public-page cost**: `GET /api/admin/shopkit/access` returns `{ ...access, pointsOn, pointsOpen }` (`pointsOpen = pointsOn || hasOpenRedemption`); `access-client.ts` exposes `pointsOn()`, `pointsOpen()`, `refreshAccess()`, and `usePointsState()`. `client.ts` hides `/admin/customer` when `target === '/admin/customer/redemption' && !pointsOpen()`, and `CustomerList.tsx` shows `CUSTOMER_LINKS` only while `pointsOpen()` (keeping TC-30 identical while off).
- **Screens**: `admin/PointsSettings.tsx` (`/admin/app/points`, always listed under Apps; off view + tabs Aturan, Hadiah, Jadwal; `today` and `timeZone` added to `PointSettingsView`), `admin/RedemptionList.tsx` (`/admin/customer/redemption`), `admin/RefundPointsWarning.tsx` (debounced 350 ms, `AbortController`, silent on error/closed/unchanged), `Home.tsx` (`redemptionsWaiting`), `CustomerList.tsx` (`points` export when `pointsOn()`), `CustomerDetail.tsx` (Poin card + Ubah Poin + delete-info dialog using `AlertDialog`), and pure helpers in `admin/points-ui.ts` (tested in `points-ui.test.ts`).
- **Browser check (port 5197, throwaway copy)**: 48 initial screenshots + `-v2` review pass across 1280 and 360 px (light and dark), 0 console/page errors, 0 360 px overflows. Visual fixes after inspecting screenshots: sticky header/footer in `RewardDialog`, masked bank line wrapping on its own line at 360 px, inline `<p>` wrapper for `Alasan ditolak` and stopped-count `AlertDescription`, and phone-stacked button rows on `RewardsTab` / `ScheduleTab` (verified with 60-char reward name, `1.000.000` points/stock, and `Disembunyikan` badge).
- **Review fixes (P1–P8)**: `customerPoints` always includes the running period (`running: true`, `periodId: null` projected without writing when no row exists yet); `AdjustPointsDialog` defaults to the running period, warns on older open periods, and auto-refreshes `seen` on 409 while keeping typed text; `Masa tunggu` hidden for `"Setelah pesanan dibayar"`; plain shop-owner copy throughout (`Belanja per poin`, `Diubah staf`, `dikembalikan`, `catatan poin`, `Data yang diminta`, number example via `pointsExampleHint`, `Saldo berjalan` shown only when different from `Bisa dipakai`, no `"baris ditulis"` / `"di latar belakang"`); warning alert when `"Berdasarkan jadwal"` has 0 windows; `point.view`/`point.edit` hints mention `Lihat pelanggan`; `OffView` states honestly that picking `"Hari ini"` stops a prior count. Also checked live running count bar (`200 dari 450 order selesai`), stopped count notice, and PO-item `OrderItemRefund` warning in Chromium (1280 & 360 px).

### Page row costs (before vs after 16d Part 2)

Measured on a fresh `poShop` DB (1 order, 1 customer, 20 point entries when on; 0 extra writes on all reads):

| Page / API | Before | After (points off) | After (points on) | Notes |
|---|---:|---:|---:|---|
| `GET /access` (session load) | — | +2 read | +2 read | `pointsEnabled` + `hasOpenRedemption` |
| Home (`GET /home`) | 9 read | +2 read | +3 read (+waiting rows) | 0 extra without `point.view` |
| Customer detail | 6 read | +0 read | +105 read (`customerPoints`, 20 entries) | 0 extra without `point.view`; delete dialog adds +9 read only when opened |
| Order detail | 8 read | +0 read | +0 read | `refund-preview` (2 read; 11 at 1k/5k/1k scale) runs only when Refund dialog opens |

## 16e Part 1: `/akun/poin` and customer API

Status: **complete (2026-12-31).** Part 2 (upgrade from 0.2.0, restored backup, TC-65 rows, release notes, whole-flow proof) not started yet.

- **Migration `shopkit_0047_store_points_indexes`** (appended after pushed `0043`–`0046`): `shopkit_point_entries_customer_id (customer_id, id DESC)` and `shopkit_redemptions_customer_id (customer_id, id DESC)` so paginated history and requests on `/akun/poin` never scan all entries of a customer.
- **Single availability rule** (`points-contract.ts`): `rewardAvailability(...)` and `parseRedeemPayload(...)` are shared by `storeRewards()` and `redeemReward()` (parity checked across 40 randomized states in `store-points.test.ts`).
- **Routes & page**:
  - `routes/public/akun/poin.tsx`: 404 while points off, `302 /akun/masuk?next=%2Fakun%2Fpoin` when signed out, `cacheControl: 'private, no-store'`, `noindex: true`, no `tags` (`Referrer-Policy: strict-origin`).
  - `routes/public/akun/index.tsx`: calls `shopkitPointsSummary(hash)` and shows the `Poin Loyalitas` link card when non-null (`cacheControl: 'private, no-store'`).
  - `routes/api/shopkit/points/index.ts` (`GET`, `POST`) and `routes/api/shopkit/points/[code].ts` (`DELETE`): `access = 'public'`, `Cache-Control: private, no-store`, same-origin JSON writes, `idempotencyKey`, rate-limited 10/15m, `mailDeliverSoon(c)` on 201, foreign code → 404.
  - `site/PointsPage.tsx`: storefront island (`"kamu"` tone, exact SPEC negative-balance wording with Unicode minus `−`, expiring-soon banner, open periods with `Berjalan` badge, schedule & limits, rewards grid with per-reward block reason, 2-step `RedeemDialog` with `idempotencyKey` and 409 state-preserving refresh, paginated requests 20/page with `Batalkan` closed-period void warning, paginated history 20/page with `Pesanan` label and no staff usernames, staff `"Login Sebagai Pelanggan"` read-only banner with masked bank/hidden address/no action buttons).
  - `admin/RedemptionList.tsx`: opens `?code=` from the `staff_redemption_new` email link (`/admin/customer/redemption?code=<RD-XXXX>`).
- **Privacy & optimization** (`rewards.ts`): `storeRewards` drops `hasRequests` per-reward scan, drops `LEFT JOIN shopkit_customers`, batches `window_id` names and `order_id` numbers, uses `LIMIT 21` (`hasMore`) instead of `count(*)`, skips `users` join on history (no staff usernames), and queries `shopkit_customer_addresses` only when `!session.isStaff` and a visible reward has `requires === 'address'`.

### Measured row costs (200 entries, 100 orders, 50 requests, 20 rewards)

| Call | Rows read | Rows written | Notes |
|---|---:|---:|---|
| `pointsSummary` (`/akun`, points off) | 0 | 0 | Cached `shopkit.pointsEnabled` setting; zero reads on public storefront pages |
| `pointsSummary` (`/akun`, points on) | 9 | 0 | Only on private `/akun` (+2 for `canCustomerEarnPoints` group/type check) |
| `storeRewards` (`/akun/poin`) | 176 | 0 | Down from 1,128 → 628 → 170 → 176 after R4/R6 (`< 200`) |
| `redeemReward` (1 request) | 120 | 12 | Atomic points + stock + request + allocation |

### Review fixes R1–R8 (2026-12-31)

- **R1 (`seenPoints`, `seenRequires`)**: `parseRedeemPayload` requires both and `redeemReward` returns 409 before validating bank/address fields if either changed. `RedeemDialog` refreshes `usable`, `addresses`, and reward fields on 409/422/404; when missing/hidden, out of stock, or blocked by schedule/limit, it shows only `Tutup`.
- **R2 (`seenVoidedPoints`)**: `DELETE /api/shopkit/points/[code]` passes optional `?seenVoidedPoints=`; `cancelRedemption` returns 409 with `voidedPoints` without changing rows if a period closed meanwhile. Dialog updates the warning and asks again, or closes and refreshes when already approved/rejected.
- **R3 (`safeNextPath`)**: `customer.ts` blocks `//`, `/\`, backslashes, control chars, whitespace, and foreign origins (tested); used by `AccountForms.tsx`.
- **R4 (`canEarn`, negative summary)**: `canCustomerEarnPoints` (`points.ts`) drives `pointsSummary` and `storeRewards` (`nextPointIn: null` when ineligible); `/akun` and `/akun/poin` tell non-earners clearly while keeping existing points usable. Negative balance card reads `Menutup minus` to match the alert.
- **R5 (qty & stock errors)**: `#redeem-qty` can be cleared while typing; `> 1000` says `Jumlah maksimal 1.000 per penukaran.`; stock `> 0` below `qty` says `Stok tersisa N.`.
- **R6 (history period names)**: `storeRewards` returns `period` per entry; `/akun/poin` and admin `CustomerDetail.tsx` prefix `Saldo` with the period name whenever more than one period appears.
- **R7 (copy & badge)**: `Diubah toko`, `Tertunda` note derived from `when`/`waitDays`, `berlaku sampai ... Tukarkan paling lambat tanggal itu`, `limitYear` named on yearly limits (`Batas penukaran tahun 2026 sudah tercapai.`), neutral `Dibatalkan` badge, and admin `AdjustPointsDialog` states that the reason appears on the customer's history.
- **R8 (`?page=99` / `?rpage=99`)**: empty out-of-range pages show `Kembali ke halaman 1`.

## 16e Part 2: Proof of Stage 1 (TC-62, TC-64, TC-65, TC-66)

Status: **complete (2026-12-31).** Fixes made during proof: `email-templates.ts` (`points_expiring` inclusive wording `"paling lambat"` instead of `"sebelum tanggal itu"`, test-first in `stage1-proof.test.ts`), and `admin/RedemptionList.tsx` (`Dibatalkan` badge changed from red `destructive` to calm neutral `secondary` + `text-muted-foreground` to match `site/PointsPage.tsx`, caught while inspecting `berdu-1280-06-admin-redemptions.png`).

### TC-62 permissions matrix (every Paket B admin route)

Column legend: `none` = limited staff with `[]`, `view` = `point.view`, `redeem` = `point.redeem` (includes `point.view`), `edit` = `point.edit` (includes `point.view`), `manage` = `point.manage` (includes `point.view`), `refund` = `order.refund`, `export` = `data.export` + `point.view`, `del` = `customer.delete`, `all` = full access (`full: true`). Unauthenticated and customer sessions receive `401` on all rows below. Verified automatically by `points-admin.test.ts` (including `import.meta.glob` guard ensuring no route file is omitted).

| Method & Route (`/api/admin/shopkit/…`) | none | view | redeem | edit | manage | refund | export | del | all |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `GET /points` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `PUT /points` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `GET /points/count-preview` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `GET /rewards` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `POST /rewards` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `POST /rewards/order` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `PUT /rewards/[id]` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `DELETE /rewards/[id]` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `GET /rewards/schedule` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `PUT /rewards/schedule` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `POST /reward-windows` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `PUT /reward-windows/[id]` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `DELETE /reward-windows/[id]` | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |
| `GET /redemptions` (always masked) | 403 | **OK** | **OK** | **OK** | **OK** | 403 | **OK** | 403 | **OK** |
| `GET /redemptions/[code]` (full only w/ `redeem`/`all`) | 403 | masked | **full** | masked | masked | 403 | masked | 403 | **full** |
| `POST /redemptions/[code]` | 403 | 403 | **OK** | 403 | 403 | 403 | 403 | 403 | **OK** |
| `GET /customers/[code]/points` | 403 | **OK** | **OK** | **OK** | **OK** | 403 | **OK** | 403 | **OK** |
| `POST /customers/[code]/points` | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | 403 | **OK** |
| `GET /customers/[code]/delete-info` | 403 | 403 | 403 | 403 | 403 | 403 | 403 | **OK** | **OK** |
| `POST /orders/[number]/refund-preview` (no balance w/o `point.view`) | 403 | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | **OK** |
| `GET /export/points` | 403 | 403 | 403 | 403 | 403 | 403 | **OK** | 403 | **OK** |
| `GET /export/redemptions` (full only w/ `redeem`/`all`) | 403 | 403 | 403 | 403 | 403 | 403 | masked | 403 | **full** |
| `POST /media` (shared; also accepts `product.*`, `settings.shipping`, `design.pages`) | 403 | 403 | 403 | 403 | **OK** | 403 | 403 | 403 | **OK** |

### TC-64 live upgrade & backups

- **Live upgrade from `shopkit/v0.2.0` (`7d02cbc37b`)**: seeded via `0.2.0` APIs on a throwaway copy (port 5198; limited staff `kasir`, PNG media, reseller group `Agen`, 4 products, bundle, `free_product` discount, 3 customers, 14 order states — note: PO List item-refund was NOT seeded in the live `0.2.0` HTTP script, covered by `turnover.test.ts` TC-32). Copied `.wrangler/state` to `HEAD`, started on port 5198:
  - Migrations `shopkit_0043_turnover`–`shopkit_0047_store_points_indexes` applied cleanly.
  - Zero byte-for-byte diffs (`DIFFS []`) on `reports/sales`, `orders`, `customers`, `export/orders?format=csv`, `export/customers?format=csv`, and all 14 public invoices; uploaded image returned `200` (70 bytes).
  - TC-30 confirmed while off: `/api/shopkit/points`, `/akun/poin`, `/redemptions`, `/export/points`, `/export/redemptions`, `/customers/:code/points` all `404`; `home` omits `redemptionsWaiting`; `access` reports `pointsOn: false, pointsOpen: false`.
  - Enabled `"sejak 1 Januari"` (`per: 10000`, `when: 'paid'`, `for: 'all'`, `yearly: true`): every customer matched independent raw SQL sum (`budi@demo.test`: 28 orders, net `2,169,916` → `216`/`216`; `siti@demo.test`: 30 orders, net `1,715,000` → `171`/`171`; `manual@demo.test`: `0`/`0`; guest `tamu@demo.test`: `0`/`0`).
- **Backups (`stage1-proof.test.ts`)**: `0.2.0` dump restored into empty DO + migrated cleanly (`orders: 1, customers: 1, turnover: 0, entries: 0`). Full `0.3.0` dump with closed+open periods, requests in all 5 states, running `count` job, and queued email restored with **all 9 Paket B tables** intact (`rowlessTables` contains 0 Paket B tables; `shopkit_point_expiry_notices` IS backed up so `Poin Akan Hangus` never resends). `mail_outbox` is intentionally in `mail`'s `rowlessTables`, so unsent queued emails are not restored (no duplicate re-send). Post-restore approve/reject-once/cancel-once, `count` job completion, and ready points all continued cleanly.

### TC-65 measured row costs (500 customers, 5,000 orders, 20 rewards, 500 redemptions)

| Operation | Read | Written | Index / note |
|---|---:|---:|---|
| Public product page (cold cache, off vs on) | 6 vs 6 | 0 vs 0 | Identical |
| Home (off vs on) | 5,006 vs 5,006 | 0 vs 0 | Identical |
| `/akun` (`pointsSummary`, off vs on) | 0 vs 9 | 0 vs 0 | Off uses cached setting |
| `/akun/poin` (`storeRewards`) | 83 | 0 | `< 200` (`shopkit_point_entries_customer_id`, `shopkit_redemptions_customer_id`) |
| `GET /points` (`pointSettings`) | 14 | 0 | Constant |
| `GET /redemptions` page 1 | 540 | 0 | Scans 500 rows for count |
| `exportPointsPage` (500 rows) | 2,001 | 0 | Keyset `id > ?` |
| `exportRedemptionsPage` (500 rows) | 1,001 | 0 | Keyset `id > ?` |
| One order paid → ready (`settleOrder`) | 45 | 6 | Better than est. 14 written (separate `when: 'arrived'` adds ~2) |
| Refund (`settleOrder`) | 39 | 6 | Single order PK + ledger |
| Daily alarm (0 waiting / 200 waiting) | 14 / 6,616 | 0 / 400 | `shopkit_turnover_pending` |
| `"sejak 1 Januari"` (5,000 orders, 26 batches) | 164,108 | 30,029 | Batch 1: 4,425 / 1,204 (~6.0 written/order vs est. 3: index + turnover + entry rows) |
| `Poin Akan Hangus` (500 customers, 10 steps) | 26,518 | 3,010 | `dueBefore`: 9, `dueAfter`: 9 (`shopkit_point_entries_period` covering index) |
| Close year (500 customers, 3 steps) | 46,652 | 2,001 | ~4.0 written/customer vs est. 3 (+33%: expire/carry rows + index) |

### Base store lifecycle measurement (points off vs on) & admin Home at 50k orders

Measured in `stage1-proof.test.ts` (transfer with proof, staff confirm, 1 resi, delivered; excluding SMTP outbox & cache rebuilds):

| Step | Points off (read / written) | Points on `when: 'arrived'` (read / written) | Delta |
|---|---:|---:|---:|
| `checkout` | 54 / 22 | 54 / 22 | 0 / 0 |
| `proof` | 9 / 10 | 9 / 10 | 0 / 0 |
| `confirm` | 16 / 8 | 35 / 10 | +19 / +2 |
| `ship` | 17 / 10 | 24 / 11 | +7 / +1 |
| `deliver` | 10 / 5 | 17 / 6 | +7 / +1 |
| `ready` (alarm, writes entry) | 0 / 0 | 24 / 7 | +24 / +7 |
| **Total / order** | **106 / 55** | **163 / 66** | **+57 / +11** |
| **1,000 orders / day** | **106,000 (2.1%) / 55,000 (55%)** | **163,000 (3.3%) / 66,000 (66%)** | **+57k / +11k** |

- **Admin Home (`homeFigures`) at 50,000 orders (report only, no change):** `today`/`week` use `shopkit_orders_created`, `confirmable`/`refund` use covering `shopkit_orders_payment`, while **`unshipped`** (`payment_status IN ('paid','refund_rejected','cod') AND shipping_status = 'unshipped'`) uses `shopkit_orders_payment` and filters `shipping_status` row-by-row — scanning ~47,500–50,000 orders per visit (~100 visits/day exhausts 5M read/day). **Smallest repair:** add `CREATE INDEX shopkit_orders_unshipped ON shopkit_orders(payment_status) WHERE shipping_status = 'unshipped';` in a future migration (zero changes to `reports.ts`, zero extra writes on delivered orders).

### TC-66 browser check (port 5198, throwaway copies, 1280 & 360 px)

- **Berdu way** (`shots-16e-2/berdu-*.png`, 15 PNGs): off/rules/rewards/earned-10/redeem+cancel/admin-redemptions/negative-minus4/recovered-6/re-enabled-6 (0 overflows; 1 expected 404 while off). Caught & fixed `Dibatalkan` badge in `admin/RedemptionList.tsx` (now neutral `secondary` + `text-muted-foreground` matching `PointsPage.tsx`).
- **Complete fresh Partner Program flow** (`shots-16e-2/partner2-*.png`, 19 PNGs, 0 errors, 0 360 px overflows): fresh copy patched only in scratchpad (`src/tc66-clock.ts` offset on `Date.now` + `expiry.ts` mapping future/past `setAlarm` to `realDateNow()`, restarting Vite per milestone). Played through all 7 dates: `2026-05-15` (setup, `Agen` vs non-group `Siti`, 360 px `/akun/daftar` + physical `/checkout`, `Tertunda: 10`), `2026-05-24` (ready alarm fired → `10 poin`, Window 1 closed with dates), `2026-06-10` (bank redeem once, 2nd refused w/ window limit, staff approve & finish w/ note), `2026-12-10` (360 px address redeem, year limit hit, staff reject returning points/stock/limit, waiting Voucher request + late Dec order), `2027-01-02` (alarm queued real `Poin Akan Hangus` email w/ `4 poin` and exact wording `"berlaku sampai 31 Jan 2027. Tukarkan paling lambat tanggal itu di:"`), `2027-01-12` (January 2 open periods `2026: 4` + `2027: 10`, history prefixed with period names), and `2027-02-02` (closing voided `2026: -4`, late Dec 2026 order moved to `2027`, cancel waiting 2026 req showed void warning then returned stock to `10`).

### Release package check (`0.3.0`)

- Built `RELEASE_USECASE=shopkit RELEASE_VERSION=0.3.0 bun scripts/release.ts` in throwaway scratchpad copy (`shopkit-0.3.0.zip`, `1.1M`, Worker `551 KiB` gzipped < 3 MB limit, 65 migrations ending in `shopkit_0043`–`0047`). Verified `title`, `description`, and `notes` (`1,830/2,000` chars) inside ZIP's `release.json`. No tag, no publishing.

### Pre-release repairs (`shopkit_0048_orders_unshipped` + smart expiring reminder)

- **Migration `shopkit_0048_orders_unshipped`** (appended after pushed `0043`–`0047`): `CREATE INDEX shopkit_orders_unshipped ON shopkit_orders(payment_status) WHERE shipping_status = 'unshipped';`.
  - **5,000 orders (5 unshipped, 5 confirmable, 10 today):**
    - `homeFigures`: **`5,045` → `55` read** (`98.9%` down); `TC-65` `homeOff`/`homeOn`: **`5,006` → `6` read**.
    - `listOrders(?tab=unshipped)`: **`10,007` → `27` read** (`99.7%` down).
    - `listOrders(?page=1)`: `5,041` read; `listOrders(?tab=active)`: `20,006` read (left as-is; reported to `t7` — subquery `ORDER_ROWS` evaluates `item_count`/`labels`/`preorder`/`haystack` per row in `listPage`).
  - **Admin polls & other counters:** `GET /access` uses cached `pointsEnabled` + indexed `hasOpenRedemption` (`1–2` rows via `shopkit_redemptions_status`); `GET /home` `redemptionsWaiting` uses `shopkit_redemptions_status`; `GET /points` only polls every 30s while a `countJob` runs (`~14` rows/poll); order list has no tab counts.
  - **Lifecycle write cost delta of `0048`:** **+3 written/order** (+1 checkout, +1 proof, +1 confirm; 0 on ship/deliver/ready) → **58 written (off) / 69 written (on, `when: 'arrived'`)**.
  - **Parity & upgrades:** `stage1-proof.test.ts` checks 30 rounds × 10 random status rows (300 orders) against full-table scan; `upgrade.test.ts` verifies both `0.2.0` and `0.3.0` (pre-0048) databases gain the index without changing rows.
- **Smart expiring reminder (`expiringRedeemNote` in `points-contract.ts`):**
  - One pure helper reused by `/akun/poin` and `sendPointsExpiringNotices` via `rewardAvailability`:
    - open now & limits allow → `"Tukarkan paling lambat <min(window.lastDay, usableUntil)>."`
    - closed now & next window starts `<= usableUntil` & `rewardAvailability` passes once opened (catches `year_limit`!) → `"Penukaran dibuka <first> sampai <last>."`
    - otherwise (no timely window, window/year limit reached, insufficient points) → `null` (no call to redeem).
  - **Email variable `{{ redeem_note }}`** added to `POINTS_VARIABLES` and default `points_expiring` body (blank line stripped when empty). Unchanged/older saved templates containing `"Tukarkan paling lambat tanggal itu di:"` or `"Tukarkan sebelum tanggal itu di:"` are safely rewritten in `notifications.ts` `send()` to `${note} Lihat di:` (or `"Lihat poinmu di:"` when `null`); custom owner templates without those phrases or `{{ redeem_note }}` remain untouched.
  - **`ScheduleTab`** (`admin/PointsSettings.tsx`) shows a notice when `mode === 'windows'`, windows exist, and the running yearly period has no window opening on/before its `usableUntil`.
  - **Browser check** (`shots-16e-3/`, port 5198, throwaway copy at `2027-01-10 10:00 WIB`, 12 PNGs, all inspected, 0 errors, 0 360 px overflows): always open, open window `< usableUntil`, upcoming window `<= usableUntil`, no timely window, `ScheduleTab` warning, and year limit hit. *(Observation: in `1280-06-year-limit.png`, the banner correctly omits any call to redeem for the 2026 limit while the Jadwal card below shows `Batas tahun 2027: 0 dari 1` because `storeRewards` uses `today`'s year when no window is active right now — left untouched.)*

## 16f. Balance, base + expiry (PADG 32/2025 art. 47 (2) d)

Built in `shopkit_0050_balance` and `shopkit_0051_balance_expiry` (`balance-contract.ts`, `balance.ts`, `ledger.ts`, `admin/BalanceSettings.tsx`,
`admin/CustomerBalanceCard.tsx`, `site/BalancePage.tsx`, `routes/admin/app/balance.tsx`, `routes/public/akun/saldo.tsx`,
`routes/api/admin/shopkit/balance/{index,overview,reconcile}.ts`, `routes/api/admin/shopkit/customers/[code]/balance.ts`,
`routes/api/shopkit/balance/index.ts`).

- **Row costs measured (`balance.test.ts` at 5,000 customers / 50,000 entries):**
  - `balanceOverview` (`/admin/app/balance`, cold): **46 read** (`44` pre-0051)
  - `customerBalance` (Customer Detail card): **36 read** (`35` pre-0051)
  - `storeBalance` (`/akun/saldo`): **15 read** (`14` pre-0051)
  - `adjustBalance` (`Ubah Saldo`): **16 read / 14 written** (`11 / 10` pre-0051)
  - `reconcileBalances` (`Cocokkan`): **60,004 read**, `ok: true`, `50,001` entries checked
  - Order lifecycle (`stage1-proof.test.ts`, balance off): unchanged (**110 read / 67 written off**, **167 / 78 on**).
- **Expiry cost measured (`balance-expiry.test.ts`, 5,000 balances expiring on one day):**
  - `balanceDue` (O(1) via `INDEXED BY` partial indexes `shopkit_customer_balances_expiry` & `shopkit_customer_balances_warn`): **9 read** (down from 10,008 before `INDEXED BY`)
  - `balanceOverview` when **all 5,000** expire within 30 days: **5,046 read** (scales only with rows inside the 30-day window)
  - Expiring all 5,000 in one day: **25 batches** (200/batch), **45,211 read** (~9.0/customer), **30,001 written** (~6.0/customer).

## 16g prep (read-only): every reader of an order's `total` and held-balance expiry note

> **Held-balance expiry note for 16g:** A balance held by an order (`orders.balance_used`) does **not** expire while held. When it returns
> (cancel/reject/expire/COD return/refund), crediting via `postBalance` gives it a new `valid_until` (`max(existingIfActive, today + N months)`).
> When re-taking it for a late payment (Duitku callback or staff Tandai Terbayar), if it has expired since it went back, `effectiveBalanceOf` is 0
> and it follows the existing `"tidak cukup lagi"` rule.

Complete read-only classification of `shopkit_orders.total` readers in `src/features/shopkit/` (excluding tests, fixtures, migrations, and unrelated `.total` fields like list pagination, PO counts, and reviews):

| File:line | Usage | Classification for 16g |
|---|---|---|
| `src/features/shopkit/orders.ts:144` | Checkout expected total validation (`cart.subtotal - discount + cost`) | **full value** (before `balance_used` is applied) |
| `src/features/shopkit/orders.ts:157,173` | `applyUniqueCode(...)` and `INSERT INTO shopkit_orders (..., total)` | **still to pay** for `applyUniqueCode` (no kode unik when balance pays all); **full value** stored in `orders.total` |
| `src/features/shopkit/orders.ts:238` | `storeInvoice` returns `total` | **full value** (plus add `balanceUsed` & `amountDue = dueOf(...)`) |
| `src/features/shopkit/routes/public/invoice/[number].tsx:31,60,62,67,70,146,172` | Invoice island seed (`invoice.total`), online amount (`:62`), bank transfer amount & copy button (`:70`), COD cash amount (`:146`), summary Grand Total (`:172`) | **still to pay** on `:31` (form default), `:62`, `:70`, `:146`; **full value** on `:172` (show Total, Saldo, Sisa bayar) |
| `src/features/shopkit/site/InvoiceActions.tsx:87` | Transfer confirmation form default `amount` | **still to pay** (`dueOf`) |
| `src/features/shopkit/online.ts:48,50,56,62` | Duitku eligibility check, minimum Rp10.000, reuse check, payment request amount | **still to pay** (`dueOf`) |
| `src/features/shopkit/online.ts:105,127,128` | Duitku callback comparison & mismatch log (`order.total - order.unique_code`) | **still to pay** (`dueOf` minus `unique_code`, or callback vs `dueOf`) |
| `src/features/shopkit/order-admin.ts:70,89,423,565` | Order list query (`ORDER_ROWS`/`ORDER_BASE_COLS`) and detail (`getAdminOrder`, `listOrderRefunds`) | **full value** (plus expose `balanceUsed` & `amountDue` for display/actions) |
| `src/features/shopkit/order-admin.ts:509,518,530,695,721,731` | Refund caps (`resolveOrderRefund`, `refund_item`: max refundable) | **full value** (money + held balance − earlier refunds; refund balance first in 16i) |
| `src/features/shopkit/order-admin.ts:683,689,690,691,758,1044` | `method` (kode unik), `total` edit, `shipping_cost`, `editOrder` | **still to pay** for `applyUniqueCode`; **full value** for `orders.total` (refuse `<= balance_used` in 16i) |
| `src/features/shopkit/admin/OrderList.tsx:65` | Admin order list `Total` column | **full value** (optional note when `balanceUsed > 0` in 16h) |
| `src/features/shopkit/admin/OrderDetail.tsx:149,150,193,222` | Unpaid waiting text (`:149`), COD door text (`:150`), totals box (`:193`), payment report mismatch highlight (`:222`) | **still to pay** on `:149`, `:150`, `:222`; **full value** on `:193` (add Saldo & Sisa bayar lines) |
| `src/features/shopkit/admin/CustomerDetail.tsx:92` | Customer's order history row | **full value** |
| `src/features/shopkit/site/AccountForms.tsx:156` | `/akun` customer order history row | **full value** |
| `src/features/shopkit/customers.ts:31` | `total_spent` SQL aggregate per customer | **full value** |
| `src/features/shopkit/reports.ts:34,77,80,100,111` | Sales report (`Harga Total`) and `homeFigures` (`today`/`week` sales) | **full value** (report adds separate `"Dibayar dengan saldo"` figure per SPEC) |
| `src/features/shopkit/exports.ts:173,181` | Order CSV export `Total` column | **full value** (add `Saldo Dipakai` & `Sisa Bayar` columns only while balance is on) |
| `src/features/shopkit/routes/public/admin/order/print.tsx:96,131` | Printed invoice & thermal receipt `Total` | **full value** (add Saldo & Sisa bayar lines in 16h) |
| `src/features/shopkit/templates.ts:53` & `email-templates.ts:33,53,71,74,95,98,127` | `order_price` template variable & email bodies (`Pembayaran Terkonfirmasi`, `Order Akan Expired`, `Peringatan Belum Dibayar`, `Konfirmasi Pembayaran`, `Dibayar Online`) | **full value** for `order_price` (per SPEC: stays the total); add `{{ balance_used }}` & `{{ amount_due }}` for **still to pay** prompts |
| `src/features/shopkit/marketing.ts:51` & `tracking.ts:71` | Purchase tracking event `value` & eligibility check | **full value** (per SPEC Table: "Purchase of Pelacakan: The full total") |
| `src/features/shopkit/turnover.ts:25,27` & `settle.ts:98` | Net turnover for points/commission (`netOf`) | **full value** (per SPEC & existing note below: `netOf` stays as is) |
| `src/features/shopkit/drafts.ts:50,53,60,117,123,124,136,161,173` | Staff drafts & duplicating an order into a draft (cannot use balance per SPEC) | **full value** (`balance_used = 0`; raw `payment_method`) |
| `src/features/shopkit/admin/OrderPayment.tsx:22,35-40,68-78,95-102,169` | Payment action dialogs: hides `total`/`method`/`refund` while `balance_state = 'held'`; `paid` dialog compares/shows `dueOf` (`Sisa bayar`) | **still to pay** (`dueOf`) in `paid` dialog; guards on `balance_state = 'held'` until 16i |
| `src/features/shopkit/site/CheckoutPage.tsx:104,179,215,320-340` | Checkout preview, partial balance tick, `Saldo` method, `seenBalance`, `checkoutKey`, submit label | **full value** for `expectedTotal` & `track` (`Purchase`); **still to pay** (`dueNow`) for button & summary |
| `src/features/shopkit/po-list.ts:47,131,232,277,284` & `po-results.ts:26` | PO commitments & revenue reports (reads `payment_status`, not `total`/`payment_method`) | **full value** (no balance change needed; late paid checks `poHasRoom` before reclaiming balance) |
| `src/features/shopkit/abandoned.ts` | Abandoned cart reminders (does not read `shopkit_orders`) | n/a |
| `src/features/shopkit/customer-auth.ts:107` | Customer account order list query | **full value** |

### 16g migration benchmark & row costs (`shopkit_0052_order_balance`)

- **Migration benchmark** (real workerd Durable Object SQLite with all indexes & triggers):
  - Recreating `payment_method` (Duitku's `0031` pattern): **5k orders: 17,405 read / 10,378 written**; **50k orders: 152,405 read / 100,378 written** (exceeds Cloudflare's 100k/day Free Plan write limit!).
  - **`ADD COLUMN` only** (`balance_used`, `balance_state`, `balance_full`, `checkout_key` + 2 empty partial indexes): **5k & 50k orders: 370 read / 2 written** (`~3–4` written with extra cols).
- **Checkout row costs (`order-balance.test.ts`):**
  - Balance **off**: `72 read / 24 written`
  - Balance **on, unused**: `75 read / 22 written`
  - Balance **on, partial used**: `92 read / 31 written`
- **Full order lifecycle (`stage1-proof.test.ts`, balance off):** unchanged at **111 read / 67 written (points off)** and **168 read / 78 written (points on)**.
- **Every order end returning held balance (`returnOrderBalance`, idempotent by `balance_state`):** `cancelOrder` (`orders.ts`), `paymentAction('reject')` & `paymentAction('expire')` (`order-admin.ts`), `expireDue` (`expiry.ts`), `shippingAction('return_received')` for unpaid COD (`order-admin.ts`). Customer deletion refused while any order has `balance_state = 'held'`. No `DELETE FROM shopkit_orders` in app code.
- **16i temporary guards:** `refund`, `refund_item`, `total`, `method`, and `editOrder` refuse orders with `balance_used > 0 && balance_state === 'held'` (`409`: `"Order yang memakai saldo belum bisa diubah atau direfund di versi ini."`).

## 16h. Sisa bayar on every screen

Single pure helpers in `payment.ts`: `dueOf(total, balanceUsed)`, `effectivePaymentMethod(method, balanceFull)`, `refundableTotalOf(total, balanceUsed, balanceState)`, `isBalanceClosed(paymentStatus, balanceState)` (true when `balanceState === 'returned'` and status is `cancelled`/`rejected`/`expired`/`failed`/`refunded`), `isAwaitingPayment(paymentStatus)`, `isMoneyReceived(paymentStatus)`, and `amountToPayOf(paymentStatus, total, balanceUsed, balanceState)` (`dueOf` while waiting, `0` once money arrived, `null` when closed).

### Decision for `{{ order_price }}`, `{{ balance_used }}`, and `{{ amount_due }}`

| Use | Value | Why |
|---|---|---|
| `{{ order_price }}` | Full order total (`orders.total`) in `Total:` lines & `orderVariables` | Preserves meaning for existing shop-saved email & WhatsApp templates (SPEC Decision 5 & line 908). |
| `{{ balance_used }}` | `rupiah(order.balanceUsed ?? 0)` | Lets shops display balance paid directly in custom templates. |
| `{{ amount_due }}` | `rupiah(amountToPayOf(...))` (`Rp0` once money arrived; `Menunggu ongkir` while awaiting shipping cost) | Shows what is STILL to pay (never asks a paid order for money). |
| Balance off / `balanceUsed === 0` | Unchanged (`renderTemplate`) | Byte-for-byte identical to `0.3.1`. |
| Shop template already contains `{{ amount_due }}` | Unchanged (`renderTemplate`) | Shop explicitly chose how to lay out the numbers. |
| While waiting for money (part-balance, known total), without `{{ amount_due }}` (body & subject, buyer & staff) | First `{{ order_price }}` outside a `Total:` line becomes `Rp40.027 (total Rp60.027, saldo dipakai Rp20.000)`, every later one `Rp40.027`; a `Total:` line stays and gets `Saldo dipakai` + `Sisa bayar` below it | Does not depend on `"sebesar"` or markdown formatting; buyers and staff are never told to pay the full total. |
| Once money arrived (`paid`, `refund_requested`, `refund_rejected`) without `{{ amount_due }}` | Never shows `Sisa bayar`; appends `Saldo dipakai` + `Dibayar lewat <method>` (or `dibayar penuh dengan saldo`) under `Total:` or before sign-off | Explains how the order was paid without implying more money is owed. |
| Closed with balance returned | Shows `Saldo dikembalikan` and no `Sisa bayar` | Closed orders ask for nothing. |

### Screen, report, export, and browser-found fixes

- **Admin order detail (`OrderDetail.tsx`):** `PaymentBox` waiting/COD/confirmable-mismatch texts use `dueOf`; totals box shows `Saldo dipakai` + `Sisa bayar` while waiting, `Saldo dipakai` + `Dibayar lewat <method>` (or `Dibayar penuh dengan saldo`) once money arrived, or `Saldo dikembalikan` when closed; payment report comparison compares against `dueOf`.
- **Admin order list (`OrderList.tsx`):** keeps full `order.total`; compact note shows `Sisa Rp…` only while waiting, `Dibayar saldo` / `Saldo Rp…` once paid, or `Saldo Rp… dikembalikan` when closed/returned. `Metode` filter shows `Saldo` only when `balanceOn() || balanceUsed()` (O(1) `shopkit_balance_monthly` check). Zero extra rows read.
- **Print (`print.tsx`):** Invoice and Thermal show `Saldo dipakai` + `Sisa bayar` while waiting, `Saldo dipakai` + `Dibayar lewat <method>` (or `Dibayar penuh dengan saldo`) once paid, or `Saldo dikembalikan` when closed; unpaid transfer shows `Sisa yang harus ditransfer`. Packing slip (`Slip`) prints **no** amount (matches `0.3.1`, including COD & dropshippers).
- **Confirmation (`invoice/[number].tsx`, `InvoiceActions.tsx`):** seeds default form amount with `dueOf`; mismatch text says `sisa bayar pesanan` when `balanceUsed > 0`; paid orders show `Saldo dipakai` + `Dibayar lewat <method>` (no `Sisa bayar`); closed returned-balance orders show `Saldo dikembalikan` and NO `Sisa bayar`.
- **Sales report & Home (`report.ts`, `reports.ts`, `SalesReport.tsx`, `Home.tsx`):** full `total` unchanged whether paid by money or balance; adds `balanceUsed` (`CASE WHEN balance_state = 'held' THEN balance_used ELSE 0 END`) in the same SQL query (**0 extra rows read**). `Metode` filter shows `Saldo` only when `balanceOn() || balanceUsed()`.
- **CSV export (`exports.ts`):** exact 27 columns of `0.3.1` when balance is off and unused; appends `Saldo Dipakai` and `Sisa Bayar` (`amountToPayOf`: `due` waiting, `0` paid/refund_requested/refund_rejected, `null` closed) at the END when balance is on or used; `Metode` uses `effectivePaymentMethod`.
- **Browser fixes (a–e):** (a) `balance_returned` (`Saldo dikembalikan`) and `balance_reclaimed` (`Saldo dipakai ulang`) added to `ORDER_EVENT_LABELS`, guarded by source-scan test; (b) `isBalanceClosed` on invoice/print/export; (c) `/akun/saldo` links `#orderNumber` to `/invoice/<number>?s=<secret>` and hides duplicate auto-generated `Pembayaran pesanan #…` reason; (d) `"Ijinkan"` -> `"Izinkan"` in `settings.ts` and `BalanceSettings.tsx`; (e) storefront footer year in `Document.tsx` uses `dayIn(Date.now(), general.timezone).slice(0, 4)`.
- **Measured costs (`order-balance-screens.test.ts`, 34 orders):** `salesReport` = `283 read`, `homeFigures` = `236 read`, `listOrders` = `88 read` (zero extra queries or rows added by 16h; `balance.test.ts` at 5k customers unchanged at `46`/`36`/`15`/`16/14`/`60,003`).

## 16i. Changes and refunds of mixed orders (money rules)

### Migration `shopkit_0053_mixed_refunds` (`ADD COLUMN` only — zero table rebuild)

- `shopkit_orders`: `refund_balance INTEGER NOT NULL DEFAULT 0`, `refund_money INTEGER NOT NULL DEFAULT 0`.
- `shopkit_order_items`: `refund_balance INTEGER NOT NULL DEFAULT 0`, `refund_money INTEGER NOT NULL DEFAULT 0`.
- Every refund stores its exact `(toBalance, toMoney)` split at the moment it is made; it is never re-derived from `orders.total` later. Pre-0053 rows have `0` balance refunded (`balance_used = 0` for all pre-16i refunds) and full `refund_amount` treated as money.

### Refund split ("balance first")

For an order with `total`, `balance_used`, `balance_state`, `customer_id`, and earlier refunded items (`prevItemBalance = SUM(items.refund_balance)`):

1. `cap = refundableTotalOf(total, balance_used, balance_state)` (`total - balance_used` when `balance_state === 'returned'`, else `total`).
2. `most = max(0, cap - SUM(items.refund_amount))` (for PO item refund: `min(item.price * item.qty, most)`).
3. `balanceLeftToReturn = (balance_state === 'held' && customer_id !== null) ? max(0, balance_used - prevItemBalance) : 0`.
4. `toBalance = min(amount, balanceLeftToReturn)`, `toMoney = amount - toBalance`.
5. If `toBalance > 0`, credit via `ledger.ts` `postBalance({ kind: 'refund', delta: toBalance, orderId, reason, actorId, at })` (runs even while `shopkit.balance` is off).
6. **Invariants:**
   - `refund_balance + SUM(items.refund_balance) <= balance_used`
   - When `customer_id !== null`: `refund_money + SUM(items.refund_money) <= dueOf(total, balance_used)`
   - When `customer_id === null` (deleted customer): all money (`toBalance = 0`, `toMoney = amount`), dialog explains `"Akun pelanggan sudah dihapus."`
   - Total refunded (`balance + money`) `<= total` (or `<= dueOf(total, balance_used)` when `balance_state === 'returned'`).

### `Batalkan Refund` (whole order and PO product)

- Atomic check inside `transactionSync`: only succeeds if `payment_status === 'refunded'` (whole order) or `item.refund_amount !== null` (product). Double clicks or concurrent staff calls succeed once.
- When `balance_state === 'returned'` (late Duitku payment after cancel/reject/expire), `reject_refund` and `cancel_refund` call `reclaimOrderBalance` first (restoring `balance_state = 'held'`); if the balance was spent, expired, or the customer was deleted, they refuse with 409 and change nothing (`"Saldo yang dipakai order ini sudah dikembalikan dan tidak cukup lagi. Refund uang yang diterima."` / `"... Refund tidak bisa dibatalkan."`).
- When `refundBalance > 0`:
  - If `customer_id === null`: refuse `409` (`"Akun pelanggan sudah dihapus, jadi refund saldo tidak bisa dibatalkan."`).
  - If `effectiveBalanceOf(sql, customer_id, today) < refundBalance`: refuse `409` (`"Saldo pelanggan sudah dipakai, jadi refund tidak bisa dibatalkan."`). Nothing changed.
  - Otherwise debit via `postBalance({ kind: 'order_pay', delta: -refundBalance, orderId, reason, actorId, at })`, then clear `refund_amount`, `refund_note`, `refund_balance = 0`, `refund_money = 0`.
- When `refundBalance === 0`: clear refund with no ledger write.

### `Ubah Total`, `Ubah Metode`, `Edit Order`, `shipping_cost`

- **Full-balance orders (`balance_full === 1`):** already `paid`; all four actions are refused by status checks so a paid order can never have less paid than its total.
- **Part-balance orders (`balance_used > 0 && balance_state === 'held' && !balance_full`):**
  - Keep `balance_used` and `balance_state = 'held'`.
  - Refuse any total `<= balance_used` with `"Total harus lebih besar dari saldo yang dipakai (Rp…)."`. While `shipping_cost` is null, goods after discounts (`subtotal - discount`) must exceed `balance_used`.
  - Recompute `kode unik` from `Sisa bayar` (`base - balance_used`), keeping `orders.total = base + unique_code`.
  - Keep `ONLINE_MIN` (`Rp10.000`) on `Sisa bayar` for `Pembayaran Online` (orders with `balance_used === 0` keep `0.3.1` behavior).
  - Leave pending `shopkit_online_payments` rows `'pending'` with `check_at` intact as the lost-callback safety net; `online.ts` `prepare()` never reuses a link created before or at the latest `('total', 'method', 'edited')` event, and `applyTransaction` normalizes `payment_method = 'online', unique_code = 0, total = fullNoCode` when a late Duitku payment matching `expectedDue` lands on `cancelled`/`rejected`/`expired && !poHasRoom`/`!reclaim.ok`.

### Customer deletion & returned COD

- `balanceDeleteBlockReason`: blocks deletion only when an order with `balance_state = 'held'` still waits for money (`unpaid`, `confirmable`, `awaiting_shipping_cost`, `processing`, `cod`) or has `refund_requested`. Finished/paid orders no longer block deletion.

## 16j. Points into balance (rules)

### Settings (`settings.ts`, hidden, edited on `Apps > Poin Loyalitas`)

- `shopkit.pointsUse`: `'rewards'` (`Hadiah`, default — exact `0.3.1` behavior) | `'balance'` (`Saldo`) | `'both'` (`Hadiah dan saldo`).
- `shopkit.pointsValue`: integer `1`–`1_000_000` (default `1_000` -> `Belanja Rp50.000 = 1 poin = saldo Rp1.000 (2%)`). Warn clearly when `pointsValue >= pointsPer` (`>= 100%`).
- `shopkit.pointsAutoBalance`: boolean (default `false`), only active when `pointsUse === 'balance'`.
- Switching `pointsUse` to `'balance'`/`'both'` or enabling `pointsAutoBalance` requires `shopkit.balance === true` (otherwise 422 telling staff to enable `Apps > Saldo Pelanggan` first). Saving unrelated fields or disabling points while `shopkit.balance` is off stays allowed so staff are never trapped.

### Migration `shopkit_0054_point_convert` (`ADD COLUMN` only — zero table rebuild)

- `ALTER TABLE shopkit_point_entries ADD COLUMN balance_entry_id INTEGER;` (no forward FK to `0050` `shopkit_balance_entries` so backups replay cleanly even without `PRAGMA foreign_keys=OFF`; preserves the released table's CHECK constraint and avoids rebuilding 50k rows against the 100k/day Free Plan write limit).
- New empty table `shopkit_point_conversions` (`id`, `customer_id`, `idempotency_key`, `points`, `point_value`, `amount`, `balance_entry_id`, `created_at`, `UNIQUE(customer_id, idempotency_key)`).
- Conversion rows write `kind = 'redeem'` with `balance_entry_id` set; history displays `"Diubah jadi saldo"` on `/akun/poin`, staff `CustomerDetail`, and `exportPointsPage` whenever `balance_entry_id IS NOT NULL`.
- `deleteCustomer` clears `shopkit_point_conversions.customer_id = NULL`.

### Manual conversion (`/akun/poin`, `POST /api/shopkit/points/convert`)

- Allowed only when `points === true`, `balance === true`, `pointsUse` is `'balance'` or `'both'`, customer has `type === 'login'`, and session is the customer's own (`Login Sebagai Pelanggan` refused with `"Masuk dengan akun pelanggan sendiri untuk melakukan ini."`).
- Same rate limit as redeeming (`10/15m` per customer).
- Request carries `points` (whole number `>= 1`), `seen` (usable points seen), `seenPointValue` (value per point seen), and `idempotencyKey`. Idempotent per `(customer_id, idempotency_key)`.
- Runs `closePastPeriodsForCustomer` first (P6), checks `seen === usableTotal` and `seenPointValue === currentPointValue` (409 on mismatch, dialog refreshes), checks `points <= usableTotal` (409 if not enough).
- Single transaction: credits `points * pointValue` via `postBalance({ kind: 'point_convert', ... })` (extends `valid_until` like any credit), inserts `shopkit_point_conversions`, and deducts `points` from positive open periods soonest-ending first via `post(..., { kind: 'redeem', balanceEntryId, reason: 'Diubah jadi saldo' })`. Never spends from closed periods.

### Automatic conversion (`Langsung jadi saldo`, inside `ledger.ts` `post()`)

- Triggers right after inserting a positive entry (`delta > 0`) with `kind IN ('order', 'staff', 'redeem_return')`. **Never** converts `'carry'`, `'redeem'`, `'expire'`, or negative entries.
- Runs only when ALL hold: `shopkit.points === true`, `shopkit.pointsUse === 'balance'`, `shopkit.pointsAutoBalance === true`, `shopkit.balance === true`, `shopkit.pointsValue >= 1`, the entry's period is still usable on `dayIn(entry.at, timeZone)` (so late-alarm closing Step 1 entries expire instead of converting), and the customer exists with `type === 'login'`.
- Computes `usableTotal = max(0, SUM(balance))` across all usable periods plus any unclosed past-closing negative periods (covering minuses first even before the closing alarm runs).
- Converts `convertQty = Math.min(entry.delta, usableTotal, entry.after)` strictly from `entry.periodId` (so pre-existing points in any period stay unconverted and can be converted by hand): calls `postBalance({ kind: 'point_convert', ... })` and appends a `'redeem'` row with `delta = -convertQty`, `balanceEntryId`, `reason = 'Diubah jadi saldo'`.
- Running `settleOrder` twice changes nothing (`diff === 0`, `post()` is not called).
- While `shopkit.points` or `shopkit.balance` is off, automatic conversion skips (Decision 19 order points stay as points and can be converted by hand once both are on).

### Refund and `Batalkan Refund` after conversion

- Refund deducts points via `settlePoints` (may push points below zero). The customer's rupiah balance is **never** touched.
- `refundPreview` returns `balanceUntouched: true` when `pointsUse !== 'rewards'`; `refundWarningText` appends `"Saldo pelanggan tidak dikurangi."` whenever `pointsMinus > 0 && balanceUntouched` (exact `0.3.1` wording under `Hadiah` alone).
- `Batalkan Refund` returns points via `settlePoints`; because `convertQty = min(delta, usableTotal, after)`, returning points covers the minus first and converts nothing extra.

### Row budget & `Saldo`-only wording

- **Measured migration cost (`points-convert.test.ts`, `ADD COLUMN` only, no forward FK to `shopkit_balance_entries`):**
  - `5,000` entries: **241 read / 1 written**
  - `50,000` entries: **241 read / 1 written**
- **Measured `countStep` cost for 50 orders (`points-convert.test.ts`):**
  - `Langsung jadi saldo` **OFF**: **2,523 read / 304 written** (`6.08` written/order)
  - `Langsung jadi saldo` **ON**: **4,124 read / 954 written** (`19.08` written/order)
  - Daily count cap (`countDailyLimit(sql)`): `8,000/day` when auto-convert is off (~49k written/day); lowered to **`3,000/day` (`COUNT_DAILY_LIMIT_AUTO`)** when `Langsung jadi saldo` is on (~57k written/day, leaving headroom under Cloudflare's 100k/day Free Plan write limit). `countPreview` uses `COUNT_EST_ROWS_PER_ORDER_AUTO = 19` when active.
- With `Saldo` alone (`pointsUse === 'balance'`): hide `Hadiah` and `Jadwal` tabs on `/admin/app/points`, hide `Penukaran Hadiah` nav/Home count unless `hasOpenRedemption()`, hide the 4 redemption email templates in `listEmailTemplates`, omit reward sections on `/akun/poin` (unless the customer has existing requests), and change `Poin Akan Hangus` `redeem_note` to `"Ubah menjadi saldo paling lambat <date>."` (or empty when balance is off). With `Hadiah` alone everything matches `0.3.1`.
- Returned COD (`payment_status === 'cod' && shipping_status === 'return_received'`): treated as closed by `isBalanceClosed` and `isAwaitingPayment`; shows `Saldo dikembalikan` and asks for nothing on invoice, admin detail, admin list, print, WhatsApp, email, and export.

### Omzet & points

- `settleOrder` and `refundPreview` use `refund_amount` = `toBalance + toMoney`, so turnover and points after partial refunds, product refunds, and `Batalkan Refund` equal those of the same order paid all in money.

## Stage 2 proof (16j part 2 — released in `shopkit/v0.4.0` at `771b6b0c31`)

All migrations up to `shopkit_0054_point_convert` are pushed and released (`0.4.0` complete in the installer; CI and Release workflows green). Nothing is waiting to be pushed for Stage 2. Never edit `shopkit_0001`–`0054`. Next: try `0.4.0` on one real shop (real mailbox, real Duitku mixed order, real iPhone), then Stage 3 (affiliates, `16k`–`16n`, not approved to start yet).

### TC-62 HTTP permission matrix (`stage2-proof.test.ts`)

| Route | none | `balance.view` | `balance.edit` | `balance.manage` | `full` (admin) |
|---|---|---|---|---|---|
| `GET /api/admin/shopkit/balance` | 403 | 403 | 403 | 200 | 200 |
| `PUT /api/admin/shopkit/balance` | 403 | 403 | 403 | 200 | 200 |
| `GET /api/admin/shopkit/balance/overview` | 403 | 200 | 200 | 200 | 200 |
| `POST /api/admin/shopkit/balance/reconcile` | 403 | 403 | 403 | 200 | 200 |
| `GET /api/admin/shopkit/customers/C-P1001/balance` | 403 | 200 | 200 | 200 | 200 |
| `POST /api/admin/shopkit/customers/C-P1001/balance` | 403 | 403 | 200 | 403 | 409\* |

*\*`admin` ran after `balance.edit` had changed the balance from `20000` to `21000` with `seen: 20000`, proving both the write and optimistic concurrency.*

**TC-52:** `/akun/saldo` redirects guests (`302 /akun/masuk`); `/api/shopkit/balance` returns `401` for guests, `200` with `no-store` (no `actor`/staff names) for own session, and isolates other customers; `POST /api/shopkit/points/convert` returns `401` for guests, `403` for `"Login Sebagai Pelanggan"` staff sessions and cross-origin requests, and `200` (`no-store`) for own session.

### TC-64 live `0.3.1` → `HEAD` upgrade & backup restore

- **Live HTTP upgrade (`shopkit/v0.3.1` tag → `HEAD` on throwaway port `5198`):** 5 orders across unpaid, paid, delivered, partial refund (`30.000`), and rejected, plus points (`22` → redeem `RD-7KLM8L` → `17`), exported CSV (`export-031.csv`), and backup (`backup-031.bin`, `3,866 B`). After booting `HEAD` on the exact `.wrangler/state`: migrations `shopkit_0048`–`0054` all applied; orders, totals, statuses, `salesReport` (`401571`, 5 orders, 7 qty, `350000` products, `175000` profit), `points.totals` (`usable: 17, balance: 17, pending: 0`), `redemptions`, and `export-031.csv` (**byte-for-byte equal**) did not change; only `home.today` added `"balanceUsed": 0` (same `total: 231138, orders: 3`). `balanceEnabled: false`, `/akun/saldo` → `404`, `reconcileBalances` → `{ ok: true, checkedEntries: 0 }`.
- **Automated restore (`stage2-proof.test.ts`):** `0.3.1` dump (`shopkit_0049`) upgrades cleanly with `0` balance/conversion rows; full Stage 2 dump (all 6 tables: `shopkit_balance_entries`, `shopkit_customer_balances`, `shopkit_balance_totals`, `shopkit_balance_monthly`, `shopkit_balance_alarm`, `shopkit_point_conversions` — none in `plugin.rowlessTables`) restores byte-for-byte identical, passes `reconcileBalances`, rejects a held order once, cancels a mixed refund cleanly, and passes `reconcileBalances` again.

### TC-65 Stage 2 row-cost measurements (`stage2-proof.test.ts`)

| Operation | Read | Written | Notes |
|---|---|---|---|
| Full lifecycle, **everything off** | **112** | **67** | Exact match with `0.3.1` (`67` written) |
| Full lifecycle, **balance + points ON (`paid`)** | **165** | **76** | +9 written/order for holding balance & earning points |
| Checkout (off / balance used) | 55 / **72** | 24 / **33** | +9 written when holding balance |
| Mixed refund (partial) | **38** | **21** | Balance first + money remainder |
| `Batalkan Refund` (mixed) | **42** | **18** | Atomic reclaim |
| Manual point conversion | **28** | **19** | Single transaction |
| 500-customer expiry alarm (3 batches) | **4,506** | **3,000** | `balanceDue` before/after: **3 / 3 read** (O(1)) |
| Admin `homeFigures` / `listOrders` / `salesReport` / `export` (off) | 10 / 9 / 9 / 12 | 0 | Small seed; 0 extra writes |
| Admin `homeFigures` / `listOrders` / `salesReport` / `export` (on) | 10 / 10 / 9 / 13 | 0 | +0–1 read |
| `countStep` (50 orders, auto OFF / ON) | 2,524 / **4,076** | 304 (`6.08`/o) / **956 (`19.12`/o)** | Shared daily cap `3,000/day` in auto mode (`K2`) |

### TC-66 browser proof (`agent-browser`, port `5198`, 1280 & 360 px)

- 0 console errors, 0 horizontal overflows (`scrollWidth === clientWidth`) across every screen checked:
  - Default way (`use: 'both'`, `when: 'arrived'`): `Apps > Saldo Pelanggan`, `Apps > Poin Loyalitas`, customer detail, `/akun/poin` (manual convert `5` pts → `Rp5.000`), `/akun/saldo` (`Berlaku sampai 1 Januari 2028`, `Dari 5 poin`, footer `© 2027 Shopkit`).
  - Berdu's way (`use: 'balance'`, `autoBalance: true`, `when: 'paid'`): `Apps > Poin Loyalitas` (K5 amber refund note visible), `/akun/poin` (Saldo-only hides Rewards/Schedule tabs, existing `RD-7KLM8L` stays visible, history shows `Diubah jadi saldo Rp5.000` once & `Sisa X poin`), full-balance order `#270101000006` (paid immediately, auto-converted `5` pts → `Rp5.000`), part-balance order `#270101000007` (unpaid invoice `Sisa yang harus ditransfer Rp10.849`, then refunded `Rp52.000` = `saldo Rp50.000, uang Rp2.000`), `/akun/saldo` full history (`Rp55.000`), admin order detail & customer detail.
- Minor cosmetic note spotted during screenshot review (not blocking): `CustomerBalanceCard.tsx` prints `"Pembayaran pesanan #..."` beneath `"Pembayaran pesanan · #..."`, whereas `/akun/saldo` already suppresses that duplicate auto-reason.

## Later steps

Not written out yet: do it at the start of each step, in this file. 16g changes the meaning of `orders.total` for whoever asks for money, not for turnover: `netOf` stays as it is.
Commission (16m) needs its own `ready_at`: it waits for arrival also when `pointsWhen` is paid.
