# BukuWarga: build plan

Status: phase 0, step 4 (2026-12-23). The plan waits for the user's approval. Requirements: [`SPEC.md`](SPEC.md); screens: the mockups in [`spec-interactive.html`](spec-interactive.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Commit to `usecase/bukuwarga`; never merge it into the starter's `main`. Take starter changes with `bun run sync-main`.
- One plugin, `src/features/bukuwarga/`, with one server file per area (`houses.ts`, `dues.ts`, `payments.ts`, `cash.ts`, ...). `Db` methods, migrations, and tables start with `bukuwarga`. Access is resolved in the Durable Object.
- Code named from another branch is copied and adapted with its tests, never imported. Read it with `git show origin/usecase/<branch>:<path>`.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A step that needs a starter change (a filter, a slot) is marked "needs main first": it is made in the starter, then synced.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

The app is usable for real dues after phase 4. Phases 5 to 7 can change order.

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2026-12-23).
- [x] Screens reviewed as mockups in `spec-interactive.html`; no separate prototypes for now.
- [ ] Create the plugin with empty pages for `/`, `/app`, and `/admin`; in `src/project/config.ts` disable `notes` and `home`, set `areas: 'combined'`, and turn public sign-up off in `src/project/settings.overrides.ts`.

Exit: the app opens on BukuWarga's own pages, with no starter notes or home page.

### 1. Officers, houses, residents

- [ ] Roles: `staff` table, `actorOf` and a rights table in `access.ts` (from `school-payment`: `access.ts`, `staff.ts`), role names in the account menu (`roleLabel` hook), the page where the admin gives roles.
- [ ] An access test driven by one table of `Db` methods and roles, which fails when a method is missing from it. Every later phase adds its rows.
- [ ] `audit` table and helper (from `school-payment` `audit.ts`), used by every later phase.
- [ ] Houses and residents: migration, methods, phone normalization, unique codes, list with filters, form, archive, house page.
- [ ] Paste import with the starter's `PasteImport`; the whole list is saved in one write.
- [ ] `.xlsx` import, read in the browser into the same preview. No branch has a reader: use `fflate` (as `installer` does) and read the first sheet only.

Exit: the admin gives roles, and a list of houses comes in from a spreadsheet. Tests: TC-01, TC-02, TC-03.

### 2. Dues and payments

- [ ] Kinds of dues, rates, and exemptions: migration, methods, settings page.
- [ ] `costOf(house, type, month)` as a pure function with its own tests, then arrears and month states read in bulk for 500 houses without one query per house.
- [ ] Cash tables (`categories`, `entries`), because each payment makes an entry; the `counters` table and payment numbers (from `school-payment` `numbers.ts`).
- [ ] Recording and voiding a payment in one `write(...)`, oldest months first, surplus ahead.
- [ ] The dues grid, with one-tap payment and "Urungkan".
- [ ] The payment form and the receipt at `/kuitansi/:token`, with print styles (from `school-payment` `print.tsx`).

Exit: the treasurer records, undoes, and prints payments. Tests: TC-04, TC-05, TC-06, TC-08, TC-24.

### 3. Cash book and reports

- [ ] Entries: list, form, void, categories, opening balance, the negative balance warning (compare `bimbel` `cash.ts`).
- [ ] Closing and reopening a month; entries and payments in a closed month are refused.
- [ ] Monthly report: page, WhatsApp text, print, XLSX (from `donations` `xlsx.ts`).
- [ ] History page.

Exit: a month can be reported and closed. Tests: TC-07, TC-09, TC-10, TC-11.

### 4. Billing and the resident link

- [ ] Billing list, message template in the settings, `wa.me` links (from `school-payment` `wa.ts`), `billed_at`.
- [ ] Public page `/w/:token`: cash summary, cached in the Durable Object's memory and briefly in the Worker, cleared by every write that changes it; `show_cash`; replacing the token; `noindex`.
- [ ] House code: session cookie, attempt limits, the house's own page with dues and receipts, a new code.
- [ ] Estimate the rows read for a day of 10,000 link visits and write the number in the log.

Exit: residents check the cash and their own dues from the group's link; the app is usable for real dues. Tests: TC-15, TC-16, TC-17, TC-23.

### 5. Transfer proof and photos

- [ ] Private R2 bucket in `wrangler.jsonc`, upload and access-checked download routes, removal of photos nothing refers to (from `school-payment` `files.ts` and `donations` `media.ts`).
- [ ] Sending a proof from the house page: months, destination account, photo made smaller in the browser.
- [ ] The treasurer's queue: approve, correct the split, reject.
- [ ] Optional photo on a cash entry.

Exit: a proof sent from a phone becomes a payment. Tests: TC-12, TC-13, TC-14.

### 6. Announcements and events

- [ ] Announcements: our own eight templates, greeting, edit, copy, open WhatsApp, show on the link.
- [ ] Events with weekly and monthly repeats; the next five on the link.

Exit: an announcement goes from template to WhatsApp and the link. Tests: TC-18, TC-21.

### 7. Cover letters and ronda

- [ ] Letters: request by a house or an officer, decision, number, print page with letterhead and signature image.
- [ ] Ronda: groups, members, reminders, attendance, recap; the house's schedule on its own page.

Exit: a letter goes from request to print, and a night's attendance is recorded. Tests: TC-19, TC-20.

### 8. First run and finish

- [ ] Dashboard for each role.
- [ ] First-run steps for the admin: community, opening balance, first dues, houses; each can be skipped.
- [ ] Check the pages with 500 houses and three years of payments: grid, arrears, report, and link.
- [ ] Backup and restore with the plugin's tables, and the note about photos the file leaves out (`backupNote`).
- [ ] Browser check of every page at desktop width and 360 px, and of every print page.

Exit: a new RT reaches its first recorded payment without help. Tests: TC-22, TC-25.

### Last. Release

- [ ] `src/project/installer.json` with title and description, if the app goes to the installer catalog.
- [ ] Tag a release only when the user asks (`websiap-release` skill).

## Later

- QRIS or a payment gateway, AI help, posters, arisan, accounts for residents, a cash book per RT.

## Progress log

- 2026-12-23: project created; SPEC written, then approved with 14 decisions (user) (a23a6b6653); plan written.
