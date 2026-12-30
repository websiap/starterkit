# Armada: build plan

Status: phases 1 to 7 built; next is the release, when the user asks (2026-12-25). Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- Commit to `usecase/armada`; never merge it into the starter's `main`. Take starter changes with `bun run sync-upstream`.
- One plugin, `src/features/armada/`; `Db` methods start with `armada`, migrations and tables with `armada_`. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`. A method that checks and writes a booking does both in one `transactionSync`, with no `await` in between.
- Each step ends with `bun run check`, `bun run test`, and, when it has a screen, a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- Code taken from another branch (SPEC 15) is copied with its tests, never imported.
- No step needs a starter change. One that turns out to need it stops the work: ask first.
- Rewrite `HANDOFF.md` at the end of every session.

## Files of the plugin

- `contract.ts`: types, limits, input checks with their messages; `status.ts`: the shown status and who may do what (both pure, shared with the browser).
- `time.ts`: office-zone days and instants (pure). `schedule.ts`: the days of the calendar's views (pure). `phone.ts`: the login's digits (pure).
- `overlap.ts`: the one collision fragment. `cars.ts`, `bookings.ts`, `calendar.ts` (with the home figures), `report.ts`, `notifications.ts`, `people.ts` (roles and names): rules and SQL, inside the Durable Object.
- `plugin.ts`: migrations, RPC entries, the `afterWrite` hook. `settings.ts`, `client.ts`, `routes/`, `app/`, `admin/`.

## Phases

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user, its open questions answered (2026-12-25).
- [x] Prototypes skipped by the user's choice (2026-12-25).

Exit: SPEC approved.

### 1. Foundation: accounts, time zone, cars

- [x] `src/project/config.ts`: `disabled: ['home', 'notes', 'mcp']`, `areas: 'combined'`, `mobileNav`, `roleLabels`, `username`, `passwordMinLength: 8`, `sessionDays: 30`, `siteLink: false`; `settings.overrides.ts` hides `auth.publicSignup`. Phone login from `usecase/donations`.
- [x] Plugin with `armada.timezone`, `time.ts` from `usecase/bimbel`, and the test clock (`travel`); `/`, `/admin`, and a first `/app`.
- [x] Migration `armada_0001_core`: the four tables of SPEC 3 with their indexes. Cars: `Db` methods, routes, tests.
- [x] `/admin/mobil`: list, side sheet, delete.

Exit: an admin adds an employee and cars; the employee signs in with a phone number. Tests: TC-01, TC-03.

### 2. Booking a car

- [x] The shown status, in TypeScript and as SQL, tested against each other; `overlap.ts`; `armadaFreeCars`.
- [x] `armadaCreateBooking` with every condition of SPEC 6 and the first history line; own list and detail; cancelling by the booker; deleting a car, now that bookings can refuse it.
- [x] `/app/pesan`: three steps, duration buttons, the way back after a collision, "Pesan Ulang".
- [x] `/app/pesanan` with tabs, and the detail page with history.

Exit: an employee books a free car, sees it waiting, and cancels it; a second booking of the same time is refused. Tests: TC-04, TC-05, TC-06, TC-07, TC-08, TC-10, TC-11, TC-12, TC-13, TC-23.

### 3. Approval and the rest of a booking's life

- [x] Approve, reject, cancel with a reason, reopen; the full table of who may do what.
- [x] Finishing early, and changing a booking.
- [x] Switching off: the warning on a car, the `afterWrite` hook for an account.
- [x] `/admin/pesanan`: the queue, search, and filters; admin actions on the detail page.

Exit: the whole path from request to finished works with two accounts, and an early finish frees the car. Tests: TC-02, TC-09, TC-14, TC-15, TC-16, TC-17, TC-18, TC-19, TC-20, TC-21, TC-22.

### 4. Calendar and home

- [x] `armadaCalendar` with its narrow answer; month, week, and list from `usecase/ruangtim`, by office-zone day; filter by car.
- [x] `/app`: own bookings, the admin's waiting number, figures, two charts, the one-minute memory.

Exit: every employee sees who has which car and when, without destinations. Tests: TC-24, TC-25, TC-26.

### 5. Notifications

- [x] Writing them in the transaction of each change; list, read, read all, newest 100 (approach of `usecase/urunjawab`).
- [x] The bell in the top bar.

Exit: an admin learns of a new request and the booker of the answer. Tests: TC-27.

### 6. Usage report

- [x] `armadaReport`: minutes per car, clipped to the month in the office zone; `/admin/laporan` with "Salin".
- [x] CSV with `usecase/absensi`'s cells.

Exit: an admin picks a month, reads the hours per car, and downloads the bookings behind them. Tests: TC-28, TC-29, TC-30.

### 7. Ready for use

- [x] Browser checks with two accounts, on a phone width, and on a device in another time zone.
- [ ] The app installed on a real phone (needs the user: a phone and a deployed Worker).
- [x] A test run with the system clock between 00.00 and 07.00 WIB (or the clock held there) passes.
- [x] `README.md`: an Armada section (setup, time zone first, accounts, daily use); `PASANG.md`, the guide for the office's admin; `src/project/installer.json` with title and description.

Exit: a new office can install, set up, and use it without help. Tests: TC-31, TC-32.

### Last. Release

- [ ] Tag a release only when the user asks (`websiap-release` skill).

## Later

Email and reminders, car photos, drivers, a log of real kilometres, maintenance (user, 2026-12-25). Changing an account's phone number (needs the starter first). Noticing a car that came back late.

## Progress log

- 2026-12-25: project created (159db7bcc).
- 2026-12-25: the earlier app studied; six questions answered and the time zone setting added (user). SPEC and this plan written (f9202bd67).
- 2026-12-25: SPEC approved with its proposals as decisions; no prototypes (user).
- 2026-12-25: phase 1 built. The starter's "Pengguna" page writes "Member", not the project's "Pegawai": its text is fixed there (reported, not worked around).
- 2026-12-25: a plate is unique without its spaces (review of phase 1): `armada_0002_plate_unspaced`. Phase 2 built.
- 2026-12-25: phase 3 built. Proved: the plugin's `afterWrite` runs after the starter's `updateUser`, in the same call (TC-22, through the API); that the hook runs inside the write lock is the starter's own test (`tests/plugins.test.ts`).
- 2026-12-25: phase 4 built. The home page's two charts are the plugin's own bars: names on the axis of the starter's `BarChart` overlap at 360 px.
- 2026-12-25: phase 5 built.
- 2026-12-25: phase 6 built. The CSV has whole minutes next to the hours, so that its sum matches the table exactly (chosen while the user was away).
- 2026-12-25: phase 7 built, except the check on a real phone. TC-31 found that links between `/app` and `/admin` pages ended on the error page (two bundles; phase 3's checks opened those pages by address): every link of the plugin is now an `AreaLink`. Chosen while the user was away: the catalog's title and description, and that the guide installs through websiap.my.id.
- 2026-12-25: the admins' daily pages moved from `/admin` to `/app` (`semua-pesanan`, `mobil`, `pengguna`, `laporan`), and the sidebar grouped into Menu, Pengelolaan, and Sistem (user). The paths in the phases above are the old ones.
- 2026-12-25: v0.1.0 released (tag `armada/v0.1.0`, 5e8c155d0).
- 2026-12-30: four faults of 0.1.0 fixed for 0.1.1: Google login could lock everybody out (now off for good), the users page has the phone numbers and finds them, an admin on somebody else's booking has "Semua Pesanan" highlighted, and names in the calendar's month are whole.
- 2026-12-30: v0.1.1 released (tag `armada/v0.1.1`, a45bbf6e1).
