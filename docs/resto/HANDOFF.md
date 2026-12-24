# Resto handoff

## Status

Worktree: `websiap-starterkit-resto` on `usecase/resto`, next to the main checkout.

Release-readiness review (2026-12-24): the fixes below are committed and pushed (`bun run check`, `bun run init-project --check`, `bun run test` — 81 files, 822 passed, 1 skipped; checked in headless Chromium):

- Cashier: taps during a slow navigation or before the order loaded no longer start a second order, add to the order just saved, or drop a quantity; a lost answer no longer blocks the next order (`app/operationKey.ts`).
- Cash in/out is idempotent by operation key (`POST .../shifts/:id/cash` now requires `key`).
- The transaction CSV holds every settled bill of the range, not the first 500 (`GET .../transactions?before=`), and defuses spreadsheet formulas.
- Kitchen and waiter screens beep after one tap on an untouched device, and say so (`app/sound.tsx`).

All planned steps (0–15) of [PLAN.md](PLAN.md) plus the 2026-12-13 UX & kiosk overhaul are complete, verified (`bun run check`, `bun run init-project --check`, `bun run test` — 80 files, 814 passed, 1 skipped), committed, and pushed to `origin/usecase/resto`:

- **8-menu sidebar IA**: `Operasional` (`Beranda`, `Kasir`, `Pantau pesanan`, `Shift`) and `Pengelolaan` (`Menu`, `Layar`, `Laporan`, `Pengaturan`), keeping outlet context active across all screens.
- **Unified Kiosk Display (`/layar`)**: pairing by 6-digit code/QR + `httpOnly` cookie + hibernatable WebSockets for **kitchen** (interactive KDS + dark/light mode), **waiter** (interactive ready board + `Antar semua` + table release), and **customer** (promo slideshow BLOBs, brand logo, live cart with service/table info, ticker, thank-you screen), all with Screen Wake Lock.
- **Layar & Pengaturan alignment**: `Layar` has 4 symmetric tabs (`Perangkat`, `Layar dapur`, `Layar pelayan`, `Layar pelanggan`), with inline waiter-flow activation and inline station creation; `Pengaturan` has 4 tabs (`Meja` incl. auto-close, `Struk` with live preview, `Staf`, `Outlet`).
- **Menu, Reports, Cashier & Onboarding polish**: unified `Menu` with outlet prices, 1-click `Tersedia/Habis` switches, search/category/archive filters, and `ProductFormDialog` as a right-side `Sheet`; `MoneyInput` (`Rp 150.000`) across all money forms; faster Cashier (`ReceiptSheet`, inline item notes, 1-click `Simpan & kirim`); `Laporan` with date presets, CSV export, `ReceiptSheet`, `Outlet ini / Semua outlet` toggle, and Indonesian audit labels; `Shift` recap in a `Sheet`; Onboarding `ChecklistSheet` + sample menu seed in `SetupWizard`; consistent `Outlet` & `Staf` terminology.

- **Rows read stay flat (2026-12-22)**: open bills, occupied tables, table release, the current shift, and paid voids no longer scan the outlet's closed history; `rows-read.test.ts` fails when one of them does again.

## Next

Decided by the user on 2026-12-24, before the app is sold, in this order:

1. A supervisor or company admin voids a DELIVERED line of an unpaid bill, reason required, audited. Cashiers cannot. SPEC's "DELIVERED is terminal" changes with it.
2. Tax (PB1) and service charge per outlet, discounts, and refunds. Their rules are not designed yet: settle them in SPEC.md with the user first.
3. Fewer rows written per order (now about 263 for 3 lines), so that the Free Plan suffices.

Open findings, none decided yet:

- Writes: a 3-line order through the full flow writes about 263 rows, so the Free Plan's 100k a day is about 380 orders for all outlets together.
- The customer display has one active bill per outlet: two cashiers overwrite each other's.
- Kiosk actions are audited under the manager who paired the screen, with nothing that names the screen.
- Promo slides are BLOBs in the Durable Object (up to 12 MB per outlet), against the media rule in `AGENTS.md`.
- `SPEC.md` still calls revision 2 "not implemented" and does not cover the kiosk screens.
- A DELIVERED line cannot be canceled or voided while the bill is unpaid. New outlets have the waiter screen off, so a line is DELIVERED as soon as the kitchen finishes (drinks: on Simpan): a wrong or refused item must be paid, or the bill stays open forever.
- No tax (PB1), service charge, discount, or refund (SPEC non-goals), which most restaurants buying a POS ask for.
- A backup writes each slide as one SQL literal (up to 3 MB), over the Durable Object's 100 KB statement limit, so it could not be restored as written (inferred, not tested; the app has no restore).

## Good to know

- Single-company per instance: the user decided 1 Worker deployment = 1 company with multiple outlets; `/admin/resto` is hidden from the `/admin` sidebar while backend endpoints remain intact.
- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped.
- Sidebar entries link through the starter's `href(user)` (`livePath` in `app/navState.ts`), giving the screen of the outlet last visited (localStorage `resto.outlet`), or `/app/resto/go/<screen>` without one. The outlet switcher is the `sidebarHeader` slot (`app/OutletSwitcher.tsx`).
- Local dev data (not reset): `admin` / `Password123!@#`.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow. Do not inflate timeouts to hide it.
- Browser checks use the dev server the user runs on http://localhost:5173 (it hot-reloads). When none is running, start one on another port and stop it afterwards.
