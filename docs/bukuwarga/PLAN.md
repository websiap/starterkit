# BukuWarga: build plan

Status: done, released as `bukuwarga/v0.1.0` (2026-12-23). The user reviewed the plan and agreed to its changes on 2026-12-23. Requirements: [`SPEC.md`](SPEC.md); screens: the mockups in [`spec-interactive.html`](spec-interactive.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Commit to `usecase/bukuwarga`; never merge it into the starter's `main`. Take starter changes with `bun run sync-main`.
- One plugin, `src/features/bukuwarga/`, with one server file per area (`houses.ts`, `dues.ts`, `payments.ts`, `cash.ts`, ...). `Db` methods, migrations, and tables start with `bukuwarga`. Access is resolved in the Durable Object.
- Code named from another branch is copied and adapted with its tests, never imported. Read it with `git show origin/usecase/<branch>:<path>`.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A step that needs a starter change (a filter, a slot) is marked "needs main first": it is made in the starter, then synced.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

The app is usable for real dues after phase 4. Phase 6 can move; phase 7 comes after phase 5, because a letter's signature image uses its file storage.

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2026-12-23).
- [x] Screens reviewed as mockups in `spec-interactive.html`; no separate prototypes for now.
- [x] Create the plugin with empty pages for `/`, `/app`, and `/admin`; in `src/project/config.ts` disable `notes` and `home`, set `areas: 'combined'`, and hide public sign-up (already off by default) in `src/project/settings.overrides.ts`.

Exit: the app opens on BukuWarga's own pages, with no starter notes or home page.

### 1. Officers, houses, residents

- [x] Roles: `staff` table, `actorOf` and a rights table in `access.ts` (from `school-payment`: `access.ts`, `staff.ts`), role names in the account menu (`roleLabel` hook), the page where the admin gives roles.
- [x] An access test driven by one table of `Db` methods and roles, which fails when a method is missing from it. Every later phase adds its rows.
- [x] `audit` table with an `area` and helper (from `school-payment` `audit.ts`), used by every later phase. Each phase adds its actions to the TC-22 test.
- [x] Houses and residents: migration with `billed_from` and `house_statuses`, methods, phone normalization, unique codes seen only by the admin and the bendahara, list with filters, form, archive, house page.
- [x] Paste import with the starter's `PasteImport`; the whole list is saved in one write.
- [x] `.xlsx` import, read only in the browser into the same preview; nothing is uploaded. No branch has a reader: unzip with `fflate` (as `installer` does), loaded only when a file is picked, and read the first sheet with `DOMParser`, in its own preview (the starter's `PasteImport` takes no text from outside) with the same server check. The optional columns for opening arrears come in phase 2.

Exit: the admin gives roles, and a list of houses comes in from a spreadsheet. Tests: TC-01, TC-02, TC-03, TC-29, the first rows of TC-22.

### 2. Dues and payments

- [x] Kinds of dues, rates, exemptions, and opening arrears (also in the import): migration, methods, settings page.
- [x] `costOf(house, type, month)` as a pure function with its own tests, then arrears and month states read in bulk for 500 houses without one query per house, kept in the Durable Object's memory by date and cleared on write.
- [x] A test fixture of 500 houses with 36 months of payments; measure the rows read by arrears, the grid, and one payment, and write the numbers in the log before building the screens.
- [x] Cash tables (`categories`, `entries`), because each payment makes an entry; the `counters` table and payment numbers (from `school-payment` `numbers.ts`).
- [x] Recording and voiding a payment in one `write(...)`, opening arrears and oldest months first, surplus ahead.
- [x] The dues grid, with one-tap payment and "Urungkan".
- [x] The payment form and the receipt at `/kuitansi/:token`, with print styles (from `school-payment` `print.tsx`).

Exit: the treasurer records, undoes, and prints payments. Tests: TC-04, TC-05, TC-06, TC-07 (without locked dates), TC-08, TC-24, TC-26, TC-27, TC-28, TC-30.

### 3. Cash book and reports

- [x] Entries: list, form, void, categories, opening balance, the negative balance warning (compare `bimbel` `cash.ts`).
- [x] Closing and reopening a month; entries, payments, and voids are refused for every date up to the last closed month; the counts are stored.
- [x] Monthly report: page, WhatsApp text, print, XLSX (from `donations` `xlsx.ts`).
- [x] History page, filtered by the areas a role may see.

Exit: a month can be reported and closed. Tests: TC-07 (locked dates), TC-09, TC-10, TC-11.

### 4. Billing and the resident link

- [x] Billing list, message template in the settings, `wa.me` links (from `school-payment` `wa.ts`), `billed_at`.
- [x] Public page `/w/:token`: cash summary, cached in the Durable Object's memory and briefly in the Worker, keyed by local date and cleared by every write that changes it; `show_cash`; replacing the token; `noindex`.
- [x] House code: session cookie, attempt limits, the house's own page with dues and receipts, a new code, "Kirim kode via WA".
- [x] Estimate the rows read for a day of 10,000 link visits and write the number in the log.
- [x] Backup and restore with the plugin's tables: a restored copy gives the same balance and arrears, and sessions and attempts are left out.

Exit: residents check the cash and their own dues from the group's link; the app is usable for real dues. Tests: TC-15, TC-16, TC-17, TC-23.

### 5. Transfer proof and photos

- [x] Private R2 bucket in `wrangler.jsonc`, upload and access-checked download routes, removal of photos nothing refers to, the note about photos the backup leaves out (`backupNote`) (from `school-payment` `files.ts` and `donations` `media.ts`).
- [x] Sending a proof from the house page: months, destination account, photo made smaller in the browser.
- [x] The treasurer's queue: approve, correct the split, reject.
- [x] Optional photo on a cash entry.

Exit: a proof sent from a phone becomes a payment. Tests: TC-12, TC-13, TC-14.

### 6. Announcements and events

- [x] Announcements: our own eight templates, greeting, edit, copy, open WhatsApp, show on the link.
- [x] Events with weekly and monthly repeats; the next five on the link.

Exit: an announcement goes from template to WhatsApp and the link. Tests: TC-18, TC-21.

### 7. Cover letters and ronda

- [x] Letters: request by a house or an officer, decision, number, print page with letterhead and signature image.
- [x] Ronda: groups, members, reminders, attendance, recap; the house's schedule on its own page.

Exit: a letter goes from request to print, and a night's attendance is recorded. Tests: TC-19, TC-20.

### 8. First run and finish

- [x] Dashboard for each role.
- [x] First-run steps for the admin: community, opening balance, first dues, houses; each can be skipped.
- [x] Check the finished pages in the browser with the 500-house fixture, and the rows the dashboard reads.
- [x] Restore a backup made with the tables of phases 5 to 7.
- [x] Browser check of every page at desktop width and 360 px, and of every print page.

Exit: a new RT reaches its first recorded payment without help. Tests: TC-22 (complete), TC-25.

### Last. Release

- [x] `src/project/installer.json` with title and description, if the app goes to the installer catalog.
- [x] Tag a release only when the user asks (`websiap-release` skill).

## Later

- QRIS or a payment gateway, AI help, posters, arisan, accounts for residents, a cash book per RT.

## Progress log

- 2026-12-23: project created; SPEC written, then approved with 14 decisions (user) (a23a6b6653); plan written (b5426d52c2).
- 2026-12-23: review of SPEC and PLAN; decisions 15 to 26 and TC-26 to TC-30 added; the 500-house check moved to phase 2 and backup to phase 4.
- 2026-12-23: Phases 0 and 1 are done: the plugin, officer roles, history, houses, residents, and both imports.
- 2026-12-23: Phase 2 is done: kinds of dues, rates, exemptions, opening arrears, payments, voids, receipts, and the grid. Measured with 500 houses and 36 months: 2,004 rows for the first arrears read, 0 for the next one and after a payment. The starter's Combobox opens without focus in its search box inside a sheet; HousePicker (app/pay.tsx) works around it.
- 2026-12-23: Phase 3 is done: cash entries, categories, opening balance, monthly report (page, WhatsApp text, print, XLSX), closing and reopening. The nine findings of the review of phase 2 are fixed. The XLSX writer is our own (app/xlsx-write.ts, on fflate) instead of the one donations loads from esm.sh. Lists of payments and entries show one month at a time to save rows.
- 2026-12-23: Phase 4 is done: billing by WhatsApp, the resident link with the cash, house codes and the house's own page, and a backup that restores to the same balance and arrears. Estimate for 10,000 link visits a day: at most about 10,000 rows for the visits (one setting per request that misses the Worker's 60-second copy), 1,300 rows for each rebuild after an officer's write (260,000 for 200 writes), and about 150 rows per opened house page (75,000 for 500 houses): under 7% of the Free Plan's 5M.
- 2026-12-23: Phase 5 is done: private photos in R2 (binding PRIVATE_FILES), transfer proofs from the house page to a payment, photos of cash entries, and the backup's note about photos. Photos nothing refers to are removed at once, or by a daily look at the days before when the Worker stopped halfway. The five small findings of the review of phases 3 and 4 are fixed.
- 2026-12-23: Phase 6 is done: announcements from eight own templates (WhatsApp, copy, link) and events with weekly and monthly repeats. The link lists the five nearest events, a repeating one once, without the person in charge.
- 2026-12-23: Phase 7 is done: cover letters (request by a house or an officer, number at approval, A4 page, signature image) and ronda (groups, reminders, attendance, recap, the house's own nights). An approved letter keeps the letterhead, name, and signature it was approved with. Groups and members with attendance are only marked removed, so the recap stays right.
- 2026-12-23: Phase 8 is done: the dashboard per role and the first-run steps. The findings of the review of phases 5 to 7 are fixed (an approved letter keeps its house and community data). With 500 houses and 36 months the dashboard reads 14 rows once arrears are in memory. Receipt, report, and letter each print on one A4 page.
- 2026-12-23: Released 0.1.0: tag `bukuwarga/v0.1.0` on 7182e5bcf8, with the installer catalog title and description.
