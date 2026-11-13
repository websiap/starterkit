# Restaurant POS Spec

Status: agreed 2026-11-11 on `usecase/resto`. Implemented 2026-11-12: every step of [PLAN.md](./PLAN.md) is done and AC-01 to AC-16 are covered by tests (the AC → test table is in PLAN.md). Not yet verified: a real deployment, real printers, load, and the legacy data (no import was built); see the step 10 entry in the PLAN.md Log.

Rebuild the operational workflows of Ahwal Resto on this Hono/React/Cloudflare starter. A company can operate multiple outlets without duplicating its product catalog or mixing outlet transactions, kitchen queues, tables, or staff access. Different companies are isolated from each other; a company is not just a display label.

This document holds requirements and acceptance criteria only, not an implementation plan.

A visual version with diagrams and a clickable prototype lives in [spec.html](./spec.html) (Indonesian, open it in a browser). When the two disagree, this file wins.

## Goals

- A complete cashier → kitchen → waiter → payment/closure workflow, including prepaid service.
- Company-level administration (catalog, outlets, memberships) and outlet-level operation (menu, tables, kitchens, bills).
- Server-enforced company/outlet scope on every read and write.
- Atomic, idempotent settlement with immutable receipts and an audit trail.

## Non-goals

- Implementation, deployment, or data import from the old Ahwal database in this specification change.
- Offline-first storage, RxDB, WebRTC, synchronization/conflict resolution, or a local-network server.
- Direct ESC/POS, Bluetooth/USB printer connections, cash drawers, and hardware certification; browser printing remains included.
- Refunds, paid-sale corrections, partial-payment sessions, split quantities, merging bills, reservations, table/party sessions, and delivery-platform ordering.
- Inventory/recipes/purchasing, accounting, loyalty, complex promotions, tax/service-charge calculations, advanced analytics, cash-shift reconciliation, and SaaS subscription billing.
- PIN login, employee payroll/attendance, payment-gateway settlement verification, multi-currency, and per-tenant physical database sharding.

## Defaults

The company/outlet separation and shared-catalog direction follow the preceding discussion. The following defaults make this spec executable without importing conflicting legacy behavior; they are product choices, not claims about existing functionality:

- Retain starter username/password sessions; do not port PIN/JWT authentication.
- Use full settlement per bill, allowing several payment methods in one settlement. No installment or outstanding-payment sessions.
- Keep payment completion separate from fulfillment and table release.
- Support several bills on one table; no reservations, table merging, or seating-party management.
- Include browser-printable receipts and basic sales reports; exclude direct thermal-printer integration, refunds, and offline sync.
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
- Company admins create accounts or assign existing accounts without learning or resetting another company's member credentials. Existing password-change and account-recovery protections remain intact.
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

## Administration and menu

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
- Add/edit items only while `OPEN`, before the affected items enter production. Canceling or voiding an item before settlement preserves an audit record and excludes its amount from the bill total.
- Ordering again after settlement creates a new bill. The settled bill's items, quantities, prices, table assignment, and payments cannot be financially rewritten. Fulfillment status changes, voids after payment (see Kitchen and waiter workflow), and operational closure remain allowed; none of them change the settled total.
- Cancel a bill only while `OPEN` with no settlement and no active production/fulfilled items. Resolve eligible items through their cancellation/void rules first; retain financial and audit history.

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

- `DELIVERED`, `CANCELED`, and `VOID` are terminal. Reject skipped, reversed, or stale transitions.
- A void before settlement removes the item's amount from the bill total. A void after settlement (a paid void) keeps the settled total, recorded revenue, payments, and receipt unchanged; it only ends the item's fulfillment so the bill can close. No refund is created; any compensation to the customer happens outside the system. Paid voids are flagged and reported separately.
- Kitchen queues show only the selected outlet/station's submitted or in-preparation items, oldest submission first, with bill/table, quantities, modifiers, notes, and timestamps. Ready items appear on waiter screens rather than remaining in production queues.
- Waiter groups ready items by table, or by bill for takeaway; delivery can happen item by item. No automatic delivery when taking payment or closing a takeaway bill.
- Prepaid: order → full settlement → submit → production → delivery → explicit closure. Postpaid: submit/fulfill before settlement is allowed; closure still requires settlement and delivery.
- Separate devices see submitted orders and state changes without a manual reload. Read refresh is sufficient; WebSockets and a specific transport are not requirements. Show stale/loading/error state rather than presenting a failed refresh as current data.

## Settlement, integrity, and receipts

- Server computes the total from non-canceled/non-void item snapshots at settlement time: sum of `(unit product price + selected modifier prices) × quantity`. Client totals are not authoritative. Once settled, the total is fixed.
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

## Sales visibility and audit

- Company admin views consolidated sales and an outlet breakdown; supervisor sees only assigned outlets. Other operational roles have no sales-report permission by default.
- Basic report: local date range, outlet filter, settled bill count, sales total, payment-method totals, paid-void count and amount (shown separately; they do not reduce sales), and access to authorized bill/receipt details. Aggregate by settlement time; canceled/open bills are not sales, and cash tender/change must not inflate method totals.
- Audit critical changes with company/outlet, actor, timestamp, entity, action, and applicable reason: company creation, membership/role/station-assignment changes, menu/price changes, outlet timezone changes, item cancellation/void (including paid voids), bill cancellation, split, table assignment/move, settlement, table release, and closure. Do not include passwords or session tokens.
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
| AC-10 | Unpaid cancellation/authorized void updates totals and audit; disallowed roles/transitions fail, and cashiers/kitchen cannot void. Kitchen staff cannot act on another station. Catalog/price edits do not rewrite an existing line or receipt. |
| AC-11 | Takeaway follows production/delivery rules without a table. A skip-kitchen line becomes ready on submission, not delivered automatically. A zero-total nonempty bill settles with no allocation and completes without fabricating payment revenue. |
| AC-12 | Payment succeeds even if print fails; reprint matches the original snapshot and does not add revenue. Outlet-local midnight boundaries and concurrent bill creation produce correctly scoped, unique bill numbers. Changing the timezone of an outlet that has bills is rejected. |
| AC-13 | Sales across A/B equal the sum of authorized settled bills and allocations for the selected local dates, excluding open/canceled bills and cash change. Paid voids appear separately without reducing sales. Supervisor A cannot request B or company-wide totals. |
| AC-14 | A second device sees a submitted order and delivery update without manual reload; refresh failure is visible and does not optimistically mark a failed mutation successful. |
| AC-15 | Existing authentication, global-admin restrictions/settings, and starter data survive migrations. No public restaurant data leaks; unauthorized UI access and direct API access are both rejected. |
| AC-16 | A prepaid item that is `SENT` after settlement is voided by a supervisor with a reason. Settled total, payments, receipt, and sales stay unchanged; the void is audited and reported as a paid void; the bill can then close and free its table. A cashier attempting the same void is rejected. |

## Definition of done

- Every acceptance criterion passes against actual Worker/database behavior for scope boundaries, financial atomicity/concurrency, and state transitions.
- The browser cashier/kitchen/waiter flow is exercised end to end.
- Compilation alone is not acceptance. This document does not claim those checks have been run.

## Source references

The legacy implementation is evidence for workflows, not the authority when it conflicts with this spec.

- `../ahwal-resto/src/shared/db/schema.ts`: global catalog/tables/kitchens/users/bills; no company/outlet ownership.
- `../ahwal-resto/src/features/billing/billing.repository.ts`: item snapshots, split, cancellation/void, operational closure.
- `../ahwal-resto/src/routes/api/bills/[billId]/payments/+server.ts`: legacy incremental payments; not the full-settlement contract specified here.
- `../ahwal-resto/src/features/tables/tables.repository.ts`: legacy occupancy tied to `OPEN`; not the prepaid-safe occupancy specified here.
- `../ahwal-resto/src/features/kitchen/` and `src/features/waiter/`: production/delivery workflows.
- `../ahwal-resto/docs/initial-mvp/ahwal_resto_prd_final_mvp.md` and `ahwal_resto_executive_decision_billing_flow.md`: full settlement, new bill after payment, multi-bill/multi-kitchen intent.
- Starter `README.md`, `src/server/db.ts`, `src/server/migrations.ts`, and `src/features/auth/contract.ts`: integration patterns and current database/auth boundaries.
