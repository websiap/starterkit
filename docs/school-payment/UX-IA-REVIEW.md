# School payment: review of domain and navigation (IA)

Status: decisions from the user on 2026-12-04 recorded in §8; navigation changes implemented in `src/project/config.ts` (groups, order, hidden Tabungan, MCP disabled) and the label "Rekap kas harian" in `Reports.tsx`; not yet checked in a browser. Based on the sidebar in the admin view (screenshot), `docs/school-payment/SPEC.md`, and the code in `src/features/schoolpay/client.ts` and `src/features/schoolpay/app/`.

## 1. Purpose and scope

Review how the admin (Bendahara) and cashier (Kasir) move through the school payment app, and propose navigation changes. Covers the sidebar, the grouping of pages, and the main tasks. Out of scope: visual style, and the guardian portal (its menu is short and not the source of the confusion).

## 2. Model summary (domain)

The concepts behind the menu, from the spec:

| Concept | What it is | Where users meet it today |
|---|---|---|
| Tahun ajaran, kelas | Setup per year | Data sekolah |
| Jenis pembayaran | A payment type with a tariff (monthly or one-time) | Jenis pembayaran (invoices are generated here) |
| Tagihan (invoice, invoice lines per month) | What a student owes | Siswa & tagihan (per student) |
| Beasiswa | Reduces a line's tariff for months | Beasiswa |
| Transaksi (kuitansi) | A payment that settles several lines | Kasir (create), Transaksi (list), Kuitansi (print) |
| Lebih bayar | A line paid above its tariff; can be moved, refunded, or put in savings | Kasir cart (admin only), shown on the student |
| Tabungan | Student savings ledger: deposit, withdrawal | Tabungan, Siswa detail, Kasir (method "Tabungan"), Laporan |
| Transfer (request) | Guardian's transfer with proof, waiting for staff | Transfer saya (guardian), Verifikasi transfer (staff) |
| Setoran kasir | Cash a cashier hands over at the end of the day | Laporan tab "Setoran kasir" |

Key business facts that matter for navigation:

- The same student is the main object: their invoices, payments, savings, scholarships, and guardian all hang from one student. Users think "Budi", not "tagihan #123".
- Money moves in three flows: tuition (Kasir), savings (Tabungan), transfer (Verifikasi). They end up in the same Transaksi list.
- Setup (types, scholarships, years) happens once a year; the daily work is Kasir, Verifikasi, and looking up a student.

## 3. Findings: why the menu feels confusing

Ranked by impact on users.

1. **Daily work and yearly setup have the same weight.** Kasir (used all day) sits between Verifikasi and Transaksi, next to Jenis pembayaran and Beasiswa (used a few times a year). The menu shows 10 items at the top for the admin, with no sign of which ones matter now. For the cashier, most of these are hidden, which is good, but the admin sees the full list all the time.

2. **The same thing has several homes.**
   - Tagihan: generated in Jenis pembayaran, viewed and edited in Siswa & tagihan, paid in Kasir, reported in Laporan.
   - Tabungan: its own menu item, a tab in Laporan, a card in Siswa detail, and a payment method in Kasir.
   - Transaksi: a list in its own page, and the daily cash in Laporan (same data, a different cut).
   A user cannot know which page is "the" place. Pick one owner per concept and link to it from the others.

3. **The word "Setoran" means two things.**
   - Savings deposit ("Setoran" in Tabungan, "Setor tabungan").
   - Cash handover at closing ("Setoran kasir" in Laporan).
   A cashier who sees "Setoran" in Laporan may think it is a savings deposit. The savings page also says "Setoran pertama akan muncul di sini". Rename the cash handover, for example "Rekap kas harian" or "Serah terima kas".

4. **One payment has four names.** Menu "Transaksi", receipt "Kuitansi", API and code "payment", daily report "Setoran". Choose "Transaksi" for the record and "Kuitansi" for the printout, and use them the same way everywhere.

5. **"Pengelolaan" mixes two kinds of things.** Data sekolah and Log audit are school data and history. Pengguna, Pengaturan, Logo & aplikasi, and Backup are system settings. Koneksi MCP (an integration for AI tools) sits in the main menu above all of them, although it is a setting most schools never touch.

6. **Students have no clear home.** "Siswa & tagihan" is a list of students with invoices as the detail. But the list has no fast way to see who owes money, who has savings, or who has an overpaid line. Those questions go to Laporan or to a different page.

7. **Overpaid balances are hard to find.** They appear only as a line on a student and as an option in the admin's Kasir cart. There is no list of "lebih bayar" to resolve. The spec says only the admin resolves them (§11), so this should be a visible task for the admin, not a hidden one.

8. **Beranda does not tell the admin what to do.** It shows numbers (income, arrears, savings) but not the queue: transfers waiting, overpaid lines, students with arrears. The cards are not clickable to the work, except the arrears card.

9. **Cashier management is in an unclear place.** Cashier accounts appear as a cashiers API, but the admin finds "Pengguna" (system accounts) and "Data sekolah" (school data). It is not obvious where to add or remove a cashier.

## 4. Proposed navigation

Group by the user's task and frequency. Labels follow the user's words.

```
Beranda                       (admin: what needs action now; cashier: own today)

Pembayaran                    (daily, admin and cashier)
  Kasir                       record payment, print kuitansi
  Verifikasi transfer  [n]    pending guardian transfers (count badge)
  Transaksi                   list of all payments, voids, kuitansi

Siswa                         (daily, admin and cashier)
  Siswa                       list with filters: class, status, arrears
    └ detail: Tagihan | Pembayaran | Tabungan | Beasiswa | Wali
                              (savings: Kasir tab Tabungan, or here)

Tagihan & tarif               (admin, setup and changes)
  Jenis pembayaran            types, tariffs, generate invoices
  Beasiswa                    categories, scholarships, import
  Lebih bayar                 overpaid lines to resolve (admin only; later)

Laporan                       (daily and periodic)
  Rekap kas harian | Tunggakan | Saldo tabungan | Transaksi

Data sekolah                  (admin)
  Tahun ajaran, kelas, metode pembayaran, akun kasir (already here)
  Log audit

Pengaturan                    (admin, occasional)
  Pengaturan, Logo & aplikasi, Pengguna, Backup
  Koneksi MCP: not in the menu while the school does not use it
```

Changes against the current menu:

- Group the menu into 4 to 5 labelled sections instead of one flat list plus "Pengelolaan". Use the section label as the task name.
- Merge Jenis pembayaran, Beasiswa, and the "overpaid" list into one "Tagihan & tarif" section. The admin goes to one place to set money rules.
- Hide Koneksi MCP from the menu while the school does not use it (see §8 for how).
- Remove the sidebar item Tabungan. Savings are handled in Kasir and from the student detail (§8).
- Keep the Laporan "Saldo tabungan" tab as the only savings report; it is a report, not a place to act.
- Rename "Setoran kasir" to a term that is not used for savings.
- Show a count badge on Verifikasi transfer and Lebih bayar, so the admin sees work to do.

## 5. Key task flows

Flow A: a parent pays tuition at the counter (cashier), today

```mermaid
flowchart LR
  A[Kasir] --> B[Cari siswa]
  B --> C{Tagihan terbuka?}
  C -- ya --> D[Centang baris, pilih metode]
  C -- tidak --> E[Lihat tagihan di Siswa]
  D --> F[Simpan]
  F --> G[Kuitansi]
```

Today the cashier starts from Kasir, which is fine. The gap is step E: when nothing is open, the cashier does not know whether the student has no invoice yet (go to Jenis pembayaran?) or everything is paid. Show the reason on the student search result.

Flow B: a tariff is lowered after payment (admin)

Today: Jenis pembayaran → change tariff → preview shows overpaid lines → save. Then the overpaid amount is on the student and must be resolved in Kasir. Proposed: after saving, show "N baris lebih bayar" with a link to the "Lebih bayar" list. The admin does not have to remember the next step.

Flow C: guardian transfer (staff)

Verifikasi transfer → open request → compare proof with bank statement → approve (creates a Transaksi) or reject with reason. Okay as is. The result appears in Transaksi with the request link; add the link back to the request.

Flow D: deposit savings (cashier)

Revised: savings are handled in Kasir, tab Tabungan (`?mode=tabungan&siswa=…`), and also from the student detail. Old `/app/tabungan` links redirect there.

## 6. Screen responsibilities (changes only)

| Screen | Change |
|---|---|
| Beranda (admin) | Action cards: transfers waiting, lebih bayar, arrears, tabungan. Each card opens the list where the work is done. |
| Beranda (cashier) | Own today's totals and the Kasir button. Keep as is. |
| Siswa | Filters for arrears and savings. Detail tabs in the order Tagihan, Pembayaran, Tabungan, Beasiswa, Wali. |
| Jenis pembayaran | Add a step-by-step "Buat tagihan" after save. Show a link to Lebih bayar after a tariff change. |
| Laporan | Remove duplicated tabs; name the cash handover clearly. |
| Pengaturan | Holds integrations (MCP) and number formats; no daily tasks. |

## 7. Responsive and accessibility

- The sidebar must still be usable on a phone: group headings collapse, and the badge counts stay visible. The cashier often works on a tablet at the counter, so the Kasir button should be reachable in one tap.
- Menu labels and section names must be understood by a cashier with no finance background: avoid "Setoran" for two meanings, and avoid "Pengelolaan" for school data.

## 8. Decisions (user, 2026-12-04)

1. **Main users: admin and cashier, every day.** Both get the Pembayaran and Siswa groups. Kasir stays in the first group for both.
2. **Admin uses Kasir daily too.** Kasir is not hidden from the admin.
3. **Cashier accounts stay in Data sekolah.** The code already does this (`app/Masters.tsx`: "Akun kasir" on the Data sekolah page). Pengguna remains for system accounts. Still to do: link to Data sekolah from Kasir when there are no cashiers, if that helps.
4. **Savings from the student detail and from Kasir.** No Tabungan item in the sidebar. Kasir has two modes, Pembayaran and Tabungan (`?mode=tabungan`), both with the same student picker. The Laporan savings tab stays as a report.
5. **Koneksi MCP is not used now.** It must leave the menu. Open question for the implementation: `src/features/mcp` comes from `main`, so on this branch it cannot be edited. Options: (a) disable the plugin in `src/project/config.ts` (`disabled: ['mcp']`), which also removes its routes; (b) keep it and ask on `main` for a filter that hides the menu entry. Option (a) is the smaller change and is reversible.

## 9. Open questions

1. **Lebih bayar as its own page, or a filter on Transaksi and Siswa?** Admin-only (spec §11). Not built yet; the first version can be a filter on Siswa.
2. **Option (a) or (b) for MCP** (see §8.5). Needs a decision before the code change.

## 9. Traceability

| Finding | Source |
|---|---|
| Menu items and roles | `src/features/schoolpay/client.ts` (nav list) |
| Invoice generation in Jenis pembayaran | `src/features/schoolpay/app/Types.tsx:131` |
| "Setoran kasir" tab in Laporan | `src/features/schoolpay/app/Reports.tsx:51, 179` |
| Savings page wording | `src/features/schoolpay/app/Savings.tsx:138, 189` |
| Cards on Beranda | `src/features/schoolpay/app/Home.tsx` |
| Student shortcuts to Kasir and Tabungan | `src/features/schoolpay/app/StudentExtras.tsx:68-69` |
| Koneksi MCP in the app area | `src/features/mcp/client.ts:8` |
| Pengelolaan items from admin area | `src/features/auth/client.ts`, `settings/client.ts`, `brand/client.ts`, `backup/client.ts` |
| Overpaid rules and who may resolve | `docs/school-payment/SPEC.md` §6.4, §11 |
| Roles | `docs/school-payment/SPEC.md` §2 |

## 10. Browser review: yearly and daily flows (2026-12-04)

The menu changes above did not end the complaints ("ribet", confused about the yearly and daily process). A second review in the browser (1280 and 390 px, bendahara and wali, local data) found that the cause is the order of work, which the app never shows, and a few wrong numbers and messages. Screens were opened, nothing was saved.

### 10.1 Findings

Critical (wrong numbers or messages). The local data has Ahmad, an active student of 7A with no invoice at all:

1. Kasir shows "Tidak ada tagihan terbuka. Semua tagihan siswa ini sudah lunas." for Ahmad. A cashier would send the guardian home.
2. Laporan Tunggakan and the Beranda card count only students with invoices ("Rp 11.700.000 dari 3 siswa" for a class of 4). Nothing says a student is missing.
3. The only hint is the "Tagihan" count on Jenis pembayaran (3 for 4 students); the generate dialog knows ("1 tagihan akan dibuat, 3 dilewati") but nothing outside it says so.

Yearly process (seven steps over five pages, order only in the builder's head):

4. Data sekolah lists four years (two empty, created ahead); "Jadikan aktif" is one click with no confirmation, on every row. Nothing says which year is the next one or what it still needs.
5. "Pindah tahun ajaran" sits on Siswa, works one class at a time, always targets the active year + 1 (not said), and starts with no student ticked although usually all move up.
6. "Salin dari tahun lalu" copies into the selected year, which defaults to the active one; preparing next year needs changing the year first, otherwise "2025/2026 belum ada".
7. "Buat tagihan" is repeated per type, with preview and confirm each time.

Daily:

8. Using an overpaid balance needs ticking the overpaid line in the Kasir list as if paying it (it enters as −Rp 150.000). Not discoverable. Proposal: a "Pakai lebih bayar Rp X" switch in the summary.
9. Kasir lists July to June alike: no mark for what is due, no "tick what is due".
10. On a phone the Kasir total and save button come after all lines. Proposal: a total bar stuck to the bottom once a line is ticked.
11. Verifikasi transfer opens on every status, approved included; the Wali column shows only the phone number.
12. The student list answers no daily question: no balance, overpaid or savings column, no "arrears" or "not invoiced" filter.
13. Rekap kas harian uses technical words (Sumber, pemindahan lebih bayar). The cashier needs one sentence: the cash to hand over today.

Guardian portal:

14. The guardian sees "Lebih bayar Rp 150.000" on four months next to "Sisa tagihan Rp 4.600.000": it reads as money owed back, and the balance does not net it.
15. Scholarship months show the reduced tariff with no label.

Small: Kasir mode tabs sit under the student picker; date inputs follow the browser's locale and the range pickers on Transaksi have no labels; the admin sidebar has 7 groups for 14 items and needs scrolling at 900 px.

### 10.2 Plan

| # | Change | Findings | Status |
|---|---|---|---|
| 1 | "Belum ditagih" is a visible state: Kasir and the student page say so (bendahara can create the invoices there), Laporan Tunggakan and Beranda count the students, a filter on Siswa, a toast after adding a student | 1–3, 12 | Done |
| 2 | Beranda as the bendahara's to-do list: transfers waiting, students not invoiced, overpaid (with a "Lebih bayar" filter on Siswa), and from January the next year's first unfinished step (year, classes, types, students, invoices; activate once the active year has ended). Jenis pembayaran and Data sekolah take `?tahun=` | 3, 4 | Done |
| 3 | "Persiapan tahun ajaran" (`/app/persiapan`, group "Tahunan" with Jenis pembayaran and Beasiswa): seven steps for the year after the active one. Create the year; copy classes (names and grades unchanged); copy types; move whole classes up in one table (suggested 7A → 8A; the last grade is not moved and graduates later on Siswa) and register new students into next year's classes (form and import); invoice every type at once; scholarships (link, per year); activate with a confirmation listing what is left. "Belum ditagih" on Kasir and the student page covers the next year too. Beranda's next-year row opens this page; "Jadikan aktif" in Data sekolah now asks first | 4–7 | Done. Scholarships are copied too (step 6, "Salin N beasiswa"): same months, category and reduced tariff on the monthly type of the same name, for students still active with a class next year; skipped when the months already have one there or the reduced tariff is not below the new tariff |
| 4 | Overpaid as a switch in the Kasir summary | 8 | Done: the cart holds only lines to pay; "Pakai lebih bayar" (bendahara) takes an amount, split across the overpaid lines as negative items; a kasir sees why it is off |
| 5 | Kasir on a phone: sticky total, due marks, "tick what is due" | 9, 10 | Done: "Belum jatuh tempo" badge (`lineIsDue`), "Centang yang jatuh tempo", a fixed total bar under `lg` |
| 6 | Portal wording for overpaid and scholarship months | 14, 15 | Done: overpaid lines show "Lunas" with one note on the credit; a reduced month says "keringanan dari Rp …" (a scholarship or a manual tariff change) |
| 7 | Verifikasi opens on "Menunggu"; plainer daily cash recap | 11, 13 | Done: default sort `-waiting` (waiting first, then newest) rather than a filter, so nothing is hidden; the wali shows as the student's recorded guardian name when the phone matches; the recap starts with "Uang tunai yang harus disetor" (cash net, per staff member for the bendahara) and says transfers need no handover |

"Belum ditagih" means: an active, not archived student with a class in the active year who has no invoice (cancelled ones count as an invoice, as in generation) for an active payment type of that year. Cancelling an invoice is how a student is exempted.

### 10.3 Decisions (user, 2026-12-04, second round)

1. **The next year is prepared from about January**, when registration opens, while the current year is still active. Re-registration (daftar ulang) and other one-time payments for the next year are recorded from then on. Beranda's next-year step therefore appears from 1 January of the active year (`reports.ts` `nextYearStatus`).
2. **Class names carry over unchanged** (7A exists again next year; its students move up to 8A). "Copy classes" in item 3 copies names and grades as they are.

Found while checking item 3 against decision 1: the server already enrolls a student in a class of any year, generation works for the next year's types, and Kasir lists open lines of every year. What blocks January registration is the UI: the new-student form and the paste import offer only the active year's classes, and "belum ditagih" on Kasir and the student page looks at the active year only. Item 3 must let a new student be registered straight into a class of the next year.
