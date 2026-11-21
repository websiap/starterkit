# Fundraising handoff

## Current state

Documents only, on branch `usecase/donations` (worktree `fullstack-hono-react-cf-donations`). The branch is `main` plus the donations documents; `init-project` has not been run and no application code exists. Everything is pushed to `origin/usecase/donations`.

Requirements, technical design and implementation plan are approved by the user. Approval covers documents only: implementation, deployment, service activation and production changes each need separate authorization.

2026-11-21 decision: no automated donor messaging in the release. No email and no Wanotif; donor messages are CS compose tasks (`wa.me` links marked sent by hand), team alerts are in-app only (no Telegram), login is by WhatsApp number, password reset goes through CS and an administrator. Resend, Wanotif and Telegram are optional phase 12, outside the release gate. DESIGN, PLAN, SPEC, the project notes and `spec-interactive.html` reflect this; where they disagree, the markdown wins.

2026-11-22 decisions: payments in the release are manual transfer and Duitku only (QRIS and POP, modelled on `usecase/event`); Flip, iPaymu, Tripay, Midtrans, Remit Cepat and Moota are optional phase 13. Regions use the `wilayah.id` API, the UI is Indonesian only, no certificate at first, no `/en` `/id` prefixes. Migration of the one existing DonasiAja site stays in scope.

The feature inventory is rebuilt in [INVENTORY.md](INVENTORY.md) and its dispositions are approved by the user (2026-11-22).

Reading order:

1. This file
2. [Project notes](../../AGENTS.project.md): domain terms and project rules
3. [Requirements](SPEC.md)
4. [Technical design](DESIGN.md)
5. [Implementation plan and phase checklist](PLAN.md): step status lives there
6. [Feature inventory](INVENTORY.md): every DonasiAja feature with evidence, disposition and phase
7. [Interactive spec](spec-interactive.html): visual companion (diagrams, state machines, permission matrix) that embeds the UI prototypes. A presentation aid only — the markdown documents remain the source of truth.
8. [UI prototypes](prototypes/index.html): static pages in the starter's look (Tailwind v4 browser CDN with the theme of `src/ui/style.css`, shadcn class recipes, `usecase/event` workspace and public-page patterns). Fourteen pages (settings and workspace show only manual transfer and Duitku; other gateways appear as "Fase 13 · belum tersedia"): team home, campaign list and workspace, CS follow-up tasks, contacts and groups (`app-kontak.html`), payouts, reports (`app-laporan.html`), imports and exports (`app-impor.html`), settings, member area, public listing `/` (`pub-beranda.html`), campaign and donate, invoice states, login. Shared code in `prototypes/assets/` (`theme.js`, `shell.js`, `public.js`, `forms.js` with the eight form variants, `reports.js` with the report shared by the reports page and the workspace). Sample data is illustrative and not kept consistent across pages. Pre-implementation reference: once real screens exist, they win and the prototypes may be retired.

## Next

Phase 0 of the plan. The inventory step is done. The remaining phase 0 steps write application code and need the user's implementation authorization: project setup, then reading `usecase/infaqlink` and `usecase/qris-bridge` (alarm scheduling, webhooks, encrypted provider settings) before the job-core proof.

The campaign workspace's "Pengaturan" section (`prototypes/app-workspace.html#pengaturan`, its own "Kampanye" nav group) was drawn 2026-11-22: basics (title, slug, category, location), target and deadline (no-target, no-deadline, stop at target, show progress; currency locked once donations exist), per-campaign payment methods (bank accounts, unique code, Duitku QRIS/POP) and status/visibility (draft, review, published; listed). The workspace's "Formulir donasi" section was redesigned the same day at the user's request: the eight types as cards with icon and description; per-type editors with add/remove/reorder rows and Rupiah inputs instead of comma-separated text (`assets/forms.js` now holds structured settings); donor fields with salutation, anonymous label, extra fields and an opt-in total formula ("Hitung total bayar dari isian donatur": insertable names, the formula spelled out with the preview's numbers, parsed and never eval'd); form texts; a sticky preview. Both sections were checked without a browser: HTML balance, script syntax, and a happy-dom run of the editor and of the public donate page (every type mounts, edits and the formula update the preview). Also drawn 2026-11-22: the reports page and the workspace "Laporan" section (one shared report: period/campaign/CS/fundraiser/status filters, per-currency totals, daily chart, time to pay, payment methods, devices, UTM, per campaign/CS/fundraiser tables, export dialog; a CS view), and the imports and exports page (imports by paste only, user decision 2026-11-22, following the starter's `PasteImport`: paste, match columns, per-cell check, all-or-nothing save of at most 1,000 rows; the DonasiAja 13-column donation and 3-column contact headers are recognised as aliases; history with expiring private XLSX export downloads). The 7-day download expiry is a proposed default, not a decision. Checked with happy-dom like the form editor, including a pasted legacy-format sample with duplicate, empty, decimal and bad-number rows. Also drawn 2026-11-22: contacts and groups (`app-kontak.html`): group list with create/rename/delete (deleting a group keeps its contacts), members table with search and opt-out filter, contact sheet (salutation, normalized number, groups, opt-out, donations matched by number; an existing number joins the group instead of duplicating), group schedules that create CS tasks and skip opted-out contacts, a CS view, and "Tempel dari spreadsheet" opening the import page on the contacts tab with the group chosen. Checked with happy-dom. The workspace's "Cerita & kabar" and "Penggalang" sections are drawn too (story editor with cover and updates; per-campaign fundraising settings, fundraiser funnel table and per-fundraiser commission override); every workspace section now has a screen. Category management is in the campaign list (`app-kampanye.html`, "Kelola kategori"), with working Status/Kategori filters; category names are the same on every prototype page. The browser check at 1440px and 360px is still to do for all of these.

Open points in INVENTORY.md: a fresh export of the existing site for the missing data (blocked lists, Remit Cepat credentials, 27 newer settings keys, WordPress users and media), and the meaning of `payment_error_handling`. A Duitku merchant account with sandbox access is needed before phase 4.

Decisions to confirm during phase 0, recorded as proposed defaults in the design: currency exponents (IDR 0, MYR 2), the campaign lifecycle/visibility split mapped from legacy `publish_status`, and the shape of the starter filter for WhatsApp-number login (normalize the typed value, relabel the field), which is a change on `main` first.

All review points of 2026-11-21 are applied (see the PLAN log); the Indonesian interactive spec and prototypes are a recorded exception in `AGENTS.project.md`.

## Good to know

- Legacy evidence lives outside the repository: DonasiAja 2.2.5 source and a plugin SQL dump in the user's local `Resources/donasiaja/` folder (path in SPEC.md; it differs per computer). The dump has 27 of 29 plugin tables, no WordPress users/content/media and no uploads: complete exports are a cutover prerequisite.
- The detailed discovery notes of the first session were session-local and are gone. Rederive details from the legacy source; do not rely on them.
- Source and SQL were inspected statically and the live site was browsed read-only. Gateways, sends, imports, schedules and payouts were never exercised end to end. `usecase/event` was read as an interaction reference only.
- Starter facts checked 2026-11-21: usernames must match `[a-z0-9_-]{3,40}` and there is no filter for the login value or its label; an administrator can set a password that forces a change at next login; `auth.passwordVerifiers` exists for legacy hashes.
- Prototypes need internet (CDN, fonts). View them through a local server, e.g. `python3 -m http.server 8765` in `docs/donations/`, then `/spec-interactive.html#prototypes` or `/prototypes/`. Checked 2026-11-21 in Chrome at 1440px and 360px, every page and all four listing styles: no console errors (only a `favicon.ico` 404 from the local server), no horizontal overflow; the task, donate and mark-paid flows work. Opening the files directly without a server was not tried.
- Never commit donor records, source dumps, password hashes, credentials or private documents.

## Key implementation constraints

Domain CS permissions never grant administrator access or treat every member as staff. Financial snapshots survive account deletion. Provider callbacks and manual confirmations share one idempotent settlement; real duplicate receipts are kept, not discarded. No code path sends to a donor before phase 12; opening a compose link is not recorded as sent. Ambiguous sends stop for reconciliation instead of being resent. SQL backup does not cover R2 or external effects already sent; a restore starts with dispatch disabled by a flag outside the restored SQL.

## Verification

Documentation only: no build, typecheck, tests or provider calls have run on this branch. Every implementation slice runs `bun run check` and `bun run test`, plus the runtime, browser or provider gate its phase names.
