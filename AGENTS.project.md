# Project notes: bimbel

Tutoring business management (bimbel) with several branches, remade on the starter from the reference [imismaindra/SIMANLES](https://github.com/imismaindra/SIMANLES) (Laravel). One business per deployment; all branches in the singleton Durable Object.

Read in this order: [docs/bimbel/HANDOFF.md](docs/bimbel/HANDOFF.md) (where the work stands), this file, [docs/bimbel/SPEC.md](docs/bimbel/SPEC.md), [docs/bimbel/PLAN.md](docs/bimbel/PLAN.md).

## Reference product

Cached by `opensrc path imismaindra/SIMANLES`. Useful places: `app/Services/` (rules), `database/migrations/` (fields), `routes/web.php`, `README.md` (requirements KF-01 to KF-33 and test cases TC-01 to TC-15). Its license is unclear ("Academic"): **read it for behaviour only; never copy its code, views, strings, or data.** SPEC §1 lists where we deliberately differ (its unauthenticated `routes/api.php`, query-string branch selection, 4-digit QR token, racy receipt numbers).

## Domain terms

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| branch | Cabang | A location. Has a unique `code` used in invoice and receipt numbers. Never deleted, only deactivated. |
| central admin | Admin Pusat | Core role `admin`. Sees and writes every branch; owns programs and prices, branches, settings, audit. |
| branch admin | Admin Cabang | Core `member` with a `bimbel_staff` row: one branch. |
| teacher | Guru | `bimbel_teachers` row, optionally linked to a `member` account. Teaches levels at branches. |
| student | Siswa | Belongs to one branch; `grade` 0 (TK) to 12; level derived from grade. Status `aktif`/`cuti`/`keluar`; archived instead of deleted. |
| level | Jenjang | TK, SD, SMP, SMA (covers SMA/SMK). |
| quota | Kuota | Max active students per teacher (setting, 6). |
| session | Sesi / jadwal | Weekly slot: teacher, optional student, weekday, start, end. |
| receipt | Kwitansi | A received payment; number `KW/<code>/<yyyy>/<mm>/<nnnn>`; public link `/k/:token`. |
| cash entry | Kas | Income or expense of a branch; entries of payments (and registration fees) are automatic. |
| teacher attendance (`attendance`) | Presensi guru | Teachers only, by QR. Not the students' (below). |
| kiosk | Layar QR | Branch screen showing the rotating attendance QR. It has no account: it is paired once with a code a branch admin enters (SPEC §8.4). |

Terms of the payment model (SPEC §6). v0.2.1 and older said `tariff` (Tarif) and `bill` (Tagihan SPP, one per student per month); migration 0005 (phase B) drops those tables. Rows marked phase C are built and not released yet.

| Term (code) | UI (Indonesian) | Meaning |
|---|---|---|
| program | Program | What a student enrolls in; for one branch or all. |
| fee item | Komponen biaya | One fee of a program, with a plan type and a price list. |
| plan type | Jenis tagihan | `one_time` Sekali, `recurring` Berkala, `installment` Cicilan, `credit` Paket sesi, `usage` Per kedatangan. |
| enrollment | Pendaftaran program | A student in a program, with the prices copied at the start. Status `aktif`/`selesai`/`berhenti`. |
| invoice, line | Tagihan, baris tagihan | What is owed by one due date; number `INV/<code>/<yyyy>/<nnnnnn>`. |
| period key | (not shown) | What a line bills (`2026-12`, `cicil-2`); unique per enrollment fee, so nothing is billed twice. |
| payment, allocation | Pembayaran | Money received, split over invoice lines. The receipt is the payment itself. |
| discount | Diskon | Percent or fixed amount, copied onto one enrollment fee for a range of months. Not the one-off registration discount. |
| leave | Cuti | A pause of one enrollment: recurring periods whose first day falls in it are not billed. The student status `cuti` pauses all of them. |
| balance | Saldo | Money of the student held by the business, a ledger that only grows; no write may take it below 0. |
| refund | Pengembalian | Money paid out of the balance; a cash entry `keluar`. |
| credit note | Nota kredit | Lowers an issued line; what was already paid goes to the balance. |
| waiting transfer | Transfer menunggu | A payment that is recorded but not yet verified: no receipt, invoice still open (phase B). |
| transfer request | Tagihan terkirim | An open amount with its unique code, sent with the bill (phase B). |
| late fee | Denda | One separate invoice per overdue invoice, ever; off by default (phase B). |
| student attendance | Kehadiran siswa | Present, permission or absent per lesson (phase C). |
| session lot | Paket sesi | Sessions from one paid package, with their own expiry (phase C). |
| session debt | Hutang sesi | Lessons attended with no session left: always saved, paid by the next package, oldest first. Marked on the lesson (`owed`) by `recount` in `packages.ts`, the only writer; never an amount in rupiah (phase C). |

## Rules specific to this project

- **One plugin**, `src/features/bimbel/`, owning the only `alarm` hook. RPC methods start with `bimbel`, migrations with `bimbel_`, tables with `bimbel_`.
- **Access is resolved in the Durable Object** from the user id on every call (`actorOf`); the browser's session hint only hides menu entries. Another branch's record answers 404; a teacher calling finance routes gets 403.
- **Money is an integer number of rupiah.** No floats, no decimals.
- **Rules that read then write run in one `write(...)`**: quota, schedule conflicts, invoice generation, receipt counter, scan state.
- **No server-sent messages.** WhatsApp goes through `wa.me` links opened by staff.
- **QR tokens are derived, not stored** (HMAC of the branch secret and the time window); the secret never reaches the browser.
- **Browser packages for the QR scanner and generator load lazily** with a pinned version; they are not in the Worker bundle.
- **Language exception:** `docs/bimbel/spec-interactive.html` and `docs/bimbel/prototypes/` are in Indonesian, for Indonesian-speaking stakeholders (code comments stay English). They are not the source of truth: SPEC.md and PLAN.md win.
- **Handoff:** at the end of every session, or when work stops mid-step, rewrite `docs/bimbel/HANDOFF.md` (replace, do not append) in the same commit as the work.
- **Hidden settings.** `bimbel.weekdays`, `bimbel.autoBilling`, `bimbel.billingDay` and every phase B option (verification, account, balance) are `hidden`: the starter's settings API answers 422 for them. Only `PUT /api/bimbel/lesson-days`, `/billing` and `/payment-rules` write them, through `saveSetting` in `defaults.ts` (the first refuses to turn off a day with sessions, the second reschedules the alarm).
- **Kiosk routes are public.** `GET /api/kiosk/state` and `POST /api/kiosk/pair` (`access = 'public'`) are the only API routes without a session; the `bimbel_kiosk` cookie opens nothing else. A test keeps that list exact.
- **Dev tip.** A new component file with new Tailwind classes needs a dev-server restart before the classes exist; stop the server by its PID, not `pkill`.
- **Seed.** `bun run seed -- --url <worker>` fills an empty database through the HTTP API (data in `src/features/bimbel/seed.ts`); it refuses when a branch exists.
- **Back closes dialogs.** `app/dialog-back.ts` (installed in `client.ts` `start`) makes the browser's Back button close an open dialog or sheet instead of leaving the page. It watches for Radix dialogs; a drawer driven by `?view=` is left alone. New dialogs need nothing.
- **Phone navigation.** The starter's `mobileNav` (in `src/project/config.ts`) draws the bottom bar: one button per listed path the user sees, then `Lainnya`, a drag-to-close drawer. The list holds the teacher's four pages first, then the admins' four; a user sees only the ones their role shows. A new page that should be a button goes in `primary` there, in `client.ts` for its entry.
