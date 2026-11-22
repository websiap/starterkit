# Fundraising handoff

## Current state

Branch `usecase/donations` (worktree `fullstack-hono-react-cf-donations`): documents, prototypes and the first phase 0 code. Everything is committed and pushed to `origin/usecase/donations`.

Requirements, technical design, implementation plan and the feature inventory's dispositions are approved by the user. On 2026-11-22 the user authorized implementing phase 0, including the starter change on `main`. Deployment, service activation, spending and production changes each still need separate authorization.

Done in phase 0 (details in the PLAN log):

- `main` gained `ProjectConfig.username` (`label`, `hint`, `inputMode`, `normalize`; commits `997628b`, `11cf78d`, pushed, `check-branches` green on all 13 branches) and the branch is synced to it.
- Project setup: `init-project donasi` (Worker `donasi`, class `DonasiDb`, app "Donasi"), combined areas, `home`/`notes` disabled, login by WhatsApp number (`src/features/donations/whatsapp.ts`), R2 bindings `PUBLIC_FILES`/`PRIVATE_FILES`, `vars` `DONATIONS_EFFECTS_ENABLED="false"` (typed in `src/project/env.d.ts`), plugin `donations` with placeholder `/`, `/app`, `/admin`.
- Alarm proof (`src/features/donations/alarm-proof.test.ts`): SQL and an unawaited `setAlarm` in one `transactionSync` are atomic; pattern chosen in DESIGN §5.
- Durable job core (`jobs.ts`, `job-kinds.ts`, `schema.ts` migration `donations_0001_jobs`, `alarm` hook, `jobs.test.ts`): dedupe, re-arm from SQL, fair batches, leases, backoff, `unknown`/`failed`, dispatch fence. No job kind is registered yet.
- Money proof (`money.ts`, `money.test.ts`): bigint stored units, decimal strings over HTTP, `STRICT` INTEGER columns bound as text and read with `CAST(... AS TEXT)`.
- Sanitizer (`sanitize.ts`: `HTMLRewriter` as tokenizer, own output) and browser XLSX writer (`xlsx.ts`, `write-excel-file` 4.1.1 by dynamic import), each with its proof.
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

Phase 0 is done. Phase 1 is done except two slice-1 leftovers that wait on later prerequisites: the profile photo (needs the phase 2 asset store) and an audit row for bank changes (the audit table comes with the financial phases). The `wilayah.id` regions closed on 2026-11-22 (see the PLAN log): a cached Worker proxy under `/api/wilayah/*` and an optional structured address (code and name per level) on the profile.

Phase 2 (campaign workspace) is complete (2026-11-22, commit `031f241`). Done: its first slice — campaign basics (categories with order/private/move-on-delete, the admin campaign list with facets, create/clone, the workspace basics form and lifecycle draft → review → published → archived with slug aliases, and the public `/k/<slug>` page; details in the PLAN log, migration `donations_0007_campaigns`) — plus, on 2026-11-22, the story-and-updates and weighted-CS-assignment slice (migration `donations_0008_story_cs`: sanitized story with preview, updates with back-datable display dates, per-campaign weighted CS team with `pickAssignee`; details in the PLAN log) and the prototype alignment of slice 1's surfaces (the list, category sheet, create dialog and public page now follow `app-kampanye.html` and `pub-kampanye.html`; the prototypes are the UI reference, markdown wins on conflicts). The workspace section navigation now follows `app-workspace.html`'s structure: a left sidebar with grouped sections (only the built ones listed — Cerita & kabar, Formulir donasi, Penugasan CS, Pengaturan; the other groups wait for their sections), a mobile select, and the active section taken from the URL (`/admin/kampanye/:id/:section`, new `[section]` route; the bare id shows Pengaturan, the former Dasar tab). The Pengaturan section is the prototype's three cards with the status radios replacing the header's lifecycle buttons. The native workspace header, the constrained rich-text editor and the per-campaign page options (INVENTORY 2.25) are done (migration `donations_0009_page_options`), as are the staged immutable R2 asset store with attach/claim lifecycle and the public media route (migration `donations_0010_asset_lifecycle`), and the donation form editor over a versioned allowlisted config with the eight variants, donor fields and the parsed total formula (migration `donations_0011_form`; details in the PLAN log). The public surfaces' frame is in place: the listing at `/` (published, listed, public-category campaigns with search, category tabs and load-more as URL parameters, a zakat card linking to a zakat campaign) and the campaign page's zero-state progress card with the permanent Donatur and Doa sections showing their empty states. What waits for phase 3 (donations): the donation box, the donor and prayer lists with anonymity, moderation and reaction limits, the recent-donations section, the mobile CTA, and the draft preview. The form editor over the versioned allowlisted config (the eight variants, donor fields, the parsed total formula) is checked under phase 3, where its checkout lands.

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
- Browser tool (chrome-devtools-axi): `resize` stops at the window's 500px minimum, so use `emulate --viewport 360x780x2,mobile,touch`; `eval` takes one expression (wrap statements in an arrow function). In zsh, call it through a shell function, not a `$VAR` holding several words.
- `HTMLRewriter` exists in the Worker and the Durable Object, not in the browser; `write-excel-file` needs the browser (fflate's Web Worker) for large files.
- chrome-devtools-axi `screenshot` started failing with BROWSER_ERROR after an `emulate` call on 2026-11-22 (also after resetting the viewport); accessibility snapshots and `eval` kept working.
- chrome-devtools-axi `upload` fails ("expected array" for `filePaths`); set a file input through `eval` with a `DataTransfer` and a `change` event instead.
- Job tests: the object's real alarm (with `JOB_KINDS`) fires during a test when work is due now, so tests enqueue in the future and call `runJobs` with a clock an hour ahead. `setAlarm` with a time <= 0 rejects; unawaited, that rejection is silent.
- A plugin's `alarm` hook runs outside the backup lock and takes it per step with `ctx.write(...)`; `init`, `fetch` and WebSocket hooks may not write.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Domain CS permissions never grant administrator access or treat every member as staff. Financial snapshots survive account deletion. Provider callbacks and manual confirmations share one idempotent settlement; real duplicate receipts are kept, not discarded. No code path sends to a donor before phase 12; opening a compose link is not recorded as sent. Ambiguous sends stop for reconciliation instead of being resent. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.

## Verification

`bun run check` and `bun run test` pass on this branch (55 files, 493 tests, 1 skipped: the starter's default-username test, which does not apply once `normalize` is set). Checked in Chrome on 2026-11-22 against `vite --port 5191` (5173 was taken by another project): first admin created from `0812-3456 7890`, login with `+62 812 3456 7890`, users page, add-user dialog with the hint, login intro and error text. Slice 4 was checked on 2026-11-22 with ego-browser against an isolated dev state (`persistState` to a temp directory, config file deleted after): the verify flow end to end, the change-number dialog, and the reset flow including the fixes it found (see the PLAN log). The phase 2 campaign slice was checked on 2026-11-22 with chrome-devtools-axi against the long-lived local dev state (an admin session already existed): category sheet, create, basics save, the full lifecycle, the public page at both widths, duplication, draft deletion and a 404 slug (see the PLAN log). The prototype-alignment and story/updates/CS slice was checked on 2026-11-22 with chrome-devtools-axi against a fresh local dev state (the old dev DO state was deleted after its admin password was lost; reseeded through the API — see the PLAN log): the aligned list and badges, the category sheet's inline flows, the create dialog's copy select end to end, the Cerita & kabar tabs with the kabar write/list/delete flow, the CS table and Ubah dialog, and the public page at 1440×900 and 360×780. The workspace sidebar restructure was checked on 2026-11-22 with chrome-devtools-axi in an isolated browser session against an isolated dev state (temporary vite config with `persistState` to /tmp, seeded through the API with the standard accounts, config deleted after; the shared `.wrangler/state` untouched): section navigation with URL state, the Pengaturan save with a draft→review→published radio transition, deep links, and the mobile select at 360×780. The workspace slice (native header, constrained rich-text editor, page options) was checked on 2026-11-22 the same way: the header's badges and meta line, the kabar and story editors (bold, refused `javascript:` link, https link stored, heading and video inserted with the sanitizer's sandboxed iframe stored), the Tampilan halaman card overriding and clearing, the public page's tab switching and readmore expander, and no overflow at 360×780. The asset store slice was checked on 2026-11-22 the same way: the Sampul card with a replaced cover, the story toolbar's Gambar button, the public page's banner and inline story image (both decoded), the member's Foto profil card, and no overflow at 360×780 (see the PLAN log). The form editor slice was checked on 2026-11-22 the same way: the Formulir donasi section at its URL with the version badge, the type switch to the zakat calculator (kind tabs, nisab breakdown), the formula end to end (field added, name inserted, sample answer feeding the total-bayar row), the save storing version 2 with the toast, and no overflow at 360×780 (see the PLAN log). The public-surfaces frame was checked on 2026-11-22 the same way: the listing with its cards, category pill and zakat card, the category filter, the campaign page's tabs switching to the empty Doa panel, and no overflow at 360×780 on both pages (see the PLAN log). Browser checks use isolated state only (AGENTS.project.md); never the shared `.wrangler/state`. `bun run dev` creates `.dev.vars` (`predev`); running `vite` directly skips that. No provider call has run. Every implementation slice runs `bun run check` and `bun run test`, plus the runtime, browser or provider gate its phase names.
