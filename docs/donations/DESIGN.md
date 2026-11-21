# Fundraising technical design

Status: approved by the user. Application implementation, deployment, service activation and production changes remain unauthorized.

Implementation sequence and verification gates: [PLAN.md](PLAN.md). Resume state: [HANDOFF.md](HANDOFF.md).

## Approved product boundary

One organization per installation; campaigns managed internally; donor and fundraiser accounts; full historical/operational migration; native starterkit UI with event-inspired campaign workspace. The complete DonasiAja discovery inventory is the feature baseline, excluding external self-publishing, WordPress/vendor plumbing and insecure or unsupported legacy behavior. See [SPEC.md](SPEC.md).

## Architecture baseline

Retain the existing Worker + Hono + React + singleton Durable Object SQLite architecture. Project-specific code belongs in `src/features/donations/` and `src/project/`. Reuse foundation auth, settings, backup, list primitives and existing UI components. SQL and invariants stay inside the Durable Object; thin routes validate requests and authenticate callers; network I/O takes place outside locked database steps. Do not fork the starter or merge the event domain wholesale.

## Confirmed integration decisions

- Transactional email uses Resend (approved by the user). Sender-domain verification, API credentials and delivery testing are implementation/deployment gates. Cloudflare Email Service is not selected. No service activation or expenditure is authorized by this design.

## 1. Runtime and project boundary

- Create the fundraising usecase from the current starter, not from the event branch. `donations` is the technical plugin name and `usecase/donations` the branch (created from `main` with these documents only; `init-project` not yet run); app/Worker/class branding is established by `init-project` before first deployment. Do not rename an already-deployed Durable Object namespace/class without the required migration.
- One plugin owns the domain and its single `alarm` hook. Split cohesive server files when needed, not independent plugins/services per table. New migrations use `donations_0001_...` onward; RPC names use `donations...`; `after: ['auth', 'settings']` establishes referenced foundation tables.
- `src/project/config.ts`: combined internal app, disable `home` and `notes`, email login; core role labels remain administrator/member because public members are not all staff. Profile-dependent landing is decided after loading the domain identity, not in an asynchronous auth filter.
- Keep `src/server/db.ts`, migrations registry, foundation auth/settings/backup and the global shell unchanged. Existing project routes/config/filters are sufficient for the selected design. Any demonstrated missing reusable slot is a separate starter change on main, then sync; never quietly patch core on the usecase branch.
- No D1, KV cache, Queue, Workflow, Redis, separate payment service or WebSocket layer initially. SQLite is authoritative. Poll private invoice status while waiting and refresh on focus/reconnect; no claim of instantaneous delivery.
- Use private R2 storage through two bindings: `PUBLIC_FILES` for deliberately public campaign/logo media and `PRIVATE_FILES` for proofs, identity/legal/payout documents, exports and migration archives. Both buckets remain non-public at bucket level; Worker routes enforce publication/access policy. Public objects may be cached only through their public-media route.
- Add an environment-level `DONATIONS_EFFECTS_ENABLED` deployment flag, default false outside production, in addition to a database operations pause. Dispatch requires both enabled. This flag is outside restored SQL, so restoring an old database cannot silently resume external sends. Credentials use encrypted write-only admin settings; bootstrap/encryption/deployment secrets remain Worker secrets.

### Initial source map

| Location | Responsibility |
|---|---|
| `src/features/donations/plugin.ts` | Migrations/RPC/hook declarations only |
| `contract.ts`, `money.ts`, `forms.ts`, `content.ts` | Shared validation, exact money/form calculations, constrained content rules |
| `accounts.ts`, `campaigns.ts`, `donations.ts` | Domain authorization, profiles/verification, campaign and donation SQL/rules |
| `payments.ts`, `gateways/` | Payment attempts, authenticated events, provider-specific HTTP/signature handling |
| `jobs.ts`, `notifications.ts`, `schedules.ts` | Durable work, delivery state, templates, follow-up rules |
| `fundraising.ts`, `reports.ts`, `imports.ts`, `media.ts` | Commission/payout accounting, queries, validated imports and object lifecycle |
| `settings.ts`, `client.ts`, `app/`, `admin/`, `site/`, `routes/` | Declared settings, navigation, native interfaces, public SSR/islands and thin routes |
| `scripts/donations/` | Offline inventory/transform, migration apply/reconcile, operational backup/restore commands |
| `src/project/` | Config, types, auth compatibility filters, head/public customization, shared-test account helpers |

This is a responsibility map, not mandatory empty scaffolding. Create files only when their implementation slice lands. No controller/service/repository layers, one-implementation interfaces, barrel exports or generic expression/provider framework.

## 2. Identity and authorization

Use email as the login identifier through the existing project option; add `users.email TEXT COLLATE NOCASE` and its unique index in the project migration. Preserve foundation sessions, password policy, account activation, admin protection and login rate limits. New signup collects name/email/WhatsApp with a project registration route, using the foundation password/session primitives rather than a second auth protocol. The route atomically creates its profile and initializes a member. The stock endpoint stays closed: `auth.publicSignup` keeps its default `false`, so `/api/auth/signup` refuses and cannot create an account without the required donor fields; the project route lives under the plugin's own path and is switched by a donations setting. `replace` is not used for this, because it works by exact path and `/api/auth/:action` also serves login and logout.

Core roles stay `admin | member`. A retained `party` represents a person/organization independently of their disposable login. `staff` grants CS operational access; fundraiser enrollment grants campaign referral access. One member can donate and fundraise; neither capability grants CS access. Verification is distinct from account activation and staff permission.

| Principal | Permitted scope |
|---|---|
| Guest | Published/unlisted campaign as allowed, public profile/list/prayer data, create donation, own invoice capability only |
| Donor member | Own profile/bank/verification submission, own linked donation history and receipts; no global donations or campaigns management |
| Fundraiser member | Enrolled campaign links, own attribution/commission/balance/payout requests; no other fundraiser finances or donor contact list |
| CS member | Explicitly assigned donations/campaign scope, limited contact/follow-up and scoped reports; optional paid-status authority enabled by administrator; no settings, staff assignment, campaign publishing, or payout approval |
| Administrator | Internal campaign/team/settings management, finance/status corrections, imports/exports, verification, payout approval, trash, audit and operations |

CS routes live under `/app/operasional` and `/api/operasional`, not `/admin` or `/api/admin`, which the starter reserves for core admins. Navigation is permission-aware but not the authorization boundary. Every domain SQL operation revalidates the session, active account, must-change restriction and domain permission; row ownership/assignment failures answer like a missing record. Export/aggregate/count endpoints apply the same scope as detail/list endpoints. A client-supplied actor/user id never establishes authority.

Public donor signup may be switched off without blocking guest donations. Only verified contact ownership or authenticated migration mapping can claim historical donations; never auto-link all gifts merely because an unverified WhatsApp/email matches. The legacy WhatsApp auto-association convenience is replaced by an ownership-verified claim, not unsafe data disclosure.

### Account recovery and deletion

- Public reset request returns a generic response and enforces per-client/account limits. Issue a high-entropy, hashed, purpose-bound token with a 30-minute expiry; deliver through Resend to the stored address. Completion rechecks active account, token/expiry/unused state and current password version, changes password atomically, consumes all outstanding reset tokens and revokes sessions. Passwords never enter messages/logs. Sensitive email/bank changes require current-session reauthentication; email changes additionally verify the new address.
- Import only inventoried WordPress hash schemes through existing `auth.passwordVerifiers`; successful login rehashes to the native scheme. A vetted Workers-compatible dependency is justified for phpass/bcrypt only if those schemes are present. Unsupported hashes or legacy passwords outside the foundation's 128-character ceiling use secure reset, never fabricated passwords or a weaker new-password policy.
- Profile/staff/reset/session rows may cascade on login deletion. Retained parties and finance/audit rows use nullable `users` references with `ON DELETE SET NULL` plus immutable snapshots. Deleting login never cascades donations, commissions or payout records. Deactivation is the normal staff offboarding action. Retained personal data is access-controlled and subject to an explicit retention policy, not falsely described as anonymized.
- Personal and organization verification keep distinct draft/review/verified/rejected/banned statuses, review notes and document access. Organization profile describes the installation's organization; other verified profiles do not acquire external campaign publishing.

## 3. Data model and money

All new tables use the `donations_` prefix. Primary keys are integer row ids; outward invoice/referral/legacy identifiers are separately unique and never treated as authorization secrets. UTC timestamps use the starter's convention; campaign/schedule timezone is explicit. Foreign keys, CHECK constraints and indexes enforce invariants. Financial rows are not an arbitrary JSON document store.

| Tables | Stored data and essential constraints |
|---|---|
| `parties`, `staff`, `verification`, `reset_tokens` | Retained party id and nullable unique account link; name/contact/address/salutation/bio/avatar/bank; staff capability; controlled verification state/document links; hashed expiring reset tokens |
| `categories`, `campaigns`, `campaign_updates` | Stable unique public id/slug, status, private category, organization/actor snapshot, target/deadline/location; constrained rich story/updates, form type and versioned validated configuration, per-campaign setting overrides |
| `campaign_cs` | Unique campaign/CS membership, positive weight, assignment counter; deterministic weighted selection inside the donation transaction |
| `donations`, `donation_items`, `donation_answers` | Unique invoice id; party/account link and immutable contact/campaign/pricing snapshots; principal, unique code, provider fee, payable total/currency; anonymous/public-prayer flags, assigned CS, device/UTM/referral; qurban/package/fitrah beneficiaries, custom answers; created/paid/deleted times |
| `payment_accounts`, `payment_attempts`, `payment_events`, `money_events` | Allowed bank/channel config; unique merchant operation/provider reference; attempt state/expiry and immutable expected amount/currency; unique authenticated event key; immutable receipt/correction events separate from donation status |
| `invoice_capabilities`, `unique_allocations` | Token hashes, invoice/purpose/expiry/revocation; unique active bank-account/payable-amount allocation with explicit expiry |
| `fundraiser_links`, `referral_visits`, `commissions`, `payouts`, `payout_items` | Unique campaign/party referral code; scoped view counts; fixed commission snapshot per gift, unique earning/reversal event; payout bank snapshot/status/proof; unique reservation of a commission into a non-cancelled payout |
| `contact_groups`, `contacts`, `group_contacts`, `contact_preferences` | Normalized phone, salutation, group membership uniqueness; contact channel consent/opt-out and source; no silent global duplicate suppression across unrelated groups |
| `message_templates`, `schedules`, `schedule_runs`, `jobs` | Channel/event/campaign override; recurring local-time rule; unique occurrence; deduped delivery intent, lease/due/attempt/outcome metadata and immutable request snapshot |
| `assets`, `audit`, `blocked_identifiers`, `listing_definitions` | Public/private asset metadata and lifecycle/checksum; actor/action/result snapshots; normalized block/allow type+identifier; listing styles/categories/manual order/pagination |
| `migration_runs`, `legacy_map`, `legacy_records` | Source checksum/version/cutoff and reconciliation status; unique source-table/key→target mapping; restricted preserved source rows/unsupported historical fields without executing them |

Campaign lifecycle and visibility are two columns. Lifecycle: `draft`, `review` (internal approval before an administrator publishes; CS and staff drafts wait here), `published`, `archived`. Visibility: `listed` (true/false) for discovery, independent of private-category exclusion. Legacy `publish_status` maps 0→draft, 1→published+listed, 2 (Pending Review)→review, 3→archived, 4 (Unlisted)→published+unlisted.

Exact DDL lands per phase, not a speculative complete migration on day one. Add only indexes serving real queries: donations by campaign/status/date, party/date and CS/status/date; invoice unique; attempts by provider/reference and state/due; events by provider/event identity; jobs by state/due and lease expiry; commissions by fundraiser/status; payout items by commission; mappings by source key; category/slug/member email constraints.

### Monetary representation

- Store amount values as integers in each currency's stored unit, with an explicit currency: IDR exponent 0 (whole rupiah, as legacy `decimal(21,0)` stores it; no sen), MYR exponent 2 (sen). The exponent is a per-currency constant in `money.ts`, never inferred per row. Proposed default; confirm in the phase 0 money proof. Parse decimal input as strings; calculate using integer/BigInt operations; serialize money across HTTP as decimal strings, not floating JSON numbers. SQL reads of possibly large monetary integers use decimal-text casts. Validate each value and aggregate bounds against signed 64-bit storage; do not pass unsafe JS numbers to SQL. No exchange rates or currency conversion.
- Legacy IDR `decimal(21,0)` rupiah import unscaled (exponent 0); MYR whole-ringgit values are scaled ×100. A 21-digit legacy value can exceed signed 64-bit, so range is checked before insert. Import rejects/isolates values exceeding target range; never rounds or truncates. Ambiguous legacy currency stays unresolved in staging until approved mapping. Switching installation currency cannot relabel history; new donations use the active currency while reports/grouped balances retain historical currency.
- Principal, unique-number surcharge, donor/merchant-borne fee, payable amount, confirmed received amount and fundraiser commission are separate. Reports label gross paid amount versus principal and net amount; never mix currencies in a total.
- Commission and zakat rates use integer basis points or explicit rational shares; round once at the currency boundary with a documented half-up rule. Store configuration/version and computed line snapshot. Historical stored results are imported unchanged, not recalculated using new rounding.
- Server is authoritative for nominal, custom formula contributions, min/max, package quantities, qurban shares/beneficiaries and zakat. Client calculations are previews. Additional formulas support only the legacy-supported arithmetic subset over named numeric inputs; no `eval`, script, arbitrary SQL or generic language runtime. Reject unsupported legacy expressions during mapping rather than silently changing the total.
- A campaign target is a progress target, not a guaranteed reservation ceiling. If the configured stop-at-target option is on, reject new checkout once confirmed paid progress reaches target; valid in-flight payments may exceed it and must still be recorded.

## 4. Payment and donation state

Donation payment status: `pending`, `paid`, `reversed`; visibility/trash is independent. Attempt status: `creating`, `pending`, `paid`, `failed`, `expired`, `unknown`, `superseded`. Invoice UI can show expired/failed attempt while the gift remains unpaid; browser timers cannot declare money not received. A paid attempt never becomes failed/expired because a late poll/create response arrived. A later genuine receipt for an expired/cancelled/replaced attempt is retained and flagged for review, not discarded.

1. Checkout receives a high-entropy idempotency key and validated intent. In one transaction, validate campaign state/deadline and contact/line inputs; assign CS/referral; compute amounts; allocate manual-transfer unique amount if needed; create donation/items/answers, private capability and audited work intents. Repeated key+same intent returns the same donation; key reused for different intent returns conflict.
2. A payment-start action persists one active creation attempt and stable merchant operation id before contacting the gateway. Concurrent starts with the same request identity reuse it. An ambiguous gateway create is reconciled using that operation id; never automatically create a new charge merely because a request timed out.
3. Provider calls happen outside the SQL transaction and backup-held step, with bounded timeout/response size. Apply results conditionally against current attempt/entity version after network I/O; callback may have settled first. Provider selection uses explicit functions by provider, not a generalized class hierarchy.
4. Webhooks authenticate the raw request before accepting financial truth, then match merchant/environment/reference/amount/currency. If the provider's contract lacks trustworthy signatures, independently query the provider over authenticated API before settlement. Invalid/inconclusive callbacks cannot mark paid. A durable event can be acknowledged once its authenticated processing intent is safely stored; otherwise return retryable failure. Provider-specific acknowledgement format follows current official contracts.
5. In one transaction, insert the unique payment event/money receipt, conditionally settle donation, award commission once, cancel no-longer-valid waiting followups, enqueue one success intent/channel/template and write audit. Duplicate callback delivery is a no-op for finances and notifications. Two different actual money receipts for one invoice are both recorded; the second is an overpayment/review issue, not a duplicate delivery.
6. Admin/manual confirmation uses the same settlement function and its own action identity/audit, not a direct status UPDATE. CS may do it only when explicitly allowed and assigned. Proof upload and donor 'already transferred' reports never mark paid automatically.
7. Legacy 'back to waiting' is an explicit reversal/correction with reason and audit, retaining receipt evidence. Re-accepting a corrected gift cannot silently re-award previously reserved/paid commission. Paid-out commission correction creates a visible negative adjustment or review hold; no hidden balance rewrite. Recording a reversal does not perform a bank refund.

### Providers and manual transfer

Implement Flip, iPaymu, Tripay, Midtrans, Remit Cepat, Moota and manual transfer. Preserve sandbox/live separation, fee payer, supported channel mappings, per-campaign overrides, expiry, instructions/QR/deeplinks and logs. A label advertised by the old plugin is not evidence the merchant can accept it. Each actual mapping must be checked against current official provider documentation and tested with its sandbox before marked ready. No payment gateway is chosen merely because event uses Duitku.

Manual unique-code allocation is transactional and bank/currency/amount/time scoped. Exhaustion returns an explicit action error or prompts another method; no random collision fallback. Moota must verify its signature and match account+currency+amount+eligible time/reference with exactly one candidate. Ambiguous/no-candidate mutations enter review. Signed callback fields alone do not justify matching unrelated equal transfers.

Gateway configuration changes affect new attempts only; existing attempts retain provider/environment/account/amount snapshots needed for reconciliation. Credentials can be rotated; unresolved old attempts require retaining the appropriate reconciliation credential until resolved. Logs retain safe ids/result codes, not secrets, full card data or unredacted raw payloads. Card collection stays on provider-hosted surfaces; our app never stores card PAN/CVV.

## 5. Durable jobs and notifications

Use SQLite jobs and the plugin's sole alarm. The backup write lock protects snapshots, not writer-vs-writer exclusion. Multi-row invariants use `transactionSync` with no await. Enqueuing/claiming/finalizing and changing the next alarm use a storage-only transaction under the write lock. Hypothesis, to prove in phase 0: SQLite-backed `storage.transaction` can include SQL and `setAlarm` atomically. If it cannot, fall back to recomputing the earliest due time from SQL after every commit, as `usecase/infaqlink` and `usecase/qris-bridge` already do with `getAlarm`/`setAlarm`, and accept a spurious early wake-up as harmless. No external I/O inside that transaction, and no naked awaited `getAlarm`/`setAlarm` pair. First runtime spike proves atomic rollback and earlier-deadline races using pinned workerd before adopting the implementation.

- A job has unique dedupe key, kind, entity/version, payload snapshot, due time, state (`pending`, `leased`, `succeeded`, `failed`, `unknown`, `cancelled`), attempts, lease token/expiry, safe error/provider reference and completion time. Job history is backed up, not rowless. Only rate/session/reset-token-style transient rows may be rowless.
- Claim a bounded batch synchronously, set a lease-expiry wake-up before network I/O, execute outside lock, then finalize only with the matching lease/current version. Recompute the earliest deadline from fresh SQL in the same storage transaction; an old alarm tail cannot postpone newer work. Restore/re-enable explicitly rebuilds scheduling.
- Initial budget: at most 20 jobs, 500 contact-expansion rows, 2 concurrent outgoing requests, 10-second provider timeout and 20-second handler work window before persisting continuation. Work kind has a fair share; payment reconciliation is not starved by broadcasts. Timed-out sends are classified by provider semantics, not automatically retried as safe failures.
- Resend uses immutable request snapshots and stable `Idempotency-Key`. Its documented dedupe window is 24 hours; automatic ambiguous retries remain inside that window with safety margin. An unresolved send beyond it becomes `unknown` for operator reconciliation, not a fresh key/send. Wanotif and Telegram use equivalent provider idempotency only if their documented API supports it; otherwise an accepted-but-unconfirmed call becomes `unknown`, with explicit duplicate-risk warning before manual resend.
- Retry definite transient non-acceptance with bounded exponential backoff and provider rate-limit guidance. Definite permanent errors remain visible. `succeeded` means provider accepted, not human read or delivered; only supported delivery callbacks can add delivered/bounced state. Followup flags update after provider acceptance, never before sending.
- Five waiting-payment reminder stages preserve ordering and eligibility. Custom once/daily/weekly/monthly rules preserve local timezone, start date, target campaign/status or group, batch/delay and templates. A run is unique by schedule+occurrence; recipients unique by run+contact. Changing a rule versions it and cancels future unclaimed work, not historical sends. Monthly invalid-day schedules clamp to the last day; local-time DST overlap fires once, gap advances to the next valid local instant. Imported overdue broadcasts remain paused for review; no surprise catch-up blast.
- Manual WA compose is separate from automated delivery. Opening a compose link is not recorded as sent. Queued broadcasts recheck opt-out, blocklists, current recipient permissions and unpaid-only eligibility immediately before send. A payment racing an already-started reminder cannot undo the external send; cancel only work not yet accepted and audit the race.
- Template allowlist includes legacy donor/payment/campaign/CS/referral/item/receipt tokens. Channel escaping differs: plain WhatsApp/Telegram and sanitized HTML email; no arbitrary template execution. New-donation email/Telegram recipients, CC/BCC, proof alerts, success notices and payout notices remain configurable.

## 6. Private access, public content and files

Guest invoice links carry a high-entropy capability separate from the predictable invoice number. Store only its digest with invoice, scope, expiry and revocation. New-link exchange uses a URL fragment read by the first-party page, sends it in a POST, installs an invoice-scoped HttpOnly/Secure/SameSite cookie, and removes the fragment. Limit to that invoice's read/payment/proof operations; not profile edits, refunds, other gifts or fundraiser finances. Logged-in owner/staff access is separately checked. A newly issued sharing link is explicitly a private-data disclosure and can be revoked.

Capability default lifetime is 30 days; private proof-upload/payment actions also require an open eligible attempt. Owner account access survives link expiry. Renewal sends a fresh link to a previously verified contact or an authenticated owner; invoice id + email/phone knowledge alone never returns access. Historical predictable invoice URLs cannot remain a private-data bypass: preserve path aliases but require owner/staff authentication or contact-verified recovery. Public receipt QR validates a minimal receipt assertion (id/status/amount/campaign), not donor contact or the private capability.

Private pages/API/documents return `private, no-store`, noindex/nosniff, and no-referrer. Tokens, PII and private object keys never enter canonical/OG/sitemap/analytics/log messages. Private invoice pages do not load third-party tracking scripts; success conversion events use scoped first-party delivery and consent. Gateway return URLs contain no invoice capability. An explicit first-party status link/cookie restores access after hosted payment.

Campaign description/update editing supports constrained rich text: paragraphs/headings/lists/emphasis/links/images plus approved video embeds. Use an actively maintained Workers-compatible HTML sanitizer, not a hand-written regex. Sanitize imported/stored content and validate URL schemes/origins; reject scripts, event attributes, arbitrary CSS and arbitrary iframe HTML. Media embeds use provider id→safe iframe generation. Store sanitized canonical content and preserve raw legacy HTML only in restricted migration archives. Reuse the event SSR/island separation, not its plain-text story renderer as a claimed HTML sanitizer.

Asset upload is staged to a random immutable object key, byte-type/size checked, registered then attached under domain authorization. Public cover/profile images allow JPEG/PNG/WebP; private proofs JPEG/PNG/WebP/PDF; identity/legal documents limited to the required image/PDF formats. Reject HTML/SVG/script files on the app origin; sniffing is not a malware scan. Default limit 5 MiB for images and 10 MiB for PDF; imported oversized historical objects are inventoried and handled explicitly, not silently dropped. Backend checks remain authoritative even when images are compressed in the browser.

No atomic SQL+R2 transaction exists: attach failure leaves a staged object for cleanup, successful attach returns success independently of deferred old-object deletion. Assets have staged/attached/deletion-claimed state; new references cannot attach a deletion-claimed object. Cleanup honors financial history and backup manifests before deleting. Private GET checks current caller/invoice scope, never just a random key. R2 public media routes cannot serve a private key.

### Public distribution and analytics

- SSR published campaign/list/profile data; authenticated authorized draft preview; preserve unlisted visibility and private-category exclusion from discovery. Prayer anonymity and public moderation are applied before DTO serialization. Reactions are rate-limited and bounded by configured policy; do not treat device fingerprints as verified identity.
- Listings retain list/grid/slider/expandable layouts, manual campaign order or category selection, initial/load-more limits, mobile columns, optional CTA. Expose same-origin render endpoints and cross-site iframe embeds with height messaging restricted to expected origins; embed CSP is distinct from private pages. Provide copyable links/snippets and stored listing definitions, not a new WordPress shortcode engine. Migrate known shortcode placements in exported content to equivalent listings; raw unknown shortcodes are flagged.
- Preserve campaign/form/listing fragments, total/year-filter summaries, donor/update lists, wealth-calculator embed and social-proof layouts/timing. Social proof uses actual public paid donations, honors anonymous names, and does not fabricate 'just donated' timestamps.
- Capture all six UTM fields and referral/device submission metadata with length limits. Funnel visits are distinct from submissions. Existing device/UTM reports remain explicitly submission-based. Closing rate = paid submissions / all non-trash submissions; average paid donation = paid principal / paid count (correct the legacy all-submission denominator and label change). Group all metrics by currency; exports and dashboard use identical filters/timezone boundaries.
- Meta Pixel/CAPI, TikTok and GTM are optional consent-aware public-page integrations. CAPI/browser use one event id to dedupe; no full payment/document/contact data enters tags. Per-campaign overrides use a versioned allowlisted schema, not arbitrary script settings. Privacy/retention/consent text is institution-configurable; legal compliance is not inferred from a toggle.

## 7. Fundraiser commissions and payouts

Referral enrollment requires login and a valid campaign, with unique stable party/campaign code. Store visit/submission/paid attribution independently of UTM. Lock attribution and commission rate/fixed value to the donation snapshot; later settings changes do not recalculate history. One paid money event creates one earning, guarded by a uniqueness constraint.

Available balance is earned minus reversals/reserved/paid amounts per currency, computed from ledger/allocation rows, not a mutable counter. Request payout atomically reserves eligible earnings and snapshots beneficiary/bank, verifies configured minimum (equal-to-minimum is allowed) and rejects insufficient/duplicate reservation. Status flow: requested → processing → paid, or rejected/cancelled with released reservations. Administrator records transfer reference/proof and optional notices. This application does not initiate a bank disbursement API: actual transfer is performed by authorized finance staff, matching evidenced DonasiAja behavior.

No user or fundraiser may edit a payout bank snapshot after request; cancel/re-request instead. Proof and beneficiary account are private. Account deletion cannot remove beneficiary/earning/payout history. Reversal after paid commission produces a visible negative adjustment/review hold rather than silently reclaiming a transfer. No recurring card debit, automatic refund, new marketplace wallet or tax-accounting subsystem is added.

## 8. Imports, exports and migration

### Operational imports and exports

Keep the legacy 13-column donation and 3-column group spreadsheet templates readable; show explicit mapping/preview/errors and duplicate rules before apply. XLSX import/export is required; CSV/TSV clipboard support reuses the starter's PasteImport primitives but does not replace XLSX. Use a single maintained spreadsheet reader/writer after a pinned Workers-compatibility/resource spike; XLSX is not reimplemented using ad-hoc XML/ZIP parsing. Limit compressed/uncompressed bytes, worksheets/rows/cells and disallow formula execution/external references. Spreadsheet exports escape user-controlled formula prefixes. Import permission is admin-only; apply batches with run/row identity so retries cannot duplicate gifts. Historical imported paid rows do not enqueue live receipts/reminders or recalculate commissions automatically.

Export filters match current campaign/date/status/CS/referral scope, including affiliate filters the legacy export omitted. Preserve the legacy 30-field data coverage and explicit principal/unique/total/currency columns; do not claim export→legacy import round-trip. Large exports run as bounded jobs and private artifacts with expiry; small CSV can stream. Printable e-receipt and applicable certificate layouts use safe HTML and browser print/download; no server-side PDF renderer unless later explicitly required.

### Full legacy migration

1. Inventory immutable source snapshots: supplied plugin dump, fresh complete WordPress SQL (users/usermeta/options/content/media as needed), uploads, template/custom receipt assets and provider configuration/account mapping. Record checksums, table/column inventory, charset/timezone and extraction cutoff. Never commit dumps, tokens, hashes, donor records or documents to Git.
2. Transform offline in an isolated local MySQL-compatible database/parser process, never execute source SQL in a Worker or production target. Enumerate only expected tables/columns and validate types, identifiers, JSON and HTML. Extract password scheme counts only, not hashes in reports. Known missing columns/tables use explicit source-version mappings; they do not appear as guessed empty evidence of no history.
3. Produce a private versioned manifest/normalized batches. Reconcile duplicate invoice/campaign/ref codes/emails, orphan users/verification links, invalid money/currency/timezone, missing media and unsupported settings/formula/shortcodes. Exceptions are visible and block activation when financially or access relevant. Do not merge parties by name/email/phone alone. Explicitly retain deleted-user/trash/reset/log/source records in restricted archives even when not operationally reactivated.
4. Preserve source identifiers in unique legacy mappings; import accounts/parties first, then categories/campaigns/content, donations/items/payments/trash, referral/commission/payout, groups/templates/schedules/listings/settings, and asset links. Copy private/public bytes into the correct R2 buckets with checksums. Preserve actual historical principal/unique/total and timestamp/status snapshots. Expired sessions/reset tokens remain revoked, not activated. Vendor licenses, PHP/jQuery settings and insecure script/unknown form type 9 are archived, not executable.
5. Apply with effects disabled and schedules paused. Unknown existing commission/balance/job completion is an exception, not permission to recalculate or resend. Re-running the same source run is idempotent by source checksum/table/key and resumes completed batches; a changed snapshot requires a new run/reconciliation, not upserts over live financial truth.
6. Reconcile every row as migrated, intentionally archived or explicit exception. Totals by campaign/currency/status, trash and principal/unique/payable reconcile exactly to source-derived counts/sums. Account/role/verification maps, payout reserved/paid balances and asset checksum manifests reconcile separately. Orphans/duplicates are resolved by an approved mapping, never hidden deletions.
7. Cutover uses an announced write freeze on the old site, final source snapshot/delta and an external-send fence. Settle/reconcile old pending provider operations before enabling new payment starts; route old provider callbacks to a signed compatibility handler using preserved reference mapping, or keep the old receiver exclusively authoritative until those attempts finish. No interval may have both sites dispatching the same schedules or accepting conflicting status writes.
8. Validate accounts, old campaign/slug/short/referral links, invoice recovery, public media and private access in staging. Enable production writes/sends only after reconciliation and user sign-off. Rollback after new receipts exist requires their reconciliation back to the retained system; changing DNS or restoring old SQL alone is not a safe rollback.

### Recovery and data retention

Keep the starter SQL backup unchanged. Add a project operational-backup CLI/runbook: pause new sends and destructive asset cleanup, wait/classify in-flight effects, capture SQL plus immutable public/private object manifest/checksums and code/schema/config version, copy retained bytes to a separately controlled private backup destination. SQL-only dump is never labeled a full fundraising backup. Keep encryption and auth recovery secrets through a separate secured process.

Keep public/private object versions referenced by retained backups and at least the selected database recovery window; never delete historical evidence because the current profile/campaign replaced it. Restore into an isolated target with environment effects disabled, validate schema/manifests/totals, revoke inherited sessions/capabilities, repair leases and re-arm alarm, reconcile provider outcomes after backup cutoff, then authorize resume. Old pending/succeeded jobs are not blindly replayed. Actual restore verification is a release gate, not just a written runbook.

## 9. UI information architecture

| Surface | Native starterkit/event-inspired behavior |
|---|---|
| Team home | Scoped totals, waiting/proof-review tasks, recent donations, campaign list; not donor PII in public cards |
| Campaign workspace | Title/status, preview/share, secondary grouped nav with mobile select; summary, donations, content/updates, form/options, CS assignment, follow-up, fundraisers, reports, settings |
| Donation list/detail | DataTable search/sort/facets/period/filter-preserving export; DetailDrawer/sheet with amount breakdown, payment attempts/proof/audit/UTM; explicit confirmed finance actions |
| Contact/follow-up | Groups/import preview, five manual stages, schedule rule editor, recipient counts/consent, delivery outcomes including unknown/failed; no auto-send on opening a screen |
| Fundraiser/payout | Own referral funnel/balance and payout request; separate administrator approval/proof/status queue |
| Member/verification | Own profile/bank/documents and status; administrator review queue and scoped document viewer; staff assignment separate from donor signup |
| Public campaign/donate | SSR campaign story/progress/update/donor tabs, mobile sticky CTA, accessible amount/package/zakat inputs, contact/anonymous/prayer, concise payment choices and error/loading states |
| Invoice/receipt | Status-first private screen, exact amount/account/QR/copy/expiry, proof/report transfer, support contact; print receipt; late/unknown states do not falsely say paid or lost |
| Settings | Existing declared settings UI for simple values/secrets; domain editors for repeatable accounts/templates/overrides; no second global settings convention |

Reuse `PageHeader`, `StatCard`, `DataTable`, `PeriodPicker`, `FormSheet`, `DetailDrawer`, `ConfirmDialog`, `RowActions`, charts and empty states already present. Do not copy event's all-members-are-staff assumption, ticket reservation state machine or query-string bearer-token design. Validate keyboard operation, labels/focus/errors, 360px layout, readable totals and return from hosted payment. Admin can preview each of the eight form variants using safe non-submitting previews.

## 10. Feature disposition and completion

| Discovery area | Delivery contract |
|---|---|
| Campaign lifecycle/content/categories/CS | Preserve all evidenced internal functions and default/custom overrides; no outside self-publishing |
| Eight forms/zakat/qurban/packages | Implement server-validated variants and calculations; map agricultural type 4; reject/archive unsupported type 9 rather than pretending it worked |
| Public lists/profiles/prayers/share/SEO | Preserve public behavior with anonymity, privacy, moderation and mobile access |
| Payments/manual/Moota/five gateways | Every selected provider implementation authenticates/reconciles actual financial truth and passes its sandbox gate; no silent provider omission |
| Member/verification/my-donations | Preserve account/party/history/profile workflows with secure recovery; core roles plus explicit domain permissions |
| Notifications/followups/groups/schedulers | Wanotif, Telegram, Resend; durable scheduled/manual flows, templates, delivery outcomes and duplicate-risk handling |
| Fundraiser/commission/payout | Preserve referrals/funnel/earnings/payout bookkeeping and human bank transfer, with transactional reservations |
| Analytics/UTM/tracking | Submission metrics with correct labels, explicit corrected average formula, consent and event dedupe |
| XLSX/import/export/receipts/certificates | Preserve data coverage/templates and constrained printable layouts; scoped previews and resumable safe apply |
| Embeds/social proof/calculator | Equivalent rendered snippets/listings and real public-data proof; no generic WordPress runtime |
| Security/localization | IDR/MYR/language/timezone/banks; IP/WA block/allow and spam controls; use server-validated Turnstile instead of the legacy client-only captcha, with Wanotif number validation optional |
| Migration/backups | Full available history and media, row disposition/reconciliation, preserved ids/links and tested effects-suspended recovery |
| Removed plumbing | Vendor license/activation, PHP checks, jQuery compatibility, WordPress role/editor/shortcode runtime; retain their source values only in migration archive where appropriate |

No module becomes 'later' merely because the sample site disables it. The phased plan is an implementation sequence for the full agreed target, not an MVP scope reduction. Missing third-party access is a named verification blocker for that integration, never a fake-ready or skipped provider.

## 11. Release acceptance and known limits

- Security: guest/donor/fundraiser/CS/admin matrix including cross-account ids, exported aggregates, private files and revoked links; imported HTML/URLs and spreadsheet injection; reset expiry/replay/session revocation; callback authenticity and amount/currency/merchant mismatch.
- Financial races: double checkout/start, callback before create response, callback during poll, duplicate events, two real receipts, late payment, manual correction after commission reservation/payout. Exactly one earning per eligible settlement; every actual receipt remains auditable.
- Scheduling: earliest job enqueue race, restart/expired lease, backup DbBusy, partial batch/outage, opt-out/payment while pending reminder, Resend dedupe expiry and ambiguous WA/Telegram send. No lost work intent or automatic ambiguous duplicate send; operator can see unresolved work.
- Migration: source counts/sums/status/id relationships and object bytes reconcile; second apply is unchanged; imported history never sends/charges; current accounts work or documented secure reset is available; old routes cannot bypass new privacy.
- Runtime/UI: all eight forms, manual/hosted payment return, pending/expired/unknown/success screen, receipt, team and fundraiser workflows on desktop/360px and keyboard; actual browser proof per completed surface.
- Recovery: restore SQL+object manifest into an isolated instance with effects disabled; no sends or provider starts; re-arm/reconcile then controlled resume. Verify immutable history and retained private documents after account deletion.
- Capacity ceiling: one organization's coordinated workload, not unlimited scale. Alarm processing is bounded; monitor database size, job age/failure/unknown count, provider timeouts and callback mismatch counts without donor payload logs. Revisit Queues/partitioning only when measured due-work latency or singleton storage/CPU bounds demand it. Recheck current Cloudflare limits at deployment; do not promise the entire app or services fit free tiers.

Dependencies that native/installed code does not cover: maintained sanitization, spreadsheet read/write, actual imported legacy password schemes, and QR encoding if no installed encoder exists. Select pinned small Workers-compatible libraries in their implementation spikes; no SDK for a few fetch/WebCrypto calls. Payment/provider signature contracts must be retrieved from official docs during each provider slice. No hand-written cryptography, HTML parser/sanitizer, XLSX engine or QR encoder.

## Sources and verification boundary

- Repository: `docs/plugins/SPEC.md` (RPC locks, `steps`, one alarm, serverApi, project overrides); `docs/backup/SPEC.md` (SQL-only scope); `src/features/auth/{plugin,contract,server}.ts`, `src/index.tsx`; native `src/ui/` inventory.
- Reference branch source inspected earlier: `usecase/event` workspace/orders/payment/checkout/media/document implementation. It is an interaction reference, not a reliability/security specification. A later branch read failed because the existing Git worktree metadata path was unavailable; no metadata repairs or branch changes were made.
- Related project branches, not yet inspected in depth: `usecase/infaqlink` (Duitku QRIS/POP, verified webhooks, expiry alarms, encrypted provider settings, legacy import, CSV exports, audit) and `usecase/qris-bridge` (`alarm` hook, `steps(...)`, signed `serverApi`). Closer to payments and background work than `usecase/event`; read them before phases 0 and 4.
- Legacy source and SQL: paths in [SPEC.md](SPEC.md); discovery recorded 27 tables versus 29 current install tables, absent WordPress users/media and newer columns. Static source proves feature presence, not live gateway delivery/security.
- Cloudflare: [alarms at-least-once/single alarm](https://developers.cloudflare.com/durable-objects/api/alarms/), [SQLite transactions and output gates](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), [runtime/storage limits](https://developers.cloudflare.com/durable-objects/platform/limits/), [R2 consistency and cache caveats](https://developers.cloudflare.com/r2/reference/consistency/).
- Resend: [idempotency keys and 24-hour window](https://resend.com/docs/dashboard/emails/idempotency-keys).
- This deliverable is a design, not implementation proof. No build/typecheck/tests or provider calls were run for documentation-only changes. Runtime spikes, third-party sandbox proofs and browser checks are explicit plan gates.
