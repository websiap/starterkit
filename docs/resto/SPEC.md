# Restaurant POS Spec

Status: agreed 2026-11-11 on `usecase/resto`. Implemented 2026-11-12: every step of [PLAN.md](./PLAN.md) is done and AC-01 to AC-16 are covered by tests (the AC → test table is in PLAN.md). Not yet verified: a real deployment, real printers, load, and the legacy data (no import was built); see the step 10 entry in the PLAN.md Log.

**Revision 2 (agreed 2026-12-11, built; see [PLAN.md](PLAN.md)):** simpler setup and daily flows, and cashier shifts. A walkthrough on 2026-12-10 took about 25 steps across 8 pages from an empty database to the first paid bill, and the bill still could not close without two kitchen steps and a waiter step; a comparable POS (notapintar.com) sells after about 5 taps on one screen. Revision 2 adds [Onboarding and navigation](#onboarding-and-navigation), [Cashier shifts](#cashier-shifts), and [Outlet flow options](#outlet-flow-options), changes the catalog and cashier sections where marked **(rev 2)**, and adds AC-17 to AC-26. Rules not marked stay as agreed. The defaults below were agreed with the user on 2026-12-11. `spec.html` predates revision 2.

Rebuild the operational workflows of Ahwal Resto on this Hono/React/Cloudflare starter. A company can operate multiple outlets without duplicating its product catalog or mixing outlet transactions, kitchen queues, tables, or staff access. Different companies are isolated from each other; a company is not just a display label.

This document holds requirements and acceptance criteria only, not an implementation plan.

A visual version with diagrams and a clickable prototype lives in [spec.html](./spec.html) (Indonesian, open it in a browser). When the two disagree, this file wins.

## Goals

- A complete cashier → kitchen → waiter → payment/closure workflow, including prepaid service.
- Company-level administration (catalog, outlets, memberships) and outlet-level operation (menu, tables, kitchens, bills).
- Server-enforced company/outlet scope on every read and write.
- Atomic, idempotent settlement with immutable receipts and an audit trail.
- **(rev 2)** A new restaurant sells its first order within minutes of setup, guided by the app, without learning the company/outlet/menu model first.
- **(rev 2)** A cashier takes an order from one screen: tap menu items, then pay or save. Extra steps (kitchen stages, waiter screen) are opt-in per outlet.
- **(rev 2)** Cashier shifts: opening float, cash in/out, counted cash at close, and the difference, per cashier and outlet.

## Non-goals

- Implementation, deployment, or data import from the old Ahwal database in this specification change.
- Offline-first storage, RxDB, WebRTC, synchronization/conflict resolution, or a local-network server.
- Direct ESC/POS, Bluetooth/USB printer connections, cash drawers, and hardware certification; browser printing remains included.
- Partial refunds, paid-sale corrections, partial-payment sessions, split quantities, merging bills, reservations, table/party sessions, and delivery-platform ordering.
- Inventory/recipes/purchasing, accounting, loyalty, complex promotions (coupons, schedules, per-item discounts), tax-inclusive menu prices, advanced analytics, and SaaS subscription billing. (Cash-shift reconciliation was a non-goal until revision 2; it is now in [Cashier shifts](#cashier-shifts).)
- PIN login, employee payroll/attendance, payment-gateway settlement verification, multi-currency, and per-tenant physical database sharding.

## Defaults

The company/outlet separation and shared-catalog direction follow the preceding discussion. The following defaults make this spec executable without importing conflicting legacy behavior; they are product choices, not claims about existing functionality:

- Retain starter username/password sessions; do not port PIN/JWT authentication.
- Use full settlement per bill, allowing several payment methods in one settlement. No installment or outstanding-payment sessions.
- Keep payment completion separate from fulfillment and table release.
- Support several bills on one table; no reservations, table merging, or seating-party management.
- Include browser-printable receipts and basic sales reports; exclude direct thermal-printer integration and offline sync.
- Keep the starter's single database object initially, with explicit company/outlet isolation. Physical tenant sharding is not a requirement.

## Users and authorization

An account is a global identity. Company membership and outlet assignment determine restaurant permissions; the starter's global `admin`/`member` role must not grant restaurant access by itself.

| Role | Scope | Allowed actions |
| --- | --- | --- |
| Company admin | Assigned company and all its outlets | Manage company, outlets, memberships, catalog, outlet menus/settings; perform outlet operations and view company reports |
| Supervisor | Assigned outlet(s) | Perform cashier operations, authorize voids, manage outlet menu/table/kitchen setup and kitchen-station assignments, view outlet sales and audit history |
| Cashier | Assigned outlet(s) | Manage bills/items/tables, submit orders, settle payments, print receipts, close bills |
| Waiter | Assigned outlet(s) | View ready orders, mark delivery, release eligible tables (which closes the eligible bills on them) |
| Kitchen | Assigned outlet(s), assigned kitchen station(s) | View assigned queues and perform production transitions |

- An account may belong to several companies and have different outlet roles in each. Each outlet assignment has one operational role; company admin grants company-wide access.
- A kitchen assignment lists one or more stations of that outlet. Company admins and the outlet's supervisors set those stations. Supervisors cannot create memberships, grant roles, or change assignments outside their outlets.
- Company admins create accounts or assign existing accounts without learning or resetting another company's member credentials. Existing password-change and account-recovery protections remain intact. Existing active accounts may be matched by username or email (a verified email, a waiting Google email, or a Google-signed-in account's `@gmail.com` address since Workspace `hd` is not stored; never an unverified address), and emails are not returned in member data. Creating a new account with a temporary password stays by username and is unavailable in Google-only login mode, where a starter administrator adds the person's Google email on the Pengguna page first.
- Staff lists show an account's display name with its username when a display name is set; receipts, bills, shifts, and reports keep their existing name fields.
- Global account management stays restricted to starter administrators. Company admins manage memberships and outlet access, not other companies or global account lifecycle.
- Only starter administrators create companies, including the first one. Creating a company also assigns its first company admin (an existing account, possibly the starter admin). Public signup alone grants no company membership, and there is no self-service company creation.
- The last active company admin cannot be removed or demoted. Deactivating membership immediately prevents subsequent access even if the login session remains valid.
- Users select an authorized company and outlet before outlet operations. No silent fallback to another outlet if selection becomes invalid. Clearly display the active outlet.
- Every server read/write checks current membership, role, outlet, and referenced records. Client selections and supplied IDs are untrusted. Cross-scope record access returns not-found without leaking record contents; forbidden actions on accessible records return a permission error.
- Kitchen assignment, navigation visibility, and disabled buttons do not replace server authorization.

## Data ownership and boundaries

| Scope | Records and rules |
| --- | --- |
| Company | Company identity, memberships, categories, products, modifiers, product/modifier assignments |
| Outlet | Code, name, address, timezone, active state, staff assignments, kitchen stations, tables, menu entries, receipt details |
| Outlet menu | Explicit publication of a company product, outlet price, availability, local modifier prices, local kitchen routing or skip-kitchen flag |
| Outlet operations | Bills, bill items, payment settlements, receipt snapshots, audit events, bill-number sequence |

- A new company may start with one outlet and add more without changing identity or duplicating catalog definitions.
- An outlet belongs to exactly one company and cannot be reassigned after use. A menu entry may reference only catalog records from that company; station/table/staff references must belong to the selected outlet.
- Products are shared definitions, not globally routed to one kitchen. Prices and kitchen routing are explicit per outlet; publishing/editing one outlet's menu does not update another's.
- Money is non-negative integer Indonesian rupiah. Quantities are positive integers. Reject non-finite, fractional, out-of-range, malformed, or invalid-enum inputs at the server boundary; multiplication and totals must remain safe integers.
- Bill items snapshot product/modifier names and prices, selected modifiers, and destination kitchen at order creation. Later catalog/menu changes do not rewrite existing orders or receipts.
- Unique business keys include their scope: outlet code within company, table label and station name within outlet, bill number within outlet. Human-facing bill numbers contain an outlet identifier and a per-outlet daily sequence.
- Each outlet has an IANA timezone, default `Asia/Jakarta`. The timezone is locked once the outlet has its first bill, so existing bill numbers and report boundaries never shift. Store instants consistently; daily numbering and report date boundaries use the outlet timezone. Company reports aggregate each outlet's selected local business dates.
- Archive referenced master data instead of deleting history. Archived items cannot be newly ordered; existing items can finish fulfillment. Do not archive outlets, stations, or tables that still have unfinished assigned work.

## Onboarding and navigation

**(rev 2)** The data model stays company → outlet → menu; the interface hides it until a restaurant needs it.

- **First run.** A starter administrator who belongs to no company and opens the restaurant area gets a setup wizard there, not a dead end and not a trip to the admin area. Steps: business name (creates the company with that account as first company admin), first outlet (name; code proposed from the name and editable), first menu items (rows of name, category, price, and "langsung siap" for items that skip the kitchen), tables (optional: a count creates tables 1..N, or skip for takeaway-only), then "Mulai jualan" opens the cashier. Company creation keeps its starter-administrator check on the server; only the entry point moves.
- Each wizard step saves through the same server rules as the pages that manage those records, so a step left halfway is resumed, not repeated. Creating an outlet creates one active kitchen station named "Dapur", so a new menu item can be sold without visiting outlet settings.
- **Setup checklist.** Until an outlet has a published menu item and has taken one settled bill, its home shows a checklist (menu, tables, staff, receipt text, first sale) with a button per open item. It disappears once complete and can be dismissed.
- **No dead ends.** Every empty state names the next action and, when the viewer may do it, shows the button for it. An account without a membership sees who can add it (its company admins are not listed to strangers; the text says to ask the restaurant's owner) and nothing else.
- **Navigation.** With an active outlet, the sidebar lists the outlet's work directly, filtered by role: Kasir, Pesanan terbuka, Dapur, Pelayan (only when enabled, see [Outlet flow options](#outlet-flow-options)), Shift, Riwayat transaksi, Menu (products, categories, extra choices), Laporan, Pengaturan (outlet: tables, kitchens, receipt, flow; company: outlets, members). The outlet switcher stays in the top bar. Hub pages that only link elsewhere are removed. Starter features a restaurant does not use (notes, MCP connections) are disabled in the project config.
- **Words.** Interface text uses the cashier's words: Pesanan or Nota (bill), Pilihan tambahan (modifier), Dijual di outlet ini (published), Dapur/Bar (station), Langsung siap (skip kitchen), Bayar nanti/Bayar di depan (postpaid/prepaid, shown only where it matters). Code and API names do not change.

## Administration and menu

- **(rev 2)** One product form holds what makes an item sellable: name, category, price, kitchen (a station or "langsung siap"), extra choices, and availability. Saving it writes the company product and the outlet menu entry in one transaction. With one outlet, the entry is published there. With several, the form lists the outlets with one shared price and a "harga khusus" override per outlet; unchecked outlets get no entry. The model (shared product, per-outlet entry) and AC-01 are unchanged; the separate catalog and outlet-menu pages remain for bulk work.
- Company admin manages company identity, outlets, membership, shared categories, products, modifiers, and modifier assignments.
- Company admin/supervisor manages authorized outlet kitchens, kitchen-station assignments, tables (label, optional area/capacity), menu prices, publication, availability, routing, and receipt identity.
- Modifiers support an additional price, required selection, and defaults. Server checks that selected modifiers are assigned to the product, published/available for the outlet, non-duplicated, and satisfy required selections.
- Products may bypass kitchen production. Otherwise an active station in the same outlet is required before publication/order submission.
- Operational configuration belongs to company/outlet records, not global starter settings keys. Global application/auth settings keep their existing semantics and admin restrictions.

## Bills and cashier workflow

### Bill identity and lifecycle

- Bill is the transaction root; a table is optional. Support `DINE_IN` and `TAKEAWAY`, with `PREPAID` or `POSTPAID` service mode.
- Create a bill when the first item is accepted, or via an explicit new-bill action. Record company, outlet, creator, number, timestamps, optional customer name, and notes.
- Financial status is `OPEN`, `PAID`, or `CANCELED`. Operational closure has its own timestamp and actor; `PAID` does not mean delivered, closed, or table-free.
- Add/edit items only while `OPEN`, before the affected items enter production. Canceling or voiding an item before settlement preserves an audit record and excludes its amount from the bill total. A new quantity, or removing a line with the minus button, carries the quantity the device showed; when it has changed since, nothing is written (409).
- Ordering again after settlement creates a new bill. The settled bill's items, quantities, prices, table assignment, and payments cannot be financially rewritten. Fulfillment status changes, voids after payment (see Kitchen and waiter workflow), and operational closure remain allowed; none of them change the settled total.
- Cancel a bill only while `OPEN` with no settlement and no active production/fulfilled items. Resolve eligible items through their cancellation/void rules first; retain financial and audit history.

### Cashier screen (rev 2)

- **One screen.** Menu on the left (search, category chips, item cards with price and a count badge), the current order on the right (on phones, a bottom sheet with the total). The order panel holds the service type toggle (Makan di sini / Bawa pulang), table picker, optional customer name, lines with quantity steppers, the total, and two actions: **Simpan** and **Bayar**.
- Tapping an item adds one portion. A dialog opens only when the item has extra choices (required ones first) or when the cashier asks for a note. Adding the first item creates the bill (operation key, as today); the new-bill dialog is removed.
- **Service mode follows the action.** No question about prepaid/postpaid. **Simpan** submits the bill's `ADDED` items to the kitchen, marks the bill `POSTPAID`, clears the panel for the next order, and lists the bill under Pesanan terbuka. **Bayar** on a bill with no submitted items marks it `PREPAID`, settles it, and submits its `ADDED` items in the same transaction, so the existing rule "a prepaid bill is settled before submission" still holds. Bayar on a bill that already has submitted items settles it as `POSTPAID`. The mode is fixed once an item is submitted or the bill is settled.
- **Pesanan terbuka** (a top-bar button with a count, and a page) lists the outlet's unclosed bills with table or customer name, age, total, and payment state. Opening one loads it into the order panel to add items or pay. The table board remains for dine-in outlets.
- **Payment dialog.** Method tiles (Tunai, QRIS, Transfer, Kartu, Lainnya), for cash an amount field with "Uang pas" and the next round banknote amounts, a large change figure, and "Bagi metode" for several allocations. The settlement rules below are unchanged. Success shows the change, Cetak struk, and **Pesanan baru**.
- Split, move table, cancel bill, cancel or void a line stay available from the order's "Lainnya" menu, with the same rules.
- Keyboard: `/` focuses search, Enter adds the highlighted item, F9 opens payment, Enter in the payment dialog settles when the amount is valid.

### Tables and split bills

- Several bills may share one table in an outlet. Assigning or moving an open bill changes only its table reference, not its items or payments. The target must be an active table in the same outlet.
- A table is occupied while any non-canceled, not-operationally-closed bill is assigned, including prepaid bills. Never infer vacancy from `PAID` alone.
- A table-release action succeeds only when all its assigned bills are settled/canceled and every non-canceled/non-void item is delivered. It closes the eligible bills together, recording the releasing actor; otherwise it explains the remaining work and changes nothing. Waiters may close bills only through this action.
- Cashier/supervisor/admin can close an individual eligible bill; other unclosed bills keep the table occupied. Preserve the historical table reference after closure.
- Split only an `OPEN`, unsettled bill into a newly numbered bill in the same outlet. Select whole line items; quantity splitting is out of scope. Destination inherits service type/mode and may retain the same table or have no table.
- Split moves existing items atomically, preserving item identity, snapshots, station, and fulfillment state. It does not duplicate kitchen tickets or move/create payments. Reject canceled/void items and selections that leave no active item on the source bill.

## Kitchen and waiter workflow

| Current item state | Allowed next state | Authorized actor and condition |
| --- | --- | --- |
| `ADDED` | `SENT` | Cashier/supervisor/admin submits to its outlet station; prepaid bill must already be settled |
| `ADDED` | `READY` | Submission of a skip-kitchen product under the same payment-mode rule |
| `ADDED` | `CANCELED` | Cashier/supervisor/admin, only before settlement |
| `ADDED` | `VOID` | Supervisor/admin, reason required, only after settlement |
| `SENT` | `IN_PREP` | Assigned kitchen staff, supervisor, or admin |
| `SENT` | `CANCELED` | Cashier/supervisor/admin, reason required, only before settlement |
| `SENT` | `VOID` | Supervisor/admin, reason required, only after settlement |
| `IN_PREP` | `READY` | Assigned kitchen staff, supervisor, or admin |
| `IN_PREP` | `VOID` | Supervisor/admin, reason required |
| `READY` | `DELIVERED` | Waiter/cashier/supervisor/admin |
| `READY` | `VOID` | Supervisor/admin, reason required |
| `DELIVERED` | `VOID` | Supervisor/admin, reason required, only before settlement (a dish sent back) |

- `CANCELED` and `VOID` are terminal, and so is `DELIVERED` once the bill is paid. Reject skipped, reversed, or stale transitions.
- A void before settlement removes the item's amount from the bill total. A void after settlement (a paid void) keeps the settled total, recorded revenue, payments, and receipt unchanged; it only ends the item's fulfillment so the bill can close. No refund is created; any compensation to the customer happens outside the system. Paid voids are flagged and reported separately.
- Kitchen queues show only the selected outlet/station's submitted or in-preparation items, oldest submission first, with bill/table, quantities, modifiers, notes, and timestamps. Ready items appear on waiter screens rather than remaining in production queues.
- Waiter groups ready items by table, or by bill for takeaway; delivery can happen item by item. No automatic delivery when taking payment or closing a takeaway bill.
- Prepaid: order → full settlement → submit → production → delivery → explicit closure. Postpaid: submit/fulfill before settlement is allowed; closure still requires settlement and delivery.
- Separate devices see submitted orders and state changes without a manual reload. Read refresh is sufficient; WebSockets and a specific transport are not requirements. Show stale/loading/error state rather than presenting a failed refresh as current data.
- **(rev 2)** The kitchen screen shows one card per bill and station: bill number, table or customer name, service type, minutes since submission (with a text cue, not only color, past 10 and 20 minutes), lines with quantities, choices, and notes. A sound plays for a new card and can be muted per device.

### Outlet flow options

**(rev 2)** Stored on the outlet, changed by its company admin or supervisor, audited. They change which steps a person performs, never the item states above: a shortened step applies every intermediate transition in one transaction, with the same actor and time, each recorded.

| Option | Default | When off |
| --- | --- | --- |
| Dapur dua langkah | Off | One kitchen button, **Selesai**, moves the card's lines `SENT` → `IN_PREP` → `READY`. When on, the kitchen taps Mulai, then Siap, as today. |
| Pakai layar pelayan | Off | The Pelayan screen and entry are hidden. A line that becomes `READY` (from the kitchen, or skip-kitchen on submission) also becomes `DELIVERED` in the same transaction by the same actor. When on, delivery happens on the waiter screen as today. |
| Tutup otomatis | On | Off means bills close only by the explicit close or table-release action, as today. When on, a bill closes in the transaction that makes it eligible (its settlement, or the delivery or void of its last live line), with that action's actor, and its table frees if no other unclosed bill remains. |

With both kitchen options off and automatic closure on, a postpaid dine-in order runs: Simpan → kitchen Selesai → Bayar (closes). A prepaid order runs: Bayar → kitchen Selesai (closes). AC-05 and AC-06 keep testing the full path with every option set to the slow variant.

## Cashier shifts

**(rev 2)** A shift records the cash drawer of one cashier at one outlet, from opening float to counted cash at close.

- **Who.** Cashier, supervisor, and company admin open, use, and close their own shift at an outlet they are assigned to. Supervisor and company admin see every shift of their outlets and may force-close a shift left open (counted cash and a reason required). Waiter and kitchen roles have no shift.
- **One open shift per account and outlet.** An account may have open shifts at two outlets. Several cashiers may have their own open shifts at the same outlet (separate drawers).
- **Required for settlement.** Settling a bill requires the acting account to have an open shift at the bill's outlet; the settlement records that shift. Without one, the cashier is asked to open a shift (opening float, quick amounts) and then continues. Taking orders, Simpan, and kitchen work need no shift. An outlet cannot turn this requirement off.
- **Open.** Opening float is a non-negative integer rupiah amount (zero allowed). A shift number is unique per outlet (`OUTLETCODE-S-YYYYMMDD-NN`, outlet-local date, like bill numbers).
- **Cash in and out.** During an open shift its owner records cash in or cash out: positive amount, reason (*Tambah modal*, *Belanja*, *Setor ke pemilik*, or free text), time. Append-only, like payments. They do not change sales.
- **Expected cash** = opening float + cash allocations of the shift's settlements (allocated amount, never tender; change does not count) + cash in − cash out. Paid voids do not change it. Cash refunds taken from the shift's drawer are subtracted (see [Charges, discounts, and refunds](#charges-discounts-and-refunds)).
- **Close.** The owner enters the counted cash. The difference (counted − expected) is shown after the count is entered, not before (blind close). A non-zero difference needs a note. Closing records counted cash, expected cash, difference, note, actor, and time in one transaction with an audit event. A closed shift is immutable. Closing does not require all bills to be closed: unclosed bills belong to the outlet and are settled later in whichever shift settles them; the close screen lists them as a warning.
- **Across midnight.** A shift may stay open past midnight; its date is the opening date. Reports by business date still use each settlement's business date.
- **Shift recap** (screen and printable): cashier, outlet, opened/closed times, settled bill count, sales total, totals per payment method, cash in/out lines, expected, counted, difference, note, and paid voids during the shift (shown apart). Shift list per outlet with filters: open, closed, with difference, cashier, date.
- **Concurrency.** Opening, cash movements, settlement, and closing check the shift's state in the same transaction that writes. A settlement or cash movement racing a close either lands before the close and is counted, or fails with a conflict; it never lands in a closed shift. Opening carries an operation key.
- **Reports and audit.** The sales report gains filters by shift and by cashier. Shift open, cash in/out, close, and force-close are audited.

## Settlement, integrity, and receipts

- Server computes the total from non-canceled/non-void item snapshots at settlement time: the subtotal is the sum of `(unit product price + selected modifier prices) × quantity`, and [Charges, discounts, and refunds](#charges-discounts-and-refunds) turns it into the total. Client totals are not authoritative. Once settled, the total is fixed.
- A settlement on a positive-total bill contains one or more positive payment allocations using `CASH`, `QRIS`, `TRANSFER`, `DEBIT`, `CREDIT`, or `OTHER`. Their sum must equal the bill total exactly. A zero-total, nonempty bill is settled with no allocation. Reject underpayment, over-allocation, canceled/closed/empty bills, or another settlement on an already paid bill.
- For cash, distinguish tendered amount and change from the amount allocated to sales. Change cannot be negative and does not increase recorded revenue.
- These methods record payments; they do not initiate or confirm transactions with banks, QRIS providers, or card terminals. Cashier confirms externally completed non-cash payments.
- Validate and persist allocations, bill payment status, immutable receipt snapshot, and audit event in one transaction. A failure rolls back all parts. No standalone partially persisted allocations.
- Payments are append-only, with actor, time, method, and optional external reference. No update/delete payment endpoint. Refunds are not represented by editing paid bills.
- Receipt records outlet identity, bill number, time, item/modifier price snapshots, totals, allocations, and cash change. Browser print and reprint use that snapshot; later settings changes cannot rewrite it. Print failure leaves the committed settlement intact and allows reprint without another payment.
- Closure requires a settled bill and all non-canceled/non-void items delivered. Closure records actor/time without rewriting sale values.

### Concurrency and retries

- Item edits, submission, split, state transitions, settlement, and closure check their preconditions (expected bill/item state) inside the same transaction that applies them. A request against a stale state fails with a conflict and changes nothing.
- Requests that create records (new bill, split, settlement) carry an operation key. Retrying with the same key and payload returns the original result; a changed payload with that key is rejected. Two devices settling the same bill cannot create duplicate revenue.
- State transitions and closure carry no operation key. A retry that finds the transition already applied gets a conflict with the current state, never a second application. The UI then refreshes and shows the current state instead of an error that implies nothing happened.

## Charges, discounts, and refunds

Agreed with the user on 2026-12-24. Menu prices never include tax or service: they are added as their own lines. Every amount is a whole rupiah, and one pure function computes them for the server and for every screen.

```
subtotal   = sum of the counted lines
discount   = the bill's discount, never more than the subtotal
service    = round((subtotal − discount) × service rate)          dine-in only
tax (PB1)  = round((subtotal − discount + service) × tax rate)    dine-in and takeaway
rounding   = rounded total − (subtotal − discount + service + tax)
total      = subtotal − discount + service + tax + rounding
```

- **Outlet settings.** Service rate and PB1 rate (0–100 percent, up to two decimals; 0 is off), rounding (none, Rp100, or Rp500, to the nearest step with halves up; a positive amount never rounds to zero), and the largest discount a cashier may give (0–100 percent of the subtotal; 0 means cashiers cannot). All start at 0 or none, so an outlet that changes nothing sells as before. Set by a company admin or a supervisor of the outlet, audited.
- **When rates apply.** An open bill shows the rates the outlet has now. Settlement computes with the rates of that moment and records every component; a settled bill and its receipt never change. A rate changed between opening the payment dialog and paying makes the payment fail on its total, like any other change to the bill.
- **Discount.** One per open bill: a percent (1–100) or a rupiah amount, with a required reason. A supervisor or company admin gives any discount. A cashier gives one only within the outlet's limit; a rupiah discount is checked against the subtotal again at settlement, so removing lines cannot widen a cashier's discount past the limit. Any cashier-level account removes a discount. A bill with a discount cannot be split: remove the discount first. Set and removal are audited.
- **Refund.** Full bill only, once, by a supervisor or company admin, with a required reason and an operation key. A bill with total 0 has nothing to refund. It returns the money by the methods it was paid with; non-cash money is returned outside the system, like it was taken. A cash portion names an open shift of the outlet, whose expected cash it lowers. The refund records every component of the sale, voids the lines not yet delivered (not reported as paid voids), and closes the bill where the outlet closes automatically. The bill stays `PAID`, marked refunded; its receipt is unchanged and a reprint says it was refunded.
- **Reports.** Sales stay the settled totals by sale date. Refunds are reported by refund date, with their count and amount, and net sales are sales minus refunds. Discount, service, PB1, and rounding totals are net of the refunds of the range. A shift recap shows the cash refunds taken from its drawer.

## Sales visibility and audit

- Company admin views consolidated sales and an outlet breakdown; supervisor sees only assigned outlets. Other operational roles have no sales-report permission by default.
- Basic report: local date range, outlet filter, settled bill count, sales total, payment-method totals, paid-void count and amount (shown separately; they do not reduce sales), and access to authorized bill/receipt details. Aggregate by settlement time; canceled/open bills are not sales, and cash tender/change must not inflate method totals.
- Audit critical changes with company/outlet, actor, timestamp, entity, action, and applicable reason: company creation, membership/role/station-assignment changes, menu/price changes, outlet timezone changes, item cancellation/void (including paid voids), bill cancellation, split, table assignment/move, settlement, table release, and closure. Do not include passwords or session tokens. A change made from a paired screen is recorded under the manager who paired it and names the screen.
- Consolidated queries apply the same server authorization as outlet queries; no client-side filtering of an unrestricted dataset.

## Starter integration constraints

- Keep Hono request handling, React app/admin areas, native SQLite Durable Object storage, cookie sessions, password safeguards, and existing global settings behavior.
- Reuse the established feature shape: contracts/validation, feature server functions, typed database RPC delegation, thin API routes, and UI route pages. Do not port SvelteKit/Drizzle repositories or add parallel controller/service/repository layers.
- Restaurant migrations are append-only with a `resto_` prefix. Existing starter migration history and data must remain readable; spec work itself changes no migrations or runtime code.
- Keep the current single database object for the initial implementation. Scope enforcement and atomicity are mandatory even though companies share physical storage. Revisit physical sharding only after measured capacity or isolation requirements justify it.
- Restaurant admin pages/API require company-aware permissions; do not expose them through the starter's global-admin guard alone or broaden access to global user/settings endpoints. Company creation is the one restaurant action behind the starter-admin guard.
- Use Indonesian interface text/errors and English code/docs. Cashier, kitchen, and waiter screens support touch input, labeled controls, keyboard access, visible focus, and statuses distinguishable without color alone.
- No anonymous restaurant-data endpoints. Preserve existing same-origin write protection, input/body limits, session expiry, and account security.

## Acceptance criteria

| ID | Scenario and required result |
| --- | --- |
| AC-01 | Create one company with outlets A/B. Publish one shared product with different prices/stations; orders at A/B use their own configuration and later edits at A do not affect B. |
| AC-02 | A user assigned only outlet A cannot list/read/mutate B's bills, tables, menu administration, queues, receipts, or reports, including direct requests with guessed IDs. Cross-company references are rejected without writing data. |
| AC-03 | One account switches between authorized companies/outlets; roles follow the selected membership, and revocation blocks its next request. Global starter admin status alone grants no restaurant access, and a non-admin account (including a freshly signed-up one) cannot create a company even when none exists. |
| AC-04 | Attempt to remove the last company admin or use a foreign-company product/local foreign-outlet station. Reject without partial changes; existing history remains accessible to authorized members. |
| AC-05 | Postpaid dine-in completes order → station queue → ready → delivery → full settlement → closure. Each action appears once with correct actor and timestamps; only closure frees its table when no other active bill remains. |
| AC-06 | Prepaid bill is settled before production and remains table-occupying during preparation/delivery. A second bill can use the same table; closing one cannot free it while another remains unclosed. Early table release fails atomically. A waiter's successful release closes the eligible bills with the waiter as actor. |
| AC-07 | Split selected whole active lines into a new same-outlet bill. Original item identities/production state remain, totals are conserved, and no kitchen duplicate appears. Paid, cross-outlet, empty-source, or invalid-item splits fail without changes. |
| AC-08 | Settle a bill with cash and QRIS allocations totaling the server-computed amount. Underpayment, excess allocation, negative/fractional/malformed amounts, invalid modifiers, and unauthorized payment attempts fail without records or status changes. Cash change is correct. |
| AC-09 | Concurrent/retried settlement records one sale and one receipt. Transaction failure leaves no allocations or paid state. A conflicting operation-key payload fails; adding/editing items after settlement fails and further ordering uses a new bill. A retried state transition or closure returns a conflict with the current state and is applied once. |
| AC-10 | Unpaid cancellation/authorized void (a delivered line included) updates totals and audit; disallowed roles/transitions fail, cashiers/kitchen cannot void, and a delivered line of a paid bill cannot be voided. Kitchen staff cannot act on another station. Catalog/price edits do not rewrite an existing line or receipt. |
| AC-11 | Takeaway follows production/delivery rules without a table. A skip-kitchen line becomes ready on submission, not delivered automatically. A zero-total nonempty bill settles with no allocation and completes without fabricating payment revenue. |
| AC-12 | Payment succeeds even if print fails; reprint matches the original snapshot and does not add revenue. Outlet-local midnight boundaries and concurrent bill creation produce correctly scoped, unique bill numbers. Changing the timezone of an outlet that has bills is rejected. |
| AC-13 | Sales across A/B equal the sum of authorized settled bills and allocations for the selected local dates, excluding open/canceled bills and cash change. Paid voids appear separately without reducing sales. Supervisor A cannot request B or company-wide totals. |
| AC-14 | A second device sees a submitted order and delivery update without manual reload; refresh failure is visible and does not optimistically mark a failed mutation successful. |
| AC-15 | Existing authentication, global-admin restrictions/settings, and starter data survive migrations. No public restaurant data leaks; unauthorized UI access and direct API access are both rejected. |
| AC-16 | A prepaid item that is `SENT` after settlement is voided by a supervisor with a reason. Settled total, payments, receipt, and sales stay unchanged; the void is audited and reported as a paid void; the bill can then close and free its table. A cashier attempting the same void is rejected. |
| AC-17 | **(rev 2)** From an empty database, a starter administrator completes the wizard (business, outlet, three items, four tables) and settles a first order without leaving the restaurant area. The outlet has a "Dapur" station; the items are published with their prices. A non-administrator account without membership cannot reach the wizard's company step, in the UI or by direct request. Re-running a half-finished wizard creates no duplicates. |
| AC-18 | **(rev 2)** One product form save with one outlet creates the product and a published menu entry atomically; a failure (foreign station, invalid price) leaves neither. With outlets A and B, unchecking B creates no entry at B, and a "harga khusus" at A leaves B's price unchanged (AC-01 still holds). |
| AC-19 | **(rev 2)** Tapping an item without choices adds one portion and creates the bill on the first tap; repeating the tap with the same operation key creates no second bill. An item with a required choice cannot be added without it. |
| AC-20 | **(rev 2)** Simpan marks the bill postpaid and submits its new lines once; a retried Simpan submits nothing twice. Bayar on a bill without submitted lines marks it prepaid and settles and submits in one transaction; if submission fails (archived station), the settlement rolls back too. After a line is submitted, the mode can no longer change. |
| AC-21 | **(rev 2)** With *Dapur dua langkah* off, one Selesai records `SENT` → `IN_PREP` → `READY` with one actor and time; with *Pakai layar pelayan* off, the same transaction records `DELIVERED`, and the waiter screen and its API are unavailable. With *Tutup otomatis* on, the settlement or delivery that makes a bill eligible closes it and frees its table only when no other unclosed bill remains. Every option set to the slow variant reproduces AC-05 and AC-06. |
| AC-22 | **(rev 2)** Settlement without an open shift of the actor at that outlet is rejected without writes. A second open shift for the same account and outlet is rejected. Two cashiers with their own shifts at one outlet each see only their own settlements in their expected cash. |
| AC-23 | **(rev 2)** Expected cash equals float + cash allocations + cash in − cash out for a shift with cash, QRIS, split-method, zero-total, and paid-void bills; tender and change do not count. A non-zero difference without a note is rejected. A closed shift rejects cash movements, settlements, and edits. |
| AC-24 | **(rev 2)** A settlement racing a close either counts in the shift or fails with a conflict; it never belongs to a closed shift. Retrying an open with the same operation key returns the same shift. |
| AC-25 | **(rev 2)** A supervisor force-closes another cashier's forgotten shift with counted cash and a reason, audited with both actors. A cashier cannot read or close another cashier's shift, and a supervisor of outlet A cannot see shifts of outlet B. |
| AC-26 | **(rev 2)** The shift recap's sales and method totals equal the sum of the shift's settlements and match the sales report filtered by that shift. |
| AC-27 | With service 5% and PB1 10%, a dine-in bill's total, receipt, payment rows, shift recap, and report agree on subtotal, service, tax, rounding, and total; a takeaway bill has no service. With all settings at their start values the total equals the subtotal. A payment computed with an old rate or discount is rejected without writes. |
| AC-28 | A cashier gives a discount up to the outlet's limit and not above it, also after lines are removed; a supervisor gives any discount; without a reason none is given. A discounted bill cannot be split. |
| AC-29 | A supervisor refunds a paid bill once: a retry with the same key returns the same refund, a second refund is rejected, and cashiers cannot. Cash comes out of an open shift of that outlet and lowers its expected cash; a closed shift or another outlet's shift is rejected. Undelivered lines are voided. |
| AC-30 | A refund counts on its own date: that day's net sales and tax drop by the refunded amounts while the sale day's figures stay. |

## Definition of done

- Every acceptance criterion passes against actual Worker/database behavior for scope boundaries, financial atomicity/concurrency, and state transitions.
- The browser cashier/kitchen/waiter flow is exercised end to end.
- Compilation alone is not acceptance. This document does not claim those checks have been run.
- **(rev 2)** A browser walkthrough from an empty database to the first closed bill, with default flow options, takes the cashier no more than one screen after setup, and the step count is recorded in the PLAN Log next to the 2026-12-10 baseline (about 25 steps, 8 pages).

## Source references

The legacy implementation is evidence for workflows, not the authority when it conflicts with this spec.

- `../ahwal-resto/src/shared/db/schema.ts`: global catalog/tables/kitchens/users/bills; no company/outlet ownership.
- `../ahwal-resto/src/features/billing/billing.repository.ts`: item snapshots, split, cancellation/void, operational closure.
- `../ahwal-resto/src/routes/api/bills/[billId]/payments/+server.ts`: legacy incremental payments; not the full-settlement contract specified here.
- `../ahwal-resto/src/features/tables/tables.repository.ts`: legacy occupancy tied to `OPEN`; not the prepaid-safe occupancy specified here.
- `../ahwal-resto/src/features/kitchen/` and `src/features/waiter/`: production/delivery workflows.
- `../ahwal-resto/docs/initial-mvp/ahwal_resto_prd_final_mvp.md` and `ahwal_resto_executive_decision_billing_flow.md`: full settlement, new bill after payment, multi-bill/multi-kitchen intent.
- Starter `README.md`, `src/server/db.ts`, `src/server/migrations.ts`, and `src/features/auth/contract.ts`: integration patterns and current database/auth boundaries.
