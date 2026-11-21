# Fundraising implementation plan

Status: approved by the user. Approval covers the documents only; application implementation, deployment, paid-service activation and production migration require separate authorization.

Requirements: [SPEC.md](SPEC.md). Technical contracts and acceptance: [DESIGN.md](DESIGN.md). Phases sequence the full scope; they do not defer disabled DonasiAja features out of the release.

## Execution rules

- Start from the current starter on `usecase/donations` only after design/plan approval and implementation authorization. Inspect the actual branch/worktree first; do not repair unavailable Git metadata or overwrite another user's changes implicitly.
- Project code stays in its own plugin and `src/project/`; use `init-project` for deployment names. Do not copy the event domain or edit starter-owned files on the project branch. A genuinely missing reusable extension needs a separate main change and sync.
- Keep one runnable deterministic regression check for non-trivial invariants; prefer extending an existing feature test over creating redundant tests. Use the repository's workerd/Vitest runner, never `bun test`. Do not permanently test implementation text or wiring.
- Per completed implementation slice: run `bun run check` and `bun run test` once after edits, plus the narrow runtime scenario specified below. Observe changed web surfaces in the actual browser, on desktop and 360px where relevant. Provider simulations test our state machine but never count as sandbox verification.
- No production test gifts, sends, payout changes, imports or settings writes. Sandbox sends need designated authorized recipients. Obtain browser-skill permission before new browser use if not already authorized for that work.
- Retrieve official current provider contracts before implementing each integration. Record safe contract/version evidence and actual sandbox outcomes, never credentials or private payloads. Missing sandbox access blocks that integration's readiness, not the remaining reachable work.
- Implement only files needed by the current slice. Add migrations append-only. Update this checklist and the repository handoff with observed verification and remaining blockers; do not mark a phase complete based only on code presence.

## Phase checklist

### 0. Project setup and runtime proofs

Depends on: approved design/plan and explicit implementation authorization.

- [ ] Establish project branch/names/config, combined app, email-login option, disabled starter home/notes, typed R2 bindings and disabled-effects environment flag. Confirm extension APIs against installed source/types before changing callers.
- [ ] Rebuild the DonasiAja feature inventory from the legacy source into `docs/donations/INVENTORY.md` (feature, evidence location, disposition, phase), without donor records, hashes or credentials. The earlier session-local artifacts were lost; this file is the checklist for "no feature silently omitted".
- [ ] Prove SQL job intent + alarm scheduling atomicity/rollback and earliest-deadline race under the pinned workerd and existing backup lock. Include restart/DbBusy behavior; do not assume the backup lock serializes all writers. Compare the alarm scheduling already shipped in `usecase/infaqlink` (`src/features/infaqlink/server.ts`) and `usecase/qris-bridge` (`src/features/gb/bridge.ts`) and record why the chosen pattern differs where it does.
- [ ] Build the durable job core on that proof: `jobs` table, dedupe key, lease/conditional completion, fair bounded batches, backoff, explicit `unknown`/`failed` outcomes, earliest-deadline re-arm, and the environment + database dispatch fence. Phases 1–4 enqueue work through it (reset emails, asset cleanup, invoice/allocation expiry, success notices, payment reconciliation); phase 5 adds senders, schedules and operator screens.
- [ ] Prove exact integer money transport/storage, decimal parsing, currency scaling and aggregate bounds without unsafe JS numbers.
- [ ] Select pinned Workers-compatible sanitization and XLSX dependencies through minimal runtime proofs; select legacy password/QR dependencies only when their actual inputs require them. Native fetch/WebCrypto remain preferred for provider HTTP/signatures.

Exit: inventory committed; runnable checks demonstrate rollback/wake-up, lease loss/restart and dispatch fence of the job core, and exact monetary boundaries; project-name/core-edit checks pass. No service is live and no external effects are enabled. If the proposed alarm transaction is not supported by installed APIs, revise that design before dependent implementation.

### 1. Accounts, permissions and retained identity

Depends on: phase 0.

- [ ] Add email identity, retained parties, domain staff/assignment, fundraiser enrollment, verification and hashed recovery tokens without expanding core admin/member roles.
- [ ] Implement registration/profile/bank, personal/organization verification and administrator review; preserve foundation session/password/activation rules. Domain routes enforce current actor and row scope, including export/count endpoints.
- [ ] Implement Resend-backed reset and verified-contact changes with expiry, replay prevention, generic public responses, throttling and session revocation. New/unverified contact matching cannot claim old donations.
- [ ] Add inventory-driven legacy hash verification through the starter hook and rehash-on-login; unsupported hashes use reset. Do not import real users into a live service during development.

Exit: guest/donor/fundraiser/CS/admin matrix passes; wrong-owner records appear missing; reset expiry/replay and inactive account handling pass; deleting a login retains linked financial snapshots. Observe member and staff-review screens. A designated Resend delivery proof remains required when sender/recipient access is available.

### 2. Campaign workspace, content and assets

Depends on: phases 0–1.

- [ ] Implement create/edit/clone, lifecycle `draft`/`review`/`published`/`archived` with separate `listed` visibility (DESIGN §3), categories/privacy, slug/short link, target/unlimited/deadline/location, updates and weighted CS assignment.
- [ ] Implement native workspace header, grouped navigation/mobile select, global/per-campaign override editors, constrained rich-text editing and safe previews; no arbitrary HTML/scripts/settings execution.
- [ ] Implement staged immutable public/private R2 assets, attach/delete claims and access checks, upload type/size validation and deferred cleanup. Retained history/backup references prevent premature deletion.
- [ ] Render public campaign/profile/story/progress/update/donor/prayer surfaces with publication, anonymity, moderation and reaction limits; draft preview requires authorization.

Exit: clone does not copy payment history; unlisted/private-category behavior holds; malicious imported HTML/URLs cannot execute; private objects cannot be served through public routes; attach/delete races preserve retained files. Observe desktop/360px campaign/workspace and keyboard interactions.

### 3. All eight forms and manual checkout

Depends on: phases 1–2 and exact-money proof.

- [ ] Implement preset card/list, typed amount, quantity package, multi-package, qurban, zakat calculator and zakat fitrah; include beneficiary names/shares and all evidenced zakat parameters, including agriculture inside the supported calculator.
- [ ] Add min/max/suggested amounts, contact/salutation/anonymous/prayer options, custom fields and constrained arithmetic formulas, login-required setting and server-authoritative validation. Unsupported legacy type 9 is an explicit import exception, not a ninth form.
- [ ] Add checkout idempotency, immutable item/pricing/currency snapshots, unique invoice ids, CS/referral attribution and bank-scoped unique-code allocation. Exhaustion is a visible error, never a collision fallback.
- [ ] Add private invoice capability exchange/revocation/expiry, scoped cookie access, proof upload/report-transfer, waiting/status/expiry UI, support contact and printable receipt with minimally public receipt QR.
- [ ] Implement administrator/authorized-CS manual confirmation through one audited settlement function and money events. Donor proof cannot settle a gift. Add reversal/correction with explicit reason, not destructive receipt editing.

Exit: complete every form on mobile through manual invoice/proof; reject tampered totals/formulas/beneficiaries; concurrent identical checkout returns one invoice; different payload with reused key conflicts; unauthorized/expired links fail; two genuine receipts remain auditable. Observe no-store private surfaces and payment controls.

### 4. Gateway payments and Moota

Depends on: phase 3 and the durable job core built in phase 0. Provider slices may proceed independently after the shared attempt/event contract is fixed.

- [ ] Flip: channel/fee/account configuration, stable creation identity, hosted instructions, callback authentication, reconciliation and expiry.
- [ ] iPaymu: the same end-to-end provider-specific contract and sandbox proof.
- [ ] Tripay: the same end-to-end provider-specific contract and sandbox proof.
- [ ] Midtrans: the same end-to-end provider-specific contract and sandbox proof.
- [ ] Remit Cepat: the same end-to-end provider-specific contract and sandbox proof.
- [ ] Moota: authenticated account/currency/time/reference-aware reconciliation; exactly one eligible match or explicit review. Ambiguous amount-only matches cannot settle.
- [ ] Preserve sandbox/live separation, fee payer, per-campaign channels, QR/deeplinks/return/status, credential rotation/reconciliation needs and redacted payment logs.

Exit per provider: official authentication/ack contract recorded; sandbox create→return→authenticated settlement observed; duplicate callback, callback-before-create-result, stale poll, timeout/unknown creation, wrong merchant/amount/currency, expired attempt and late real receipt exercised. No gateway is ready based solely on a fake callback. Invoice polling never overwrites a confirmed receipt.

### 5. Notifications, contacts and scheduling

Depends on: phases 1, 3–4; the job core built in phase 0.

- [ ] Add operator job status/actions (queue, unknown/failed review, duplicate-risk warning before manual resend) on top of the phase 0 job core.
- [ ] Implement Wanotif/default and CS senders, Telegram, Resend; channel-safe templates/tokens, new-donation/proof/success/payout messages, email CC/BCC and receipt links. Distinguish provider acceptance from delivery.
- [ ] Implement five manual/waiting follow-up stages, separate compose actions, automatic reminders and once/daily/weekly/monthly schedules with timezone/start/batch/delay/target options.
- [ ] Implement groups/contacts, salutation, normalized phone, group membership, consent/opt-out, blocklists and safe recipient expansion. Recheck eligibility before dispatch; paid donors are removed from not-yet-started waiting reminders.

Exit: restart/lease loss and earlier-deadline races retain work; duplicate settlement creates one success intent; definite rejection retries safely; ambiguous Wanotif/Telegram send is not automatically resent; Resend retries respect the 24-hour dedupe window; schedule occurrence/recipient dedupe, month end/timezone behavior and opt-out hold. Observe queue/unknown/error screens and authorized test-recipient deliveries for all three transports.

### 6. Referrals, commissions and payouts

Depends on: phases 1, 3–5.

- [ ] Implement join/link/profile, click→submission→paid attribution, campaign fundraiser list and fixed/percentage commission snapshots.
- [ ] Implement available/reserved/paid per-currency balance, minimum-equality validation and transactional payout reservation with beneficiary/bank snapshots.
- [ ] Implement administrator requested/processing/paid/rejected/cancelled queue, transfer reference/proof and configurable notices. Transfer remains a human finance action, not an invented bank-disbursement integration.
- [ ] Implement corrections before/after reservation or paid payout, unique earning/reversal events and visible negative adjustment/review handling.

Exit: concurrent payout requests cannot reserve the same earnings; duplicate callbacks cannot award twice; rate/bank/profile edits cannot rewrite historical snapshots; paid-out reversal is visible; fundraiser cannot view another party's donor contacts, proof or balance. Observe own/referral and administrator payout workflows.

### 7. Reports, spreadsheets and documents

Depends on: phases 2–6 and XLSX proof.

- [ ] Build campaign/global scoped dashboards, dates/status/CS/fundraiser filters, currency-separated totals, conversion/device/UTM charts, time-to-pay and correctly labelled paid-average calculation.
- [ ] Implement all six UTM inputs with limits and submission-based device/source reporting; visits remain distinct from submissions.
- [ ] Implement legacy 13-column donation/3-column group XLSX mapping/preview/apply with resumable row identities, limits, duplicate policy and source-row errors; historical paid imports generate no external effects.
- [ ] Implement filtered 30-field-coverage XLSX exports, explicit monetary columns, formula-injection safety and private bounded large-export artifacts. Do not promise compatibility with the narrower legacy importer.
- [ ] Implement safe configurable printable receipts/certificates and browser print/download; no speculative server PDF service.

Exit: reports/export share filters and reconcile with stored money events/currency; CS scoped totals cannot leak other assignments; repeated import does not duplicate gifts; malformed/archive-bomb/formula inputs fail safely; export formulas cannot execute. Observe filters, import preview/errors and printable document output.

### 8. Embeds, tracking and institution settings

Depends on: phases 2–7.

- [ ] Implement list/grid/slider/expandable listings, category/manual order, initial/load-more/mobile limits; campaign/form/progress/totals/year/donor/update fragments and wealth-calculator embed.
- [ ] Provide copyable links/iframe snippets with origin-restricted sizing messages, publication-aware render endpoints and CSP appropriate to public embeds; migrate known shortcode placements without a WordPress runtime.
- [ ] Implement real paid-donation social-proof styles/position/timing, read-more/popup/floating/external CTA options, sharing/SEO/canonical/OG/sitemap with anonymity and no private tokens.
- [ ] Implement consent-aware optional Meta Pixel/CAPI/TikTok/GTM with deduped event ids and constrained campaign overrides; no third-party tracking on private invoice pages.
- [ ] Complete brand/layout/language/timezone/IDR/MYR/bank settings, login/signup controls, IP/WA block/allow and spam controls, server-verified Turnstile and optional Wanotif number validation. Do not copy vendor/license/PHP/jQuery plumbing.

Exit: embed cannot expose draft/private data or accept arbitrary-origin control messages; social proof is genuine and anonymous when required; refused consent sends no optional tags; browser/server conversion dedupes; invalid/expired Turnstile is rejected server-side; legacy currency is never relabelled. Observe embed on a separate local origin and public settings variants.

### 9. Full migration tooling and staging rehearsal

Depends on: final schemas/contracts from phases 1–8. Read-only inventory/transform work can begin earlier; apply waits for target contracts.

- [ ] Obtain authorized complete WordPress identities/content/options/media and uploads in addition to the supplied 27-table dump; inventory checksums/version/timezone/columns and known missing tables/fields.
- [ ] Build offline isolated extraction and normalized manifests/batches, legacy maps and restricted raw archives. Explicitly resolve duplicate identifiers/emails, orphan owners, ambiguous currency/provider fields, unsupported expressions/shortcodes and missing private/public bytes.
- [ ] Import identities→campaigns→donations/payments/trash→referrals/commission/payout→contacts/templates/schedules/listings/settings/assets with effects disabled. Sessions/reset tokens stay revoked; overdue schedules stay paused.
- [ ] Reconcile each source row's migrated/archived/exception disposition, campaign/currency/status counts and principal/unique/payable sums, balances, preserved ids, timestamps, account mappings and object checksums.
- [ ] Rehearse second apply/resume, legacy password login/reset and old slug/short/referral/invoice recovery paths. Legacy predictable invoice ids cannot bypass privacy.

Exit: exact reconciliation with zero unexplained financial/access exceptions; second apply unchanged; no sends/charges from imported history; required document bytes available to authorized owners only. Produce safe aggregate reconciliation evidence, not donor records in Git. Missing exports/media are cutover blockers, not fabricated empty data.

### 10. Operational backup and recovery rehearsal

Depends on: phase 9 and asset/job lifecycle contracts.

- [ ] Add operational backup CLI/runbook around the unchanged starter SQL backup: dispatch/destructive-cleanup pause, in-flight classification, SQL + immutable object manifest/checksums + retained bytes, version/config identity and separate secret recovery procedure.
- [ ] Restore to an isolated target with environment effects disabled; validate schema/rows/sums/objects, revoke inherited access, reconcile post-cutoff provider outcomes, repair leases and re-arm alarm before controlled resume.
- [ ] Expose safe operational counters for job age/unknown/failure, callback mismatch, storage bounds and provider timeouts. Verify bounded scheduler/export work and absence of credentials/PII in diagnostics.

Exit: actual SQL+file restore succeeds, retains historical/private documents after login deletion and makes zero external sends/payment starts until explicit enablement. A SQL dump alone cannot satisfy this phase.

### 11. Release acceptance and controlled cutover

Depends on: phases 0–10; explicit separate authorization for production operations.

- [ ] Run final repository check/test once after release changes and the agreed cross-role, financial-race, notification, migration and recovery scenarios; fix failures before claiming readiness. Observe all changed end-user paths on desktop/mobile and keyboard.
- [ ] Confirm each provider/transport sandbox proof, sender/domain credentials, production account/channel mappings, deployment limits/costs, retention/consent text, support and unresolved-operation ownership.
- [ ] Agree old-site write freeze/final snapshot, callback authority for existing attempts, DNS/provider routing, dispatch fence, reconciliation and go/no-go owner. No two active dispatchers may process the same legacy work.
- [ ] Apply final snapshot/delta with effects off, reconcile and obtain go-live approval, then enable writes/sends under observation. Preserve old source and rollback evidence securely.
- [ ] Exercise rollback decision against newly received funds: reconcile those operations before returning to the old system. DNS reversal or stale SQL restore alone is not accepted as rollback.

Exit: authorized production donation→receipt flow and operational checks succeed without unresolved critical exceptions. Record actual outcomes and exact remaining non-critical limitations; never substitute staging proof for production success.

## Design approval points

Approval includes these proposed choices, not claims that they were individually approved earlier:

- Single donations plugin, singleton SQLite + two private R2 buckets + SQL jobs/one alarm; no new distributed infrastructure.
- Domain CS permissions over core admin/member, retained financial identity, exact IDR/MYR accounting and correction ledger.
- Invoice capability expiry/recovery, constrained content/formulas, real XLSX support and manual bank payout bookkeeping.
- Ambiguous messaging outcomes stop for reconciliation rather than automatic resend: universal exactly-once external delivery is not promised without provider support.
- Resend is already selected. Operational defaults in the design (token lifetime, upload limits, batch/time budgets and schedule rules) are proposed defaults to verify during implementation, not historical DonasiAja requirements.

Design approval does not authorize a production cutover, service expenditure or immediate application implementation. Implementation starts on explicit instruction after approval.

## Progress log

- Design/planning session: technical design and this full-scope sequence drafted; no application code, provider operations, build/typecheck or workerd tests performed. Earlier Git branch inspection failed against unavailable worktree metadata; no repair attempted. Documentation validation is recorded in the handoff after it is run.
- Documentation check passed: 4 documents, 8 relative links, 12 ordered phases, all 9 named integrations present, no TODO/TBD placeholders. This checks document structure only; implementation and provider verification remain unperformed.
- 2026-11-21 review: documents moved from `main` to `usecase/donations` (project docs stay off the starter). Durable job core moved from phase 5 into phase 0, because phases 1–4 already enqueue work. Phase 0 gains the feature inventory rebuild and a comparison with the alarm patterns of `usecase/infaqlink` and `usecase/qris-bridge`. DESIGN fixed: currency exponents, campaign lifecycle vs visibility (from legacy `publish_status` 0–4), signup mechanism, alarm transaction stated as a hypothesis.
