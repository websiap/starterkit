# Fundraising application requirements

## Confirmed decisions

- One organization per installation (approved by the user).
- Campaigns are managed by the organization's internal team. External users do not self-publish campaigns as independent campaigners.
- Donors and fundraisers may have accounts; the single-organization boundary does not remove those capabilities.
- The replacement uses the existing Hono/React/Cloudflare starterkit and its established UI/UX conventions, not the WordPress administration interface.
- Full migration of available historical and operational data is required (approved by the user), including donation history rather than leaving it only in the old system. Additional WordPress identity/media exports, explicit mappings and count/amount/status reconciliation are prerequisites for cutover.
- UI/UX uses native starterkit conventions (approved by the user), with the approved event-inspired campaign workspace direction below.
- Candidate patterns verified in `usecase/event` source: combined internal app (`src/project/config.ts`); entity workspace with status/preview/share header and grouped navigation switching to a select on mobile (`src/features/event/app/EventWorkspace.tsx`); shared DataTable/facets with detail sheets (`app/orders/OrdersPage.tsx`); payment choices, QR and waiting/error states (`site/PaymentStep.tsx`). Reuse these interaction patterns for campaigns and donations, not event-domain tables, tickets or checkout reservations. Its Duitku integration (QRIS, POP, signed callback, status check) is the model for the initial gateway (user decision 2026-11-22, below). This was source inspection, not a visual runtime audit.
- Approved workspace direction: one internal application with permission-aware management navigation; a per-campaign workspace with title/status/preview/share and sections for summary, donations, content/form, follow-up, fundraisers, reports and settings; mobile section select; native tables/filters and donation detail sheets; explicit confirmed payment actions rather than accidental status toggles; mobile-first public payment/status screens. Adapt interaction patterns from event without importing event-domain behavior.
- Approved design acceptance boundary: migrated counts/amounts/status/history must reconcile; users must not access data outside their permissions; duplicate payment callbacks must not duplicate donations or commission; notification processing must not cause duplicate sends; the donation flow must be completable on mobile. These need concrete scenarios in the implementation plan and isolated verification before cutover.
- No automated donor messaging in the release (decided by the user, 2026-11-21): no email and no WhatsApp gateway. Donor messages are composed by CS through `wa.me` links; login uses the WhatsApp number; password reset goes through CS and an administrator. Automated email (Resend) and WhatsApp (Wanotif) delivery is an optional final phase, outside the release gate.
- Initial payments: manual transfer and Duitku only, as in `usecase/event` (decided by the user, 2026-11-22). Flip, iPaymu, Tripay, Midtrans, Remit Cepat and Moota are an optional later phase, outside the release gate. Manual transfers are confirmed by CS/administrator by hand, helped by the unique code. Migrated history paid through the old gateways is imported as history.
- The complete DonasiAja feature inventory is the discovery baseline. Disabled features are not silently omitted. Feature disposition and implementation design require approval before coding.

## Discovery and safety constraints

- Evidence: DonasiAja 2.2.5 source (`donasiaja/`) and the plugin SQL dump (the single `.sql` file) in the user's local `Resources/donasiaja/` folder, whose location differs per computer, and read-only observation of the live installation.
- Discovery did not submit donations, change payment states/settings, send notifications, import records, or process payouts. Ordinary navigation may update server logs or counters.
- Eight public form variants are supported in inspected code. Agricultural zakat works within the zakat-calculator subtype; the extra type-9 admin option is persistable but has no corresponding public rendering branch.
- Payment providers, callbacks, imports, scheduled sends and payouts were inspected in source, not end-to-end exercised. Behavioral verification requires an authorized isolated environment.
- The dump has 27 plugin tables versus 29 expected by the current installer, missing newer columns, no WordPress identity/content/media tables, and no uploaded binaries. It is not a complete site backup.
- No production cutover or data migration is authorized by discovery alone.

## Approval boundary

Discovery, the single-organization model, full historical/operational migration requirement, native-starterkit UI direction, event-inspired campaign workspace, technical design and implementation plan are approved. See [DESIGN.md](DESIGN.md) and [PLAN.md](PLAN.md) for per-feature contracts and verification gates. Approval covers documents only. No application implementation, deployment, service activation, production migration or cutover is authorized.
