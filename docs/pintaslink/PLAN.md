# PintasLink plan

Contract: [SPEC.md](SPEC.md). Current state: [HANDOFF.md](HANDOFF.md). Each phase ends with `bun run check`, `bun run test`, `bun run init-project --check`, an updated handoff, and something usable. Write the listed tests before the code they cover.

## Phase 0: project setup

- [x] Branch `usecase/pintaslink` from `origin/main`, its own worktree, `init-project`.
- [x] Prove that `/:code` can live beside `/login`, `/app` and `/admin`, and measure rows written per visit (SPEC 5 and 9).
- [x] Spec, plan, handoff, `AGENTS.project.md`.
- [x] Scope: personal use by one owner (SPEC 1 and 3).
- [x] Confirmed with the plan: a deleted code is never reused (SPEC 12).

## Phase 1: links and redirect

Result: create a link, share it, change its destination.

- [x] `contract.ts`: code, destination, title, tags, state; reserved words. Tests: schemes, credentials in the URL, own domain, case, length, and the reserved list against the registered routes.
- [x] Migration `pintaslink_0001_links`: links and tags.
- [x] `server.ts` and `plugin.ts`: create (collision retry), list, get, edit, delete to tombstone, resolve. Tests: the API needs a session, an unknown id is 404, a deleted code is not reusable.
- [x] Routes `/api/pintaslink/links`, `[id]`.
- [x] `routes/public/[code].tsx` with `next()`, and the 410 page. Tests: `GET` and `HEAD`, 302 and `no-store`, the starter's `/login`, `/app`, `/admin` and 404 unchanged, resolve answers while a backup holds the lock.
- [x] `settings.ts` (SPEC 10).
- [x] `/app/links` list and form, with the starter's data table, `FormSheet` and `ConfirmDialog`.
- [x] Replace the starter pages: `disabled: ['home', 'notes']`, `areas: 'combined'`, the Users entry hidden, and the plugin's `/`, `/app` and `/admin`. Do this together with the pages, not earlier.
- [x] Browser check, desktop and phone.

## Phase 2: QR codes

Result: a printable QR for each link.

- [x] Add `uqr`; pure `qr.ts` for SVG and PNG. Tests: decode the output with `jsqr` (a dev dependency, as `usecase/event` has), contrast rule, the `?q` marker.
- [x] QR style on the link (`PATCH`) with validation on the server.
- [x] `/app/qr` grid, style editor, downloads.
- [ ] Scan a printed and an on-screen code with a real Android phone and iPhone.

## Phase 3: recording visits

Result: numbers are collected correctly, before any chart exists.

- [x] `visit.ts`, pure: bot and prefetch filter, device, browser, referrer host, day in a time zone, visitor hash. Tests use real user agents, in-app browsers included.
- [x] Migration `pintaslink_0002_visits`: visits, daily, breakdown, rollup.
- [x] `pintaslinkRecordVisit` through `waitUntil`. Tests: `HEAD`, bots and prefetches not counted, a recording failure does not change the redirect, no IP or user agent in any table, and **2 rows written per visit** (`rowsWritten`).
- [x] `alarm`: rollup, watermark, deletion after 7 days. Tests: running twice, several missed days, top 50 and "Lainnya", a visit at midnight, rescheduling after a restore.
- [x] Deleting a link removes its statistics.

## Phase 4: analytics

Result: the owner sees what works.

- [x] Statistics reads that combine rolled-up and raw days. Tests: the same totals before and after a rollup, ranges.
- [x] `/api/pintaslink/stats` and `links/:id/stats`.
- [x] `/app/analytics` and `/app/links/:id` with `BarChart`, `StatCard` and `PeriodPicker`. `PERIOD_PRESETS` on `main` has no "last 7/30/90 days" and `BarChart` draws one series: solve both inside the plugin (range buttons; clicks and scans in the tooltip) unless another project needs them too, then change `main` first.
- [x] Visit counts and sort by visits in the link list; `/app` shows totals, recent links and quick create.
- [x] Load check: 1,000 links and 100,000 visits, timing the overview for 90 days.

## Phase 5: go live

- [x] MCP tools `pintaslink.*` (list, create, edit, statistics), following `src/features/notes/tools.ts`.
- [ ] Choose the short domain (the owner) and set `pintaslink.baseUrl` **before printing any QR**.
- [x] README: short setup notes for the owner.
- [x] Tag `pintaslink/v0.1.1`, listed by the web installer (`src/project/installer.json`).
- [ ] Deploy (ask first) and check what local workerd cannot show: `request.cf` city, a WhatsApp preview not being counted, a real phone scan, rows written in the dashboard.

## Later

Expiry and passwords, CSV import and export, UTM builder, QR logo, QR batches, period comparison, accounts with their own links, several short domains.

## Log

- 2026-12-26: Released `pintaslink/v0.1.3` at `9f4c27aae0` (closed signup, the menu Pengguna, and the starter's changes since v0.1.2).
- 2026-12-26: The menu Pengguna is shown (approved by the user): it is the only way to add people or to check who joined, now that signup is closed.
- 2026-12-26: Public signup closed for good: `src/project/settings.overrides.ts` hides `auth.publicSignup`, so a value saved before does not count (an account sees and changes all links). Test: `closed-signup.test.ts`. Release notes for 0.1.3 written.
- 2026-12-13: project named and created; routing and write cost proven with a temporary plugin (removed); documents written. The owner narrowed the scope to personal use, so ownership rules and the release to the installer were dropped.
- 2026-12-13: phases 1 to 4 built, and phase 5 up to the deploy. The write-cost test caught a third row per visit from `AUTOINCREMENT`; ids are now worked out by the code.
- 2026-12-13: the owner wants the app in the installer catalog after all: `installer.json` added, released as `v0.1.1` (`v0.1.0` was already out without it).
- 2026-12-13: MCP checked with the real Inspector (2.16.0) over HTTP: consent, the four tools, a conflict shown as a tool error, and a revoked connection refused. `short_url` now falls back to the MCP address, because a bare path is useless to an AI app. Claude itself is not checked yet; it needs the deployed HTTPS address.
