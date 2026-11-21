# Fundraising handoff

## Current state

Documents only, on branch `usecase/donations` (worktree `fullstack-hono-react-cf-donations`). The branch is `main` plus the donations documents and prototypes; `init-project` has not been run and no application code exists. Everything is committed and pushed to `origin/usecase/donations`.

Requirements, technical design, implementation plan and the feature inventory's dispositions are approved by the user. Approval covers documents only: implementation, deployment, service activation and production changes each need separate authorization.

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

Phase 0 of the plan. Its inventory step is done; the remaining steps write application code and wait for the user's implementation authorization: project setup (`init-project`, combined app, the WhatsApp-number login filter on `main` first), then reading `usecase/infaqlink` and `usecase/qris-bridge` before the job-core proof.

Until then, prototype work can continue. Still without a screen: the "Pengguna" and "Backup" menu entries (`href: '#'` in `prototypes/assets/shell.js`; Pengguna is the starter's users page plus the domain profile and staff assignment, Backup is the operational runbook of phase 10).

Open questions for the user:

- Export downloads expire after 7 days in the prototypes: a proposed default, not a decision.
- INVENTORY open points: a fresh export of the existing site for the missing data (blocked lists, Remit Cepat credentials, 27 newer settings keys, WordPress users and media), and the meaning of `payment_error_handling`.
- A Duitku merchant account with sandbox access is needed before phase 4.
- To confirm during phase 0 (proposed defaults in DESIGN): currency exponents (IDR 0, MYR 2), the campaign lifecycle/visibility mapping from legacy `publish_status`, and the shape of the starter login filter.

## Prototypes

Fifteen static pages in `prototypes/` in the starter's look (Tailwind v4 browser CDN with the theme of `src/ui/style.css`, shadcn class recipes, `usecase/event` patterns). Sample data is illustrative and not kept consistent across pages; once real screens exist they win and the prototypes may be retired.

- Team: home (`app-beranda`), campaign list with category management and filters (`app-kampanye`), campaign workspace with every section drawn (`app-workspace`: dashboard, report, donations, follow-up, fundraisers, story and updates, form editor, CS assignment, settings), CS follow-up tasks (`app-tugas`), contacts and groups (`app-kontak`), reports (`app-laporan`), payouts (`app-payout`), verification with the CS number-match tab (`app-verifikasi`), imports and exports (`app-impor`), settings (`app-pengaturan`).
- Member: `app-member` (own donations, fundraising and payouts, profile and verification).
- Public: listing `/` (`pub-beranda`), campaign and donate (`pub-kampanye`), invoice states (`pub-invoice`), login (`masuk`).
- Shared code in `prototypes/assets/`: `theme.js` (theme and helpers `P.*`), `shell.js` (sidebar per role; a `csOnly` entry shows only to CS), `public.js`, `forms.js` (the eight form variants, structured settings), `reports.js` (the report used by the reports page and the workspace).
- Several pages have an "Administrator / CS" switch that shows the CS view.

Last checked 2026-11-22 in Chrome at 1440×900 and 360×780 (pages changed that day; the others on 2026-11-21): no horizontal page overflow, no console errors. Remaining console notes are form-label accessibility issues, mostly on older pages. The paste preview wraps long values because the starter's `PasteImport` does (`whitespace-pre-wrap`); a fix belongs on `main`.

## Good to know

- Legacy evidence lives outside the repository: DonasiAja 2.2.5 source and a plugin SQL dump in the user's local `Resources/donasiaja/` folder (path in SPEC.md; it differs per computer). The main file is `donasiaja/donasiaja-plugins.php`; INVENTORY.md cites it as `P:<line>`. The dump has 27 of 29 plugin tables, no WordPress users/content/media and no uploads: complete exports are a cutover prerequisite.
- Source and SQL were inspected statically and the live site was browsed read-only. Gateways, sends, imports, schedules and payouts were never exercised end to end.
- Starter facts checked 2026-11-21: usernames must match `[a-z0-9_-]{3,40}` and there is no filter for the login value or its label; an administrator can set a password that forces a change at next login; `auth.passwordVerifiers` exists for legacy hashes.
- Viewing prototypes: they need internet (CDN, fonts). Serve `docs/donations/`, e.g. `python3 -m http.server 8765`, and open `/prototypes/` or `/spec-interactive.html#prototypes`. Chrome caches `assets/*.js` from that server; when re-checking, hard-reload or serve with `Cache-Control: no-store`. A `favicon.ico` 404 is expected.
- Writing prototypes: `assets/shell.js` declares the globals `ORG`, `NAV` and `USERS`, so a page script must not reuse those names. Quick logic checks with happy-dom skip `shell.js` and miss such clashes; always finish with a real browser.
- Browser tool (chrome-devtools-axi): `resize` stops at the window's 500px minimum, so use `emulate --viewport 360x780x2,mobile,touch`; `eval` takes one expression (wrap statements in an arrow function). In zsh, call it through a shell function, not a `$VAR` holding several words.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Domain CS permissions never grant administrator access or treat every member as staff. Financial snapshots survive account deletion. Provider callbacks and manual confirmations share one idempotent settlement; real duplicate receipts are kept, not discarded. No code path sends to a donor before phase 12; opening a compose link is not recorded as sent. Ambiguous sends stop for reconciliation instead of being resent. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.

## Verification

Documentation only: no build, typecheck, tests or provider calls have run on this branch. Every implementation slice runs `bun run check` and `bun run test`, plus the runtime, browser or provider gate its phase names.
