# RuangDerma: application requirements

## Scope (user decision, 2026-11-23)

This section wins over everything below it and over DESIGN, PLAN and INVENTORY. The app is a focused donation tool, like `usecase/event`: **campaigns, donations, payments**. Nothing else is built unless the user asks for it.

In scope:

- Campaigns: categories, story and updates, cover, the eight form variants, target, deadline, unique code, publish/archive, the public listing and campaign page.
- Donations: guest checkout (donors have **no accounts**), the private invoice link, transfer proof and report, the public receipt (kuitansi), the donor and prayer list.
- Payments: manual bank transfer confirmed by the team, and Duitku (PLAN phase 4, not built yet).
- The app is called **RuangDerma** (user decision 2026-12-26; "Donasi" before). "Donasi" stays the word for a gift, and the technical names stay `donasi`/`donations`.
- Joining the team: only an administrator makes accounts. Signing up is always closed, by password and through Google (user decision 2026-12-26).
- The team: administrators (campaigns, bank accounts, settings, users, backup, reversals) and CS members (the donation queue, confirming transfers, reports). Every CS sees every donation; there is no per-campaign assignment. A CS contacts a donor through a `wa.me` link from the donation's detail.
- Reports with XLSX export, spam limit and Turnstile, the floating WhatsApp button, timezone/currency/brand/receipt settings.

Out of scope (removed on 2026-11-23, code and tables deleted, migration `donations_0025_scope`): donor and fundraiser accounts (signup, profile, bank, identity verification, reverse number verification, CS-assisted password reset), fundraisers and commissions (phase 6), contacts and groups, follow-up tasks and schedules, the job operator screen, per-campaign CS assignment and the `canMarkPaid` permission, imports and the DonasiAja data migration (phase 9), embeds and stored listings, social proof, CTA modes and the external button, tracking pixels and the Conversion API, IP/number block lists. The DonasiAja inventory is no longer a baseline: a feature it lists is built only when the user asks for it.


## Confirmed decisions

- One organization per installation (approved by the user).
- Campaigns are managed by the organization's internal team. External users do not self-publish campaigns as independent campaigners.
- ~~Donors and fundraisers may have accounts~~ — replaced by the 2026-11-23 scope: donors give as guests; only the team has accounts.
- The replacement uses the existing Hono/React/Cloudflare starterkit and its established UI/UX conventions, not the WordPress administration interface.
- ~~Full migration of available historical and operational data is required~~ — dropped on 2026-11-23 (no migration). Originally: (approved by the user), including donation history rather than leaving it only in the old system. Additional WordPress identity/media exports, explicit mappings and count/amount/status reconciliation are prerequisites for cutover.
- UI/UX uses native starterkit conventions (approved by the user), with the approved event-inspired campaign workspace direction below.
- Candidate patterns verified in `usecase/event` source: combined internal app (`src/project/config.ts`); entity workspace with status/preview/share header and grouped navigation switching to a select on mobile (`src/features/event/app/EventWorkspace.tsx`); shared DataTable/facets with detail sheets (`app/orders/OrdersPage.tsx`); payment choices, QR and waiting/error states (`site/PaymentStep.tsx`). Reuse these interaction patterns for campaigns and donations, not event-domain tables, tickets or checkout reservations. Its Duitku integration (QRIS, POP, signed callback, status check) is the model for the initial gateway (user decision 2026-11-22, below). This was source inspection, not a visual runtime audit.
- Approved workspace direction: one internal application with permission-aware management navigation; a per-campaign workspace with title/status/preview/share and sections for summary, donations, content/form, follow-up, fundraisers, reports and settings; mobile section select; native tables/filters and donation detail sheets; explicit confirmed payment actions rather than accidental status toggles; mobile-first public payment/status screens. Adapt interaction patterns from event without importing event-domain behavior.
- Approved design acceptance boundary: migrated counts/amounts/status/history must reconcile; users must not access data outside their permissions; duplicate payment callbacks must not duplicate donations or commission; notification processing must not cause duplicate sends; the donation flow must be completable on mobile. These need concrete scenarios in the implementation plan and isolated verification before cutover.
- No automated donor messaging in the release (decided by the user, 2026-11-21): no email and no WhatsApp gateway. Donor messages are composed by CS through `wa.me` links; login uses the WhatsApp number; password reset goes through CS and an administrator. Automated email (Resend) and WhatsApp (Wanotif) delivery is an optional final phase, outside the release gate.
- Initial payments: manual transfer and Duitku only, as in `usecase/event` (decided by the user, 2026-11-22). Flip, iPaymu, Tripay, Midtrans, Remit Cepat and Moota are an optional later phase, outside the release gate. Manual transfers are confirmed by CS/administrator by hand, helped by the unique code. Migrated history paid through the old gateways is imported as history.
- ~~The complete DonasiAja feature inventory is the discovery baseline.~~ — dropped on 2026-11-23: the inventory is reference material only (see Scope above).

## Discovery and safety constraints

- Evidence: DonasiAja 2.2.5 source (`donasiaja/`) and the plugin SQL dump (the single `.sql` file) in the user's local `Resources/donasiaja/` folder, whose location differs per computer, and read-only observation of the live installation.
- Discovery did not submit donations, change payment states/settings, send notifications, import records, or process payouts. Ordinary navigation may update server logs or counters.
- Eight public form variants are supported in inspected code. Agricultural zakat works within the zakat-calculator subtype; the extra type-9 admin option is persistable but has no corresponding public rendering branch.
- Payment providers, callbacks, imports, scheduled sends and payouts were inspected in source, not end-to-end exercised. Behavioral verification requires an authorized isolated environment.
- The dump has 27 plugin tables versus 29 expected by the current installer, missing newer columns, no WordPress identity/content/media tables, and no uploaded binaries. It is not a complete site backup.
- No production cutover or data migration is authorized by discovery alone.

## Approval boundary

Discovery, the single-organization model, full historical/operational migration requirement, native-starterkit UI direction, event-inspired campaign workspace, technical design and implementation plan are approved. See [DESIGN.md](DESIGN.md) and [PLAN.md](PLAN.md) for per-feature contracts and verification gates. Approval covers documents only. No application implementation, deployment, service activation, production migration or cutover is authorized.
