# Fundraising implementation plan

Status: approved by the user. Approval covers the documents only; application implementation, deployment, paid-service activation and production migration require separate authorization.

Requirements: [SPEC.md](SPEC.md). Technical contracts and acceptance: [DESIGN.md](DESIGN.md). Phases sequence the full scope; they do not defer disabled DonasiAja features out of the release. Two exceptions, decided by the user: automated email and WhatsApp delivery (Resend, Wanotif) is phase 12, and payment gateways other than Duitku, plus Moota, are phase 13. Both are optional and outside the release gate. Phases 0–11 run those flows as manual compose tasks and manual transfer confirmation.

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

- [x] Establish project branch/names/config, combined app, WhatsApp-number login (DESIGN §2: normalized digits as `username`; the smallest login-normalization/label filter is added on `main` first, then `sync-main`), disabled starter home/notes with the plugin's own `/`, `/app` and `/admin` pages (DESIGN §1; minimal at first, filled by phases 2 and 7), typed R2 bindings and the `DONATIONS_EFFECTS_ENABLED="false"` `vars` entry. No new Worker secret: credentials are `secret` settings under the starter's `SETTINGS_KEY`. Confirm extension APIs against installed source/types before changing callers.
- [x] Rebuild the DonasiAja feature inventory from the legacy source into `docs/donations/INVENTORY.md` (feature, evidence location, disposition, phase), without donor records, hashes or credentials. The earlier session-local artifacts were lost; this file is the checklist for "no feature silently omitted".
- [x] Prove SQL job intent + alarm scheduling atomicity/rollback and earliest-deadline race under the pinned workerd and existing backup lock. Include restart/DbBusy behavior; do not assume the backup lock serializes all writers. Compare the alarm scheduling already shipped in `usecase/infaqlink` (`src/features/infaqlink/server.ts`) and `usecase/qris-bridge` (`src/features/gb/bridge.ts`) and record why the chosen pattern differs where it does.
- [x] Build the durable job core on that proof: `jobs` table, dedupe key, lease/conditional completion, fair bounded batches, backoff, explicit `unknown`/`failed` outcomes, earliest-deadline re-arm, and the environment + database dispatch fence. Phases 1–4 enqueue work through it (asset cleanup, invoice/allocation expiry, success-notice tasks, payment reconciliation); phase 5 adds schedules, the CS task list and operator screens; phase 12 adds the optional Resend, Wanotif and Telegram senders.
- [x] Prove exact integer money transport/storage, decimal parsing, currency scaling and aggregate bounds without unsafe JS numbers.
- [x] Prove the `HTMLRewriter` allowlist sanitizer in the Worker and the lazily loaded browser XLSX writer (`write-excel-file`) through minimal runtime proofs; select legacy password/QR dependencies only when their actual inputs require them. Native fetch/WebCrypto remain preferred for provider HTTP/signatures.

Exit: inventory committed and its dispositions approved by the user; runnable checks demonstrate rollback/wake-up, lease loss/restart and dispatch fence of the job core, and exact monetary boundaries; project-name/core-edit checks pass. No service is live and no external effects are enabled. If the proposed alarm transaction is not supported by installed APIs, revise that design before dependent implementation.

### 1. Accounts, permissions and retained identity

Depends on: phase 0.

- [ ] Add WhatsApp-number identity, retained parties, domain staff/assignment, fundraiser enrollment, verification and hashed reverse-verification codes without expanding core admin/member roles.
- [ ] Implement registration/profile/bank, personal identity verification (the payout condition; no organization verification) and administrator review; preserve foundation session/password/activation rules. Domain routes enforce current actor and row scope, including export/count endpoints.
- [ ] Implement the CS/administrator reset (identity confirmed through the number on file, temporary password with forced change, audit, review hold for fundraisers with balance or open payouts) and reverse number verification through a `wa.me` code to the organization's number, with expiry, replay prevention, throttling and session revocation on password change. New/unverified contact matching cannot claim old donations.
- [-] Legacy password migration dropped (user, 2026-11-22): no legacy password migration. Existing members reach the new system through the CS/administrator reset; do not register WordPress hash verifiers in `auth.passwordVerifiers` and do not rehash-on-login. Do not import real users into a live service during development.

Exit: guest/donor/fundraiser/CS/admin matrix passes; wrong-owner records appear missing; verification-code expiry/replay, forced password change after reset and inactive account handling pass; deleting a login retains linked financial snapshots. Observe member, reset and staff-review screens.

### 2. Campaign workspace, content and assets

Depends on: phases 0–1.

- [ ] Implement create/edit/clone, lifecycle `draft`/`review`/`published`/`archived` with separate `listed` visibility (DESIGN §3), category management (add, rename, private, order, delete after moving campaigns) and privacy, slug/short link, target/unlimited/deadline/location, updates and weighted CS assignment.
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

### 4. Duitku payments

Depends on: phase 3 and the durable job core built in phase 0. Model: the Duitku integration of `usecase/event` (`src/features/event/duitku.ts`, `payments.ts`, `routes/api/webhook/duitku.ts`), adapted to the donation attempt/settlement contract (DESIGN §4); also compare `usecase/infaqlink`.

- [ ] Duitku settings: merchant code, API key as a `secret` setting, sandbox/production mode, QRIS channel; a credentials test that creates nothing; per-campaign on/off. IDR only: MYR campaigns offer manual transfer only.
- [ ] Payment start: QRIS (QR shown on the invoice page) and POP (Duitku-hosted page for VA, e-wallet and other channels). Persist the attempt and its merchant order id before calling Duitku; bounded expiry; retry limit per donation.
- [ ] Callback: verify the signature and merchant code, match merchant order id and amount, settle through the one settlement function; duplicate callback is a no-op; wrong amount is logged for review.
- [ ] Status check of overdue or unknown attempts through Duitku's transaction status API (alarm), so a missed callback still settles; late genuine payment on an expired or replaced attempt is kept and flagged.
- [ ] Return from the hosted page through the first-party status link; fee payer setting; redacted payment log.

Exit: official Duitku contract recorded; sandbox create→return→authenticated settlement observed for QRIS and POP; duplicate callback, callback-before-create-result, stale status check, timeout/unknown creation, wrong merchant/amount, expired attempt and late real payment exercised. Not ready based solely on a fake callback. Invoice polling never overwrites a confirmed receipt.

### 5. Contacts, follow-up tasks and scheduling

Depends on: phases 1, 3–4; the job core built in phase 0.

- [ ] Add operator job status/actions (queue, unknown/failed review, duplicate-risk warning before manual resend) on top of the phase 0 job core.
- [ ] Implement the CS task list: channel-safe templates/tokens, prefilled `wa.me` compose for new-donation/proof/success/payout/receipt-link messages, explicit sent/skipped marking (opening a link is not sending), assignment scope. Team alerts are in-app: counts and queues on the team home (new donations, proofs to review, open tasks).
- [ ] Implement five waiting follow-up stages and once/daily/weekly/monthly schedules with timezone/start/batch/delay/target options; each occurrence produces a task batch, not a send.
- [ ] Implement groups/contacts, salutation, normalized phone, group membership, consent/opt-out, blocklists and safe recipient expansion. Recheck eligibility when a task is shown and marked; paid donors drop out of open waiting tasks.

Exit: restart/lease loss and earlier-deadline races retain work; duplicate settlement creates one success task; schedule occurrence/recipient dedupe, month end/timezone behavior and opt-out hold; no code path sends to a donor. Observe the task list and compose flow on desktop/360px, the team home alerts and queue/unknown/error screens.

### 6. Referrals, commissions and payouts

Depends on: phases 1, 3–5.

- [ ] Implement join/link/profile, click→submission→paid attribution, campaign fundraiser list and fixed/percentage commission snapshots.
- [ ] Implement available/reserved/paid per-currency balance, minimum-equality validation and transactional payout reservation with beneficiary/bank snapshots.
- [ ] Implement administrator requested/processing/paid/rejected/cancelled queue, transfer reference/proof and configurable notices. Transfer remains a human finance action, not an invented bank-disbursement integration.
- [ ] Implement corrections before/after reservation or paid payout, unique earning/reversal events and visible negative adjustment/review handling.

Exit: concurrent payout requests cannot reserve the same earnings; duplicate callbacks cannot award twice; rate/bank/profile edits cannot rewrite historical snapshots; paid-out reversal is visible; fundraiser cannot view another party's donor contacts, proof or balance. Observe own/referral and administrator payout workflows.

### 7. Reports, spreadsheets and documents

Depends on: phases 2–6 and the XLSX writer proof.

- [ ] Build campaign/global scoped dashboards, dates/status/CS/fundraiser filters, currency-separated totals, conversion/device/UTM charts, time-to-pay and correctly labelled paid-average calculation.
- [ ] Implement all six UTM inputs with limits and submission-based device/source reporting; visits remain distinct from submissions.
- [ ] Implement donation and group imports by paste through the starter's `PasteImport` (user decision 2026-11-22: no file upload): fields with the legacy 13-column/3-column header names as aliases, server preview with per-cell errors and duplicates, all-or-nothing idempotent save of at most 1,000 rows; historical paid imports generate no external effects.
- [ ] Implement filtered 30-field-coverage XLSX exports, explicit monetary columns, formula-injection safety, written in the browser from paged scoped API reads. Do not promise compatibility with the narrower legacy importer.
- [ ] Implement safe configurable printable receipts and browser print/download; no speculative server PDF service. No certificate at first (user, 2026-11-21).

Exit: reports/export share filters and reconcile with stored money events/currency; CS scoped totals cannot leak other assignments; repeated or retried import does not duplicate gifts; malformed pastes and decimal amounts are rejected per cell; export formulas cannot execute. Observe filters, import preview/errors and printable document output.

### 8. Embeds, tracking and institution settings

Depends on: phases 2–7.

- [ ] Implement list/grid/slider/expandable listings, category/manual order, initial/load-more/mobile limits; campaign/form/progress/totals/year/donor/update fragments and wealth-calculator embed.
- [ ] Provide copyable links/iframe snippets with origin-restricted sizing messages, publication-aware render endpoints and CSP appropriate to public embeds; migrate known shortcode placements without a WordPress runtime.
- [ ] Implement real paid-donation social-proof styles/position/timing, read-more/popup/floating/external CTA options, sharing/SEO/canonical/OG/sitemap with anonymity and no private tokens.
- [ ] Implement consent-aware optional Meta Pixel/CAPI/TikTok/GTM with deduped event ids and constrained campaign overrides; no third-party tracking on private invoice pages.
- [ ] Complete brand/layout/timezone/IDR/MYR/bank settings (UI in Indonesian only), login/signup controls, IP/WA block/allow and spam controls, server-verified Turnstile (Wanotif number validation is phase 12). Do not copy vendor/license/PHP/jQuery plumbing.

Exit: embed cannot expose draft/private data or accept arbitrary-origin control messages; social proof is genuine and anonymous when required; refused consent sends no optional tags; browser/server conversion dedupes; invalid/expired Turnstile is rejected server-side; legacy currency is never relabelled. Observe embed on a separate local origin and public settings variants.

### 9. Full migration tooling and staging rehearsal

Depends on: final schemas/contracts from phases 1–8. Read-only inventory/transform work can begin earlier; apply waits for target contracts.

- [ ] Obtain authorized complete WordPress identities/content/options/media and uploads in addition to the supplied 27-table dump; inventory checksums/version/timezone/columns and known missing tables/fields.
- [ ] Build offline isolated extraction and normalized manifests/batches, legacy maps and restricted raw archives. Explicitly resolve duplicate identifiers/emails, orphan owners, ambiguous currency/provider fields, unsupported expressions/shortcodes and missing private/public bytes.
- [ ] Import identities→campaigns→donations/payments/trash→referrals/commission/payout→contacts/templates/schedules/listings/settings/assets with effects disabled. Sessions/reset tokens stay revoked; overdue schedules stay paused.
- [ ] Reconcile each source row's migrated/archived/exception disposition, campaign/currency/status counts and principal/unique/payable sums, balances, preserved ids, timestamps, account mappings and object checksums.
- [ ] Rehearse second apply/resume, legacy password reset (legacy password login dropped — no password migration, user 2026-11-22) and old slug/short/referral/invoice recovery paths. Legacy predictable invoice ids cannot bypass privacy.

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
- [ ] Confirm the Duitku sandbox proof and production merchant account/channels, deployment limits/costs, retention/consent text, support and unresolved-operation ownership.
- [ ] Agree old-site write freeze/final snapshot, resolution of attempts still open on the old gateways (settled on the old site or reconciled by hand from the provider dashboard; the new app has no callback for them until phase 13), DNS/provider routing, dispatch fence, reconciliation and go/no-go owner. No two active dispatchers may process the same legacy work.
- [ ] Apply final snapshot/delta with effects off, reconcile and obtain go-live approval, then enable writes/sends under observation. Preserve old source and rollback evidence securely.
- [ ] Exercise rollback decision against newly received funds: reconcile those operations before returning to the old system. DNS reversal or stale SQL restore alone is not accepted as rollback.

Exit: authorized production donation→receipt flow and operational checks succeed without unresolved critical exceptions. Record actual outcomes and exact remaining non-critical limitations; never substitute staging proof for production success.

### 12. Optional: automated email, WhatsApp and Telegram delivery

Depends on: phase 11, or any time after phases 0, 1 and 5 when the user asks for it. Outside the release gate; needs separate authorization and service activation.

- [ ] Resend sender (DESIGN §5, phase 12): immutable request snapshots, stable `Idempotency-Key`, 24-hour dedupe window, `unknown` beyond it; sender-domain verification and credentials. Email receipts, email recipients/CC/BCC.
- [ ] Self-service password reset through a delivered link (DESIGN §2): generic responses, throttling, 30-minute hashed purpose-bound token, replay prevention, session revocation; email-change verification.
- [ ] Telegram sender for team alerts (new donation, proof to review, payout request): provider idempotency only if documented, otherwise ambiguous sends become `unknown`.
- [ ] Wanotif default and per-CS senders: automatic follow-ups and scheduled broadcasts enqueue sends instead of tasks, eligibility rechecked before dispatch, ambiguous sends become `unknown` with a duplicate-risk warning; optional number validation at checkout/signup.

Exit: Resend retries respect the 24-hour dedupe window; ambiguous Wanotif/Telegram send is not automatically resent; duplicate settlement sends one success message; reset expiry/replay pass; authorized test-recipient deliveries observed for each transport. Turning a sender off returns its flows to manual tasks.

### 13. Optional: other payment gateways and Moota

Depends on: phase 4, or any time after it when the user asks for a provider. Outside the release gate; needs separate authorization and a merchant account with sandbox access. Each provider is its own slice on the phase 4 attempt/settlement contract.

- [ ] Flip: channel/fee/account configuration, stable creation identity, hosted instructions, callback authentication, reconciliation and expiry.
- [ ] iPaymu, Tripay, Midtrans, Remit Cepat: the same end-to-end provider-specific contract and sandbox proof each.
- [ ] Moota: authenticated account/currency/time/reference-aware reconciliation of manual transfers; exactly one eligible match or explicit review. Ambiguous amount-only matches cannot settle.
- [ ] Per-campaign channels, sandbox/live separation, credential rotation and redacted logs as in phase 4.

Exit per provider: the phase 4 exit scenarios pass against that provider's sandbox. Turning a provider off hides it from new checkouts; its open attempts keep reconciling.

## Design approval points

Approval includes these proposed choices, not claims that they were individually approved earlier:

- Single donations plugin, singleton SQLite + two private R2 buckets + SQL jobs/one alarm; no new distributed infrastructure.
- Domain CS permissions over core admin/member, retained financial identity, exact IDR/MYR accounting and correction ledger.
- Invoice capability expiry/recovery, constrained content/formulas, XLSX exports and paste imports and manual bank payout bookkeeping.
- Ambiguous messaging outcomes stop for reconciliation rather than automatic resend: universal exactly-once external delivery is not promised without provider support.
- Initial payments are manual transfer and Duitku; other gateways and Moota are optional phase 13 (decided by the user 2026-11-22).
- No automated donor messaging until optional phase 12 (decided by the user 2026-11-21; replaces the earlier Resend selection). Operational defaults in the design (token lifetime, upload limits, batch/time budgets and schedule rules) are proposed defaults to verify during implementation, not historical DonasiAja requirements.

Design approval does not authorize a production cutover, service expenditure or immediate application implementation. Implementation starts on explicit instruction after approval.

## Progress log

- 2026-11-21, design/planning session: technical design and this full-scope sequence drafted; no application code, provider operations, build/typecheck or workerd tests performed. Earlier Git branch inspection failed against unavailable worktree metadata; no repair attempted. Documentation validation is recorded in the handoff after it is run.
- 2026-11-21, documentation check at the time passed: 4 documents, 8 relative links, 12 ordered phases, all 9 named integrations present, no TODO/TBD placeholders. This checks document structure only; implementation and provider verification remain unperformed.
- 2026-11-21 review: documents moved from `main` to `usecase/donations` (project docs stay off the starter). Durable job core moved from phase 5 into phase 0, because phases 1–4 already enqueue work. Phase 0 gains the feature inventory rebuild and a comparison with the alarm patterns of `usecase/infaqlink` and `usecase/qris-bridge`. DESIGN fixed: currency exponents, campaign lifecycle vs visibility (from legacy `publish_status` 0–4), signup mechanism, alarm transaction stated as a hypothesis.
- 2026-11-21: no automated donor messaging for the release. Resend and Wanotif move to optional phase 12; donor messages become CS manual-compose tasks, team alerts in-app. Login by WhatsApp number (needs a small starter filter on `main`); password reset by CS/administrator; number verification in reverse through `wa.me`. Phase 0 exit now requires user approval of the rebuilt inventory.
- 2026-11-21: Telegram team alerts also move to phase 12; the release makes no automated message sends at all. Team alerts are in-app.
- 2026-11-21 review follow-up: landing pages `/`, `/app`, `/admin` owned by the plugin; no new Worker secret (effects flag is a `vars` entry, credentials are `secret` settings); `rowlessTables` named; no `userDeleted` hook needed at first; local legacy path no longer spelled out.
- 2026-11-21: UI prototypes moved out of the interactive spec into `docs/donations/prototypes/` (10 pages in the starter's look, embedded in the spec by iframe), reflecting the decisions above: CS compose tasks, in-app team alerts, WhatsApp-number login, CS/administrator reset, reverse number verification.
- 2026-11-21: prototype of the public campaign listing `/` (`prototypes/pub-beranda.html`): categories, search, grid/list/slider/expandable styles, load more; linked from the public header and the app's "Lihat situs".
- 2026-11-22: payments start as in `usecase/event`: manual transfer and Duitku (QRIS, POP) only. Phase 4 becomes Duitku; Flip, iPaymu, Tripay, Midtrans, Remit Cepat and Moota move to optional phase 13. Manual transfers are confirmed by hand; open attempts on the old gateways are resolved before cutover.
- 2026-11-22: feature inventory rebuilt in `INVENTORY.md` (about 180 feature rows, legacy tables, settings keys, legacy security findings) and its dispositions approved by the user. Decisions recorded with it: regions through the `wilayah.id` API, Indonesian UI only, no certificate at first, no `/en` `/id` path prefixes; migration of the one existing DonasiAja site stays in scope. Two open points remain: a fresh export for the missing data, and the meaning of `payment_error_handling`.
- 2026-11-22: imports are by paste only (the starter's `PasteImport`), not XLSX upload; the legacy templates' headers are aliases so an old sheet pastes as is. Exports stay XLSX. Prototypes added for reports (`app-laporan.html`, the workspace report) and imports/exports (`app-impor.html`).
- 2026-11-22: category management drawn in the campaign list prototype ("Kelola kategori": add, rename with unique name/slug, private flag, display order, delete only after moving campaigns) with working Status/Kategori filters; category names made consistent across prototypes. Recorded in INVENTORY 2.8 (now Change), DESIGN §3 and phase 2. Prototype of contacts and groups (`app-kontak.html`).
- 2026-11-22: workspace prototype gains "Cerita & kabar" (cover, constrained rich-text story with http(s) links and YouTube/Vimeo only, plain-text paste, tab/stacked layout and read-more; updates with title, back-datable display date and body) and "Penggalang" (per-campaign fundraising on/off, commission inherit/percent/fixed/none, texts, page display options, fundraiser table with funnel, per-fundraiser commission override applying to later gifts).
- 2026-11-22: verification prototype (`app-verifikasi.html`): personal and organization review queues by status (review, verified, rejected, banned), private document viewer, approval checklist (name on ID = account = bank holder, selfie matches, number verified), reject/ban/revoke/unban with a required reason shown to the member, history; WhatsApp number tab where CS matches the code sent from the member's own number (DESIGN §2), reachable by CS as "Verifikasi nomor".
- 2026-11-22: workspace prototype gains "Pengaturan" (basics, target and deadline, per-campaign payment methods, status and listing) and a redesigned "Formulir donasi" editor (type cards, row editors with Rupiah inputs instead of comma-separated text, donor fields with extra fields and an opt-in total formula that is parsed, never eval'd, form texts, sticky preview).
- 2026-11-22: browser check of the prototypes changed that day (Chrome, 1440 and 360 wide): fixed a constant clashing with `assets/shell.js` that stopped the verification page, report tiles wrapping, a cut-off fundraiser table, a duplicate button and a truncated select. No page overflow or console error left; remaining console notes are form-label accessibility issues.
- 2026-11-22: implementation authorized by the user, starting with phase 0. Starter change on `main` (`997628b`, `11cf78d`): `ProjectConfig.username` (`label`, `hint`, `inputMode`, `normalize`) instead of a server filter, because the label and input rules are needed in the browser too; `normalize` runs in `loginValue` (login, setup, signup, adding an account, `auth:recover`) before the usual username check; defaults unchanged; `check-branches` green on all 13 project branches. Project setup: `init-project donasi` (Worker `donasi`, class `DonasiDb`, app "Donasi"), combined areas, `home` and `notes` disabled, login label "Nomor WhatsApp" with `whatsappNumber` (`0…`/`8…` read as Indonesian, `+`/`00` keep the country code, 8–15 digits; anything else passes through as a legacy username), R2 bindings `PUBLIC_FILES`/`PRIVATE_FILES`, `vars` `DONATIONS_EFFECTS_ENABLED="false"`, plugin `donations` with minimal `/`, `/app`, `/admin`. The phone keyboard (`inputMode: 'tel'`) is left off so legacy usernames with letters can still be typed. Checked in Chrome: first admin from `0812-3456 7890`, login with `+62 812 3456 7890`, users page and add-user dialog.
- 2026-11-22: alarm proof (`src/features/donations/alarm-proof.test.ts`, workerd 1.20261019.1): SQL and an unawaited `setAlarm`/`deleteAlarm` in one `transactionSync` commit and roll back together; the async `transaction` with `txn.setAlarm` as well; a committed alarm survives a restart (checked as a new instance). An awaited `getAlarm`→`setAlarm` after commit loses an earlier deadline written in between, which the reference branches only soften by moving the alarm earlier. Chosen pattern: recompute the earliest due time from SQL and set it in the same synchronous transaction. The DbBusy/alarm-retry half of the step is left for the job core, which brings the plugin's `alarm` hook; the step stays open until then.
- 2026-11-22: durable job core (`jobs.ts`, `job-kinds.ts`, migration `donations_0001_jobs`; the plugin's `alarm` hook runs it; RPC `donationsSetDispatchPaused`, `donationsRearmJobs`). Dedupe by key; enqueue inside the caller's transaction (rolls back with it); every change re-arms the alarm from SQL in the same transaction; fair batches take kinds in turn (`row_number() OVER (PARTITION BY kind)`); leases with a wake-up at their end; conditional finish by lease token; backoff 30 s doubling to 1 h with ±20% jitter; `failed` after `maxAttempts` (5); a throw or timeout retries repeatable work and leaves the rest `unknown`; the window releases unstarted jobs without counting an attempt; dispatch fence by effect. Found while testing: `setAlarm(0)` rejects, and an unawaited rejection is silent, so alarm times are clamped to now; the object's real alarm fires during tests when work is due now, so `runJobs` takes a clock and the tests run an hour ahead. A backup holding the lock at wake-up moves the alarm 30 s later instead of relying on runtime alarm retries. 19 job tests plus the alarm proof; full suite 40 files, 384 passed, 1 skipped. Both alarm steps of phase 0 are done; no job kind is registered yet (phases 1–4 add them).
- 2026-11-22: money proof (`money.ts`, 15 tests in `money.test.ts`). Bigint in the currency's stored unit (IDR 0, MYR 2), canonical decimal strings over HTTP, `STRICT` INTEGER columns bound as text and read with `CAST(... AS TEXT)`, range checked before binding because SQLite's cast clamps silently, `sum()` overflow throws, half-away-from-zero `share()` for basis-point rates, legacy `decimal(21,0)` scaling with out-of-range values refused.
- 2026-11-22: the user confirmed the currency exponents: rupiah without decimals (exponent 0), ringgit with two (exponent 2).
- 2026-11-22: user decisions: the sanitizer is an allowlist on the runtime's `HTMLRewriter`, with no dependency; XLSX exports are written in the browser with `write-excel-file` from npm, loaded by dynamic `import()` (measured 72 KB minified, about 19.5 KB gzip, for 4.1.1), not from esm.sh. Server export jobs and stored export files are dropped, and with them the open question on export download expiry.
- 2026-11-22: sanitizer and XLSX proofs. `sanitize.ts` uses `HTMLRewriter` as a tokenizer and writes its own output (pass-through keeps stray end tags and undecoded attribute references); 9 tests with hostile vectors and idempotence. `xlsx.ts` with `write-excel-file` 4.1.1 (exact pin) loaded by dynamic import; formula prefixes defused, phone numbers as text, money as numbers up to 2^53 units; 2 tests in workerd, and 50 000 rows in Chrome in 1.8 s (1.75 MB, writer fetched only on use). Large files need a Web Worker (fflate), so the browser is the only place to build them. Not yet checked: the production build's chunking, since nothing in the app imports `xlsx.ts` until the export screens (phase 8). Legacy password and QR libraries wait for their real inputs (phases 1, 4, 9). All phase 0 steps are done; the exit review by the user remains. Full suite 43 files, 410 passed, 1 skipped.
- 2026-11-22: phase 1 started, in slices: (1) identity and signup, (2) CS staff and permissions with the administrator's member page, (3) personal/organization verification, (4) reverse number verification, number change and CS/administrator reset; the former slice 5 (legacy hashes) was dropped by the user on 2026-11-22 — no password migration. Slice 1 done: `main` `d6f5136` exports `addSession` and adds `insertAccount(..., mustChangePassword)` (check-branches green on 13 branches); migration `donations_0002_parties` (STRICT; `user_id` `ON DELETE SET NULL`); `accounts.ts` (`actorOf` re-reads active/forced-change state, `signup` creates account, party and session in one transaction behind `donations.signupOpen`, default off, and the optional consent text, limited per client; `saveMyProfile`; `saveMyBank` with the current password); routes `/api/akun/daftar|profil|rekening`; pages `/daftar` and `/app/akun`. 9 tests, including a deleted login keeping its party. Checked in Chrome: signup with consent, landing on `/app`, the profile page, a refused and an accepted bank change, no overflow at 360 px. A taken number is reported at signup (it is the login); the per-client limit keeps that from being a bulk probe. Address regions (`wilayah.id`), photo and audit of bank changes are still to come.
- 2026-11-22: phase 1 slice 2 done: migration `donations_0003_staff` (CS capability per account, `can_mark_paid`, cascades with the login); `actorOf` carries `cs` (never for an admin) and `canOperate`; `members.ts` lists every account plus parties whose login was deleted (`/api/admin/anggota`, facets admin/CS/member/no account) and gives or takes CS (`PUT /api/admin/anggota/:id`, refused for admins, inactive or unknown accounts); `/api/akun/peran` tells the browser the domain roles for menus. Page `/admin/anggota` ("Anggota"; account operations stay on "Pengguna"). 5 tests, including the guest/member/CS/administrator matrix on every domain route so far and an account deactivated mid-session. Checked in Chrome: list and "Jadikan CS". Fundraiser enrollment stays with campaigns (phase 6), as its links are per campaign.
- 2026-11-22: user decision: only personal identity verification is kept, as the condition for a fundraiser's payout; organization verification is dropped (INVENTORY 9.14). The verification prototype's "Lembaga" tab is outdated; the markdown wins. Phase 1 slice 3 done on that basis: migration `donations_0004_assets_verification` (`donations_assets` for private R2 objects, recorded only after the bytes are checked; a replaced document stays as `detached`, deletion waits for the retention work of phase 10; `donations_verifications` one per party, documents, log), `files.ts` (type sniffed from the bytes, HTML/SVG/PDF refused for these photos, 5 MB), `verification.ts` (fill, upload, submit; approve, reject, ban, revoke, unban with reasons; no self-review; each document opening logged; `isVerified` for phase 6), member card on `/app/akun` ("Profil & verifikasi") and the administrator's page `/admin/verifikasi`. The private-file part of the phase 2 asset store came forward for this (user agreed). 7 tests. Checked in Chrome: fill, upload both photos, submit; the administrator opens the queue, views the ID photo (logged), approves.
- 2026-11-22: prototypes follow the verification decision: `app-verifikasi.html` has no "Lembaga" tab (tabs: Identitas, Nomor WhatsApp), unban returns to "Belum diajukan", a verified identity can be revoked or banned, the checklist shows only under review; the prototype index and the interactive spec say identity verification is the payout condition. Checked by a syntax check of the page scripts only: serving the prototypes locally was refused by the session's permission rules, so the browser check is still to do.
- 2026-11-22: the user supplied a fresh full phpMyAdmin export of the live database (`docs/donations/incoming/donasiaja-db.sql.gz`, 2026-11-22 00:17, MariaDB 11.4, 84 tables; kept out of git via `.gitignore` because it holds donor records and WordPress password hashes). It resolves INVENTORY open point 1: the live database has 27 of the 29 installer tables (`dja_blocked_ip` and `dja_blocked_whatsapp` were never created, so blocking never held data), no Remit Cepat settings row at all, and none of the 27 installer-only settings keys — plugin defaults apply, nothing to migrate for any of them. It also adds what the earlier partial dump lacked: WordPress `users` (3, with password hashes — not migrated, per the user's 2026-11-22 no-password-migration decision), `usermeta`, `options`, `posts`, `postmeta`; media files stay outside SQL and remain a cutover prerequisite. Core counts: `dja_donate` 585, `dja_payment_list` 79, `dja_settings` 128, `dja_users` 3, `dja_campaign` 3, `dja_category` 5, verification 5/5, `dja_wilayah_malaysia` 11. `payment_error_handling` is `'0'` on the live site; its non-default meaning is still to confirm in the Duitku slice.
- 2026-11-22: phase 1 slice 4 done: reverse WhatsApp number verification, number change, and the CS/administrator reset. Migration `donations_0005_codes_resets` (`donations_contact_codes`, `donations_reset_requests`). `codes.ts`: a 6-digit code stored only as an HMAC-SHA256 with the auth pepper (a leaked database cannot brute-force 10^6 codes), 30-minute expiry, one open code per purpose (a new request replaces the old), matching consumes it (no replay); requests counted per party and per client, match attempts per reviewer; the `wa.me` compose link points at the new setting `donations.csWhatsapp` (empty closes verification); nobody records a match for their own number; the hash is computed outside the write lock and the writing transaction proves the code is still open. `verify` sets `whatsapp_verified_at`; `change` (which reasks the current password) makes the proven new number the login (`users.username`) and verifies it, rechecking inside the write that it is still free. `resets.ts`: CS records a member's request with how the identity was confirmed through the number on file (required note, one open request per member, member accounts only); an administrator sets the temporary password (forced change, all sessions revoked), which is returned once and never stored or logged; cancelling is for the requesting CS or an administrator; the fundraiser-balance review hold is a stub until the phase 6 ledger. Routes: `/api/akun/nomor`, CS routes under `/api/operasional/nomor` and `/api/operasional/reset` (DESIGN §2 keeps CS off `/api/admin`). UI: the member's number card on `/app/akun` (request, code shown once with the compose link, cancel), the CS queue `/app/operasional/nomor` ("Verifikasi nomor", nav entry for CS and admins), and reset requests on `/admin/anggota` (request dialog, open-request card, temporary-password dialog shown once). 17 new tests (codes 8, resets 6, plus matrix checks); full suite 49 files, 446 passed, 1 skipped. Checked in Chrome via ego-browser against an isolated dev state: admin setup, member signup of profile, verify flow end to end (code displayed, wrong code refused with the attempt counted, match verifies, badge flips to Terverifikasi), the change-number dialog issuing a code, and the reset flow (request recorded with its note, temporary password suggested at 12+ characters, old password refused afterwards, forced change on next login). Found and fixed in the browser: the temporary-password dialog unmounted when completing the last open request emptied the list (the password never showed); the suggested temporary password was 10 characters, under the 12 minimum. No horizontal overflow at 360 px on `/app/akun` and the CS queue.
