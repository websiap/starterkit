# Fundraising handoff

## Current state

Branch `usecase/donations` (worktree `fullstack-hono-react-cf-donations`): documents, prototypes and the donation implementation through phase 8. Until 2026-11-22 the local branch and `origin/usecase/donations` were identical (the reviewer had pushed everything through `b19c163`). After that the branch merged `origin/main` (`sync-main`, merge commit `64a5630`) and this documentation commit sits on top; **those two commits are NOT pushed**.

Requirements, technical design, implementation plan and the feature inventory's dispositions are approved by the user. On 2026-11-22 the user authorized implementing phase 0, including the starter change on `main`. Deployment, service activation, spending and production changes each still need separate authorization.

Done in phase 0 (details in the PLAN log):

- `main` gained `ProjectConfig.username` (`label`, `hint`, `inputMode`, `normalize`; commits `997628b`, `11cf78d`, pushed, `check-branches` green on all 13 branches) and the branch is synced to it.
- Project setup: `init-project donasi` (Worker `donasi`, class `DonasiDb`, app "Donasi"), combined areas, `home`/`notes` disabled, login by WhatsApp number (`src/features/donations/whatsapp.ts`), R2 bindings `PUBLIC_FILES`/`PRIVATE_FILES`, `vars` `DONATIONS_EFFECTS_ENABLED="false"` (typed in `src/project/env.d.ts`), plugin `donations` with placeholder `/`, `/app`, `/admin`.
- Alarm proof (`src/features/donations/alarm-proof.test.ts`): SQL and an unawaited `setAlarm` in one `transactionSync` are atomic; pattern chosen in DESIGN §5.
- Durable job core (`jobs.ts`, `job-kinds.ts`, `schema.ts` migration `donations_0001_jobs`, `alarm` hook, `jobs.test.ts`): dedupe, re-arm from SQL, fair batches, leases, backoff, `unknown`/`failed`, dispatch fence.
- Money proof (`money.ts`, `money.test.ts`): bigint stored units, decimal strings over HTTP, `STRICT` INTEGER columns bound as text and read with `CAST(... AS TEXT)`.
- Sanitizer (`sanitize.ts`: `HTMLRewriter` as tokenizer, own output) and browser XLSX writer (`xlsx.ts`), each with its proof.
- Phase 1 slice 1: `donations_parties`, `accounts.ts`, signup at `/daftar` (setting `donations.signupOpen`, default off), own profile and bank at `/app/akun`.
- Phase 1 slice 2: `donations_staff`, `members.ts`, `/admin/anggota`, `/api/akun/peran`.
- Phase 1 slice 3: `donations_assets`, `files.ts`, `verification.ts`, `/admin/verifikasi`, verification card on `/app/akun`.

User decisions that shape the release (details and dates in the PLAN log; where documents disagree, the markdown wins over the HTML):

- No automated messaging: donor messages are CS tasks opened as `wa.me` compose links and marked sent by hand; team alerts are in-app. Email, Wanotif and Telegram are optional phase 12.
- Login by WhatsApp number; password reset through CS and an administrator; a member's number is verified in reverse (the member sends a code from their WhatsApp, CS records the match).
- Payments: manual transfer and Duitku (QRIS, POP), modelled on `usecase/event`. Flip, iPaymu, Tripay, Midtrans, Remit Cepat and Moota are optional phase 13.
- Imports by paste from a spreadsheet only (the starter's `PasteImport`), with the DonasiAja template headers as aliases; exports stay XLSX.
- Indonesian UI only; regions through the `wilayah.id` API; no certificate at first; no `/en` `/id` prefixes.
- Categories: a category in use is deleted only after its campaigns move; display order is set by the team.
- Migration of the one existing DonasiAja site stays in scope (phase 9).
- Browser-only packages load by dynamic `import()` from esm.sh with the exact version pinned in the URL — never an npm dependency in `bun.lock`, never bundled (user decision 2026-11-22, recorded in AGENTS.project.md and DESIGN §8). Worker code keeps normal npm dependencies. Applied so far: `write-excel-file@4.1.1/browser` (xlsx.ts) and `qrcode@1.5.4` (the kuitansi page's QR).

Reading order:

1. This file
2. [Project notes](../../AGENTS.project.md): domain terms and project rules
3. [Requirements](SPEC.md)
4. [Technical design](DESIGN.md)
5. [Implementation plan and phase checklist](PLAN.md): step status and the dated log live there
6. [Feature inventory](INVENTORY.md): every DonasiAja feature with evidence, disposition and phase
7. [Interactive spec](spec-interactive.html): visual companion that embeds the prototypes; a presentation aid only
8. [UI prototypes](prototypes/index.html): see below

## Next

Phases 5, 7 and 8 are code-complete and wait for the user's exit reviews. The next phase to build is phase 9 (migration tooling), which depends on the final contracts from phases 1–8, unless the user first supplies a Duitku sandbox account (phase 4). Phase 6 (referral, commission, payout) stays deferred by the user; do not start it. Phases 10–11 follow phase 9; phases 12–13 are optional.

Phase 0 is done. Phase 1 is done except what needs phase 6 (fundraiser enrollment and the fundraiser-balance review hold on a reset). Both slice-1 leftovers are closed: the profile photo (`routes/api/akun/foto.ts`, on the phase 2 asset store) and the bank-change audit row: `donations_audit` exists since `donations_0014` and `saveMyBank` writes to it. The `wilayah.id` regions closed on 2026-11-22 (see the PLAN log): a cached Worker proxy under `/api/wilayah/*` and an optional structured address (code and name per level) on the profile.

Phase 2 (campaign workspace) is complete (2026-11-22, commit `031f241`): campaign basics (categories with order/private/move-on-delete, the admin campaign list with facets, create/clone, the workspace basics form and lifecycle draft → review → published → archived with slug aliases, and the public `/k/<slug>` page), the story-and-updates and weighted-CS-assignment slice (migration `donations_0008_story_cs`), the prototype alignment of slice 1's surfaces, the workspace section navigation, the native workspace header, the constrained rich-text editor and the per-campaign page options (migration `donations_0009_page_options`), the staged immutable R2 asset store with attach/claim lifecycle and the public media route (migration `donations_0010_asset_lifecycle`), the donation form editor over a versioned allowlisted config (migration `donations_0011_form`), and the public surfaces' frame (the listing at `/` and the campaign page's zero-state progress card). Details in the PLAN log.

Phase 3 (donations) is complete (2026-11-22, commits through `256c969`), in five slices:

1. The eight variants' exact bigint arithmetic (`form-meta.ts`'s `computeVariant`/`applyFormula`, shared by the editor preview and the public box).
2. The public donation box on the campaign page (variant rendering, live totals, the mobile CTA) and the donor side — sapaan/anonim/doa/email/contact fields, custom fields feeding the total formula, the login-required prompt, the pure `donationDonor` validator.
3. The checkout (migration `donations_0012_checkout`): one transaction that validates state and input, computes the amounts, assigns CS, allocates the bank-scoped unique code with a visible exhaustion error, writes the donation with immutable snapshots plus the private invoice capability, and is idempotent on a browser-kept key; the box submits and shows the confirmation; the campaign page shows the confirmed total, progress and donor count; bank accounts at `/admin/pembayaran`; the per-campaign unique-code setting in the workspace.
4. The private invoice (migration `donations_0013_invoice_proofs`): the capability exchange (URL fragment → HttpOnly cookie, throttled, token stored only as a hash), expiry and revocation, owner/assigned-CS access beside the link, the donor's proof upload and "sudah transfer" reports (evidence only — they never settle), the waiting/paid/expired/reversed/refused states with 15 s polling, and the public receipt assertion at `/kuitansi/[invoice]` whose QR the browser draws from esm.sh.
5. The settlement (migration `donations_0014_settlement`): `donations_money_events` (the only path to `paid`/`reversed`, each event with its actor, reference and the reversal's required reason) and `donations_audit`; one settlement function for an administrator anywhere or a CS with `canMarkPaid` on the donation assigned to them (anyone else 404); duplicate confirmations are kept no-ops; reversals free the unique-code allocation; the staff queue at `/app/operasional/donasi` with the logged proof openings; bank changes now leave audit rows.

What waits beyond phase 3: the donor and prayer lists with real data, the recent-donations section and the draft preview (phase 4+ slices), Duitku (phase 4 — needs a merchant account with sandbox access), and the payment expiry/attempts slices that model on the same attempt/settlement contract.

Phase 5 (contacts, tasks, follow-up) is complete (2026-11-22, commits `c6f3d10` through `5bd311f`), in four slices — details in the PLAN log:

1. Contacts and groups (migration `donations_0015_contacts`): one row per normalized WhatsApp number with salutation, opt-out and block states and a source; groups with a CS-visibility flag and membership; `expandRecipients` recomputed from SQL at use, so an opt-out or block after a task was made is skipped, never messaged; CS sees only the groups marked visible. Routes `/api/operasional/kontak|grup`, page `/app/operasional/kontak`.
2. CS tasks, templates, compose, team home alerts (migration `donations_0016_tasks`): allowlisted-token templates (unknown tokens removed, never filled from user data), task creation hooked inside the checkout/proof/settlement transactions and duplicate-proofed by partial indexes, a receipt-link task minting a fresh capability hash, explicit sent/skipped marking with eligibility rechecked when the task is shown and again when marked, ineligible open tasks dropped. Compose opens `wa.me` with the message URL-encoded; opening the link records nothing — only the two-step "Tandai terkirim"/"Lewati" does. Team home shows count-only alert cards. Routes `/api/operasional/tugas|ringkasan`, `/api/admin/pesan`.
3. The five follow-up stages and schedules (migration `donations_0017_followup`): stages 1–5 with delays inside the 48-hour payment window (6/24/40/46/47 h) and five seeded reminder templates; per-campaign follow-up toggle; once/daily/weekly/monthly schedules with zone/start/batch/delay/target/pause, monthday clamped to the month's end; the daily `FOLLOWUP_SCAN` job armed by the first checkout (idempotent per WIB day) and `SCHEDULE_SCAN` inserting one occurrence per local day and turning it into batched tasks staggered by the batch delay — never a send; a schedule edit cancels its open, not-yet-appeared tasks. Timezone math by fixed-point iteration (an oscillation bug found by test). Routes `/api/operasional/tahap|jadwal`.
4. The job operator's screen: the phase-0 queue with per-state counts and the dispatch fence status; retry of `failed` freely and of `unknown` only with an explicit duplicate-risk acknowledgment (its effect may already have happened); cancel only before a job starts; dispatch pause/resume; every action leaves a `donations_audit` row. Routes `/api/admin/pekerjaan` (+`[id]`, +`dispatch`), page `/app/operasional/pekerjaan` ("Antrean kerja").

What waits beyond phase 5: the phase 5 exit review by the user (the four items are code-complete and tested; the PLAN checklist is ticked), Duitku (phase 4, blocked on the merchant sandbox), and the payout slice whose success/receipt-link messages plug into the task templates built here.

Phase 7 (reports, spreadsheets, documents) is code-complete (2026-11-22, phase 6 stays deferred by the user: no referral/commission/payout work, and the fundraiser filter and export column exist only as empty slots). All five slices are committed:

1. Campaign/global report (commit `7807004`): `reports.ts` — one scoped SQL read, aggregation in memory, default last 30 WIB days with a 366-day ceiling, totals per currency and never summed (closing rate is paid ÷ all non-trash submissions, paid average divides by the paid count), daily paid series, time-to-pay buckets, method/device panels, per-campaign and per-CS tables, a CS seeing only their assignments whatever the query says. Page `/app/operasional/laporan` and a Laporan section in each campaign workspace.
2. Six UTM inputs and submission-based attribution (commit `83f7090`): migration `donations_0018_utm`, first-touch capture in the checkout form, the report's UTM table grouping by source/medium/campaign from submissions only (direct traffic is not a source), devices still counting every submission.
3. Paste imports (commit `2e56ec8`): migration `donations_0019_imports`, `imports.ts` (server re-validation of every cell, all-or-nothing transaction, at most 1,000 rows, idempotent on the sheet's key, imported paid history with no money event, task, message or commission), `import-fields.ts` (the legacy 13-column and 3-column headers as aliases), routes `/api/admin/impor` and `/api/admin/impor/{donasi,kontak}`, the admin screen `/admin/impor` with the donations, contacts and history tabs over the starter's `PasteImport`.

4. Filtered XLSX export (commit `1e1b35f`): `reportExportPage` pages the same scoped rows the dashboard shows (1,000 a page, with a total), and `report-export.ts` writes the 30-field file in the browser from `xlsx.ts`; the report screen's "Ekspor XLSX" button follows its filters. The writer is loaded from esm.sh only on use, and its namespace export had to be unwrapped (`.default`).
5. Configurable printable receipt (commit `b4de619`): a `donations-receipts` settings section (title, organisation with the site title as fallback, address, closing note, QR toggle) feeds the public `/kuitansi/<invoice>` page, which prints that text and offers browser print / save-as-PDF. Only text is configurable, so a setting cannot inject markup.

Phase 8 (embeds, tracking and institution settings) is code-complete in five slices — details in the PLAN log:

1. Stored listings and every embed (commits `8f87ffe`, `4198949`): four layouts, category or manual order, initial/load-more/mobile limits, the campaign/form/progress/totals/year/donor/update fragments and the wealth calculator, with a public key minted once per listing; copyable snippets, a publication-aware render endpoint with a 404 fragment for an unpublished campaign, framing limited to the configured origins, and height reported outward only.
2. Social proof and the call to action (commit `20f4039`): real paid donations only, three styles, delayed and dismissed per session, with anonymity honoured; the CTA as a fixed bar, inline, popup (the same box moved, never copied) or an external button.
3. Sharing, search and the help line (commit `78c4baa`): canonical links, Open Graph, Twitter cards and JSON-LD through a project-owned page-head store, the share row, `sitemap.xml`, `robots.txt` and the floating WhatsApp button — no donor name, prayer, invoice or token in any of them.
4. Optional tracking (commit `d3d878b`): Meta Pixel/Conversions API, TikTok and GTM, loaded only after the visitor agrees, with one event id shared by the browser event and the server conversion so a gift is never counted twice; no tag on the private invoice, receipt or embed pages.
5. Institution settings (commit `6a254af`): accent colour and the "didukung oleh" line, timezone, default currency and country, and the security controls — the IP and WhatsApp allow/block lists, the daily limit per IP and per number in block or review mode, and Turnstile verified on the server.

Known gaps in phase 8, deliberately left: there is no logo upload (the site title is the brand), the access rules match single addresses rather than ranges, and the legacy shortcode placements are served by the new snippets rather than migrated (that belongs to phase 9). Phase 7's exit review by the user is what remains; phase 6 stays deferred. The export's fundraiser column and the report's fundraiser filter stay empty slots until phase 6 is resumed.

Prototype work can continue in parallel: the "Pengguna" and "Backup" menu entries still have no screen (`href: '#'` in `prototypes/assets/shell.js`).

Open questions for the user:

- INVENTORY open points: resolved 2026-11-22 by the fresh export `docs/donations/incoming/donasiaja-db.sql.gz` (kept out of git via `.gitignore`; contains donor records and WordPress password hashes): the blocked-list tables, Remit Cepat credentials and the 27 installer-only settings keys do not exist on the live site — nothing to migrate; WordPress users, options and posts are now available; media files remain a cutover prerequisite. `payment_error_handling` is `'0'` on the live site; its non-default meaning is still to confirm in the Duitku slice.
- A Duitku merchant account with sandbox access is needed before phase 4.
- To confirm during phase 0 (proposed defaults in DESIGN): the campaign lifecycle/visibility mapping from legacy `publish_status`.
- App/Worker name `donasi` / "Donasi" was chosen at setup; it can still change before the first deploy (never after without a `renamed_classes` migration).

## Prototypes

Fifteen static pages in `prototypes/` in the starter's look (Tailwind v4 browser CDN with the theme of `src/ui/style.css`, shadcn class recipes, `usecase/event` patterns). Sample data is illustrative and not kept consistent across pages; once real screens exist they win and the prototypes may be retired.

- Team: home (`app-beranda`), campaign list with category management and filters (`app-kampanye`), campaign workspace with every section drawn (`app-workspace`: dashboard, report, donations, follow-up, fundraisers, story and updates, form editor, CS assignment, settings), CS follow-up tasks (`app-tugas`), contacts and groups (`app-kontak`), reports (`app-laporan`), payouts (`app-payout`), verification with the CS number-match tab (`app-verifikasi`), imports and exports (`app-impor`), settings (`app-pengaturan`).
- Member: `app-member` (own donations, fundraising and payouts, profile and verification).
- Public: listing `/` (`pub-beranda`), campaign and donate (`pub-kampanye`), invoice states (`pub-invoice`), login (`masuk`).
- Shared code in `prototypes/assets/`: `theme.js` (theme and helpers `P.*`), `shell.js` (sidebar per role; a `csOnly` entry shows only to CS), `public.js`, `forms.js` (the eight form variants, structured settings), `reports.js` (the report used by the reports page and the workspace).
- Several pages have an "Administrator / CS" switch that shows the CS view.

`app-verifikasi.html` changed again on 2026-11-22 (organization verification removed) and has not been rechecked in a browser since: only its scripts were syntax-checked. Before that, last checked 2026-11-22 in Chrome at 1440×900 and 360×780 (pages changed that day; the others on 2026-11-21): no horizontal page overflow, no console errors. Remaining console notes are form-label accessibility issues, mostly on older pages. The paste preview wraps long values because the starter's `PasteImport` does (`whitespace-pre-wrap`); a fix belongs on `main`.

## Good to know

- Legacy evidence lives outside the repository: DonasiAja 2.2.5 source and a plugin SQL dump in the user's local `Resources/donasiaja/` folder (path in SPEC.md; it differs per computer). The main file is `donasiaja/donasiaja-plugins.php`; INVENTORY.md cites it as `P:<line>`. A fresh full phpMyAdmin export of the live database (2026-11-22, 84 tables including the WordPress core ones) sits at `docs/donations/incoming/donasiaja-db.sql.gz`, ignored by git because it holds donor records and password hashes; the earlier partial dump had 27 of 29 plugin tables and no WordPress tables. The live database has no `dja_blocked_ip`/`dja_blocked_whatsapp`, no Remit Cepat settings and none of the 27 installer-only settings keys.
- Source and SQL were inspected statically and the live site was browsed read-only. Gateways, sends, imports, schedules and payouts were never exercised end to end.
- Starter facts checked 2026-11-21/22: usernames must match `[a-z0-9_-]{3,40}`, after `ProjectConfig.username.normalize` (added 2026-11-22); an administrator can set a password that forces a change at next login; `auth.passwordVerifiers` exists for legacy hashes but is not used: password migration was dropped (user, 2026-11-22).
- Viewing prototypes: they need internet (CDN, fonts). Serve `docs/donations/`, e.g. `python3 -m http.server 8765`, and open `/prototypes/` or `/spec-interactive.html#prototypes`. Chrome caches `assets/*.js` from that server; when re-checking, hard-reload or serve with `Cache-Control: no-store`. A `favicon.ico` 404 is expected.
- Writing prototypes: `assets/shell.js` declares the globals `ORG`, `NAV` and `USERS`, so a page script must not reuse those names. Quick logic checks with happy-dom skip `shell.js` and miss such clashes; always finish with a real browser.
- Isolated browser-check state: `vite.ephemeral.ts` is committed since slice 4 — run `bunx vite --config vite.ephemeral.ts --port 5193` after `rm -rf /tmp/donations-ephemeral-state`; its Durable Object state lives in /tmp, never in the shared `.wrangler/state`. Seed through the API (`/api/auth/register` makes the first admin, `/api/admin/kampanye`, `/api/admin/rekening`).
- Browser tool (agent-browser): `eval` takes one expression — wrap statements in an IIFE, and an async IIFE's promise is not awaited, so keep the expression synchronous. There is no `emulate` command; use `set viewport 360 780`. Screenshots must be saved inside the project for `look_at_image`. `upload` is not needed: set a file input through `eval` with a `DataTransfer` and a `change` event. Session-scoped via `export AGENT_BROWSER_SESSION="$(agent-browser session id --scope worktree --prefix <task>)"`.
- chrome-devtools-axi (older notes): `resize` stops at the window's 500px minimum; `screenshot` failed with BROWSER_ERROR after an `emulate` call; `upload` fails ("expected array").
- `HTMLRewriter` exists in the Worker and the Durable Object, not in the browser. Browser-only packages load from esm.sh (user decision 2026-11-22); workerd cannot fetch remote modules, so tests inject a stub loader (`xlsxLoader.current`) and the real writer's bytes were proven in Chrome (phase 0 log).
- Job tests: the object's real alarm (with `JOB_KINDS`) fires during a test when work is due now, so tests enqueue in the future and call `runJobs` with a clock an hour ahead. `setAlarm` with a time <= 0 rejects; unawaited, that rejection is silent. To run one enqueued job deterministically, call its kind's `run(job, { env, sql, write, signal })` inside `runInDurableObject` (see settlement.test.ts's reversal test).
- A plugin's `alarm` hook runs outside the backup lock and takes it per step with `ctx.write(...)`; `init`, `fetch` and WebSocket hooks may not write.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Domain CS permissions never grant administrator access or treat every member as staff. Financial snapshots survive account deletion. Provider callbacks and manual confirmations share one idempotent settlement; real duplicate receipts are kept, not discarded. Donor proofs and reports never settle a gift; the settlement function is the only writer of money events. No code path sends to a donor before phase 12; opening a compose link is not recorded as sent. Ambiguous sends stop for reconciliation instead of being resent. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.

## Verification

`bun run check` and `bun run test` pass on this branch after the 2026-11-22 sync with `main` (69 files, 596 tests, 3 skipped: the starter's default-username test, which does not apply once `normalize` is set). Browser checks use isolated state only (AGENTS.project.md); never the shared `.wrangler/state`. `bun run dev` creates `.dev.vars` (`predev`); running `vite` directly skips that. No provider call has run. Every implementation slice runs `bun run check` and `bun run test`, plus the runtime, browser or provider gate its phase names.

Phase 3 slice 4 was checked on 2026-11-22 with agent-browser against the ephemeral state (`vite.ephemeral.ts`, `persistState` to /tmp, seeded through the API): checkout end to end, the fragment exchange (stripped from the address), the waiting state with grouped amounts, proof upload through a DataTransfer-set file input, a plain transfer report, the proof bytes served only to the capability holder, the refused state for a bad token, the public kuitansi assertion (no donor data), and no overflow at 360. Slice 5 was checked the same way: the confirm through the API flipping the invoice page to paid, the printable kuitansi page with its client-drawn QR (data URL from esm.sh), the staff queue at 1440 and 360 with the expanded detail (items, both proofs, the logged proof bytes, the money event with actor and reference) and no overflow at 360 (see the PLAN log). Earlier slices' checks are in the PLAN log. Phase 5 was checked slice by slice the same way: slice 1 the kontak page (group create, contact create into the group, merge counts) and the `+62 813-4420-442` display format; slice 2 the compose flow end to end (wa.me opened with the right number and text, then marked sent and shown in Selesai with the actor) and the team home alerts; slice 3 the schedules card and dialog end to end and the stage editor saving a delay change; slice 4 the queue listing a pending `schedule.scan`, the UI cancel, pause and resume with their toasts, and the Unknown/Gagal tabs' empty states — each at 1440 and 360 with no overflow (see the PLAN log).

Phase 8 was checked slice by slice with agent-browser against the shared dev state (the ephemeral config is the better habit; its state was reset afterwards): slices 1–2 the four layouts and every fragment from a second local origin, the framing policy and the snippets; slice 3 the proof card, all four CTA shapes and the share row at 1440 and 360 (the proof card sits above the CTA on mobile); slice 3b the canonical, OG and JSON-LD tags on a campaign page, `sitemap.xml` and `robots.txt`; slice 4 that no third-party request leaves before consent, that accepting loads the tag and refusing survives a reload, and that invoice and receipt pages carry none; slice 5 the Keamanan page at 1440 and 360 (add, list, delete), the accent colour and "didukung oleh" line, and one real submission through the Turnstile test site key. Dev-state settings left at their defaults afterwards.
