# Resto handoff

## Status

Worktree: `websiap-starterkit-resto` on `usecase/resto`, next to the main checkout.

Making the app sellable (from 2026-12-24). Steps 0–18 of [PLAN.md](PLAN.md) are built.

All of it is committed and pushed to `origin/usecase/resto` (84 test files, 842 passed, 1 skipped; `check` and `init-project --check` clean):

- The release-review fixes (double orders and dropped quantities on slow networks, cash in/out idempotency, full transaction CSV, sound on kitchen and waiter screens).
- Supervisor void of delivered lines on unpaid bills; PB1, service charge, rounding, and discounts (step 16, `resto_0014`); full-bill refunds (step 17, `resto_0015`); fewer rows written per order (step 18, `resto_0016`, `resto_0017`: kitchen and serving history now lives on the line). Rules in SPEC.md, "Charges, discounts, and refunds".
- Not released: the latest tag, `resto/v0.2.0`, has none of this. Nothing was deployed.

All planned steps (0–15) of [PLAN.md](PLAN.md) plus the 2026-12-13 UX & kiosk overhaul are complete, verified (`bun run check`, `bun run init-project --check`, `bun run test` — 80 files, 814 passed, 1 skipped), committed, and pushed to `origin/usecase/resto`:

- **8-menu sidebar IA**: `Operasional` (`Beranda`, `Kasir`, `Pantau pesanan`, `Shift`) and `Pengelolaan` (`Menu`, `Layar`, `Laporan`, `Pengaturan`), keeping outlet context active across all screens.
- **Unified Kiosk Display (`/layar`)**: pairing by 6-digit code/QR + `httpOnly` cookie + hibernatable WebSockets for **kitchen** (interactive KDS + dark/light mode), **waiter** (interactive ready board + `Antar semua` + table release), and **customer** (promo slideshow BLOBs, brand logo, live cart with service/table info, ticker, thank-you screen), all with Screen Wake Lock.
- **Layar & Pengaturan alignment**: `Layar` has 4 symmetric tabs (`Perangkat`, `Layar dapur`, `Layar pelayan`, `Layar pelanggan`), with inline waiter-flow activation and inline station creation; `Pengaturan` has 4 tabs (`Meja` incl. auto-close, `Struk` with live preview, `Staf`, `Outlet`).
- **Menu, Reports, Cashier & Onboarding polish**: unified `Menu` with outlet prices, 1-click `Tersedia/Habis` switches, search/category/archive filters, and `ProductFormDialog` as a right-side `Sheet`; `MoneyInput` (`Rp 150.000`) across all money forms; faster Cashier (`ReceiptSheet`, inline item notes, 1-click `Simpan & kirim`); `Laporan` with date presets, CSV export, `ReceiptSheet`, `Outlet ini / Semua outlet` toggle, and Indonesian audit labels; `Shift` recap in a `Sheet`; Onboarding `ChecklistSheet` + sample menu seed in `SetupWizard`; consistent `Outlet` & `Staf` terminology.

- **Rows read stay flat (2026-12-22)**: open bills, occupied tables, table release, the current shift, and paid voids no longer scan the outlet's closed history; `rows-read.test.ts` fails when one of them does again.

## Next

The open findings below: the user has not decided which to fix before selling.

Open findings:

- The customer display has one active bill per outlet: two cashiers overwrite each other's.
- Promo slides are BLOBs in the Durable Object (up to 12 MB per outlet), against the media rule in `AGENTS.md`. Since `resto_0018` they are stored in 40,000-byte pieces, so every statement of a backup is under Cloudflare's 100 KB. The app has no restore; production is restored with point-in-time recovery (README).
- Kiosk actions are audited under the manager who paired the screen, with nothing that names the screen.
- The shift recap's paid voids are not limited in time.
- Report date presets use the device's timezone, not the outlet's.
- Pairing allows 30 pending codes; `readScreenSlideImage` does not check that the outlet is active; a quantity set from a second device can overwrite the first.
- `SPEC.md` does not cover the kiosk screens, and `spec.html` predates revision 2.
- Free Plan: about 1,200 three-line orders a day by rows written (PLAN step 18). Requests and rows read per order were not estimated.

## Good to know

- Single-company per instance: the user decided 1 Worker deployment = 1 company with multiple outlets; `/admin/resto` is hidden from the `/admin` sidebar while backend endpoints remain intact.
- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped.
- Sidebar entries link through the starter's `href(user)` (`livePath` in `app/navState.ts`), giving the screen of the outlet last visited (localStorage `resto.outlet`), or `/app/resto/go/<screen>` without one. The outlet switcher is the `sidebarHeader` slot (`app/OutletSwitcher.tsx`).
- Local dev data (not reset): `admin` / `Password123!@#`.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow. Do not inflate timeouts to hide it.
- Browser checks use the dev server the user runs on http://localhost:5173 (it hot-reloads). When none is running, start one on another port and stop it afterwards.
