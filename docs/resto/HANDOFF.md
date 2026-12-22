# Resto handoff

## Status

Worktree: `/Users/fadlee/Projects/websiap-starterkit-resto` on `usecase/resto`. An older worktree at `/Users/fadlee/Projects/fullstack-hono-react-cf-resto` is behind; do not work there.

All planned steps (0–15) of [PLAN.md](PLAN.md) plus the 2026-12-13 UX & kiosk overhaul are complete, verified (`bun run check`, `bun run init-project --check`, `bun run test` — 80 files, 814 passed, 1 skipped), committed, and pushed to `origin/usecase/resto`:

- **8-menu sidebar IA**: `Operasional` (`Beranda`, `Kasir`, `Pantau pesanan`, `Shift`) and `Pengelolaan` (`Menu`, `Layar`, `Laporan`, `Pengaturan`), keeping outlet context active across all screens.
- **Unified Kiosk Display (`/layar`)**: pairing by 6-digit code/QR + `httpOnly` cookie + hibernatable WebSockets for **kitchen** (interactive KDS + dark/light mode), **waiter** (interactive ready board + `Antar semua` + table release), and **customer** (promo slideshow BLOBs, brand logo, live cart with service/table info, ticker, thank-you screen), all with Screen Wake Lock.
- **Layar & Pengaturan alignment**: `Layar` has 4 symmetric tabs (`Perangkat`, `Layar dapur`, `Layar pelayan`, `Layar pelanggan`), with inline waiter-flow activation and inline station creation; `Pengaturan` has 4 tabs (`Meja` incl. auto-close, `Struk` with live preview, `Staf`, `Outlet`).
- **Menu, Reports, Cashier & Onboarding polish**: unified `Menu` with outlet prices, 1-click `Tersedia/Habis` switches, search/category/archive filters, and `ProductFormDialog` as a right-side `Sheet`; `MoneyInput` (`Rp 150.000`) across all money forms; faster Cashier (`ReceiptSheet`, inline item notes, 1-click `Simpan & kirim`); `Laporan` with date presets, CSV export, `ReceiptSheet`, `Outlet ini / Semua outlet` toggle, and Indonesian audit labels; `Shift` recap in a `Sheet`; Onboarding `ChecklistSheet` + sample menu seed in `SetupWizard`; consistent `Outlet` & `Staf` terminology.

- **Rows read stay flat (2026-12-22)**: open bills, occupied tables, table release, the current shift, and paid voids no longer scan the outlet's closed history; `rows-read.test.ts` fails when one of them does again.

## Next

No open plan step. Next work comes from the user's live browser/device testing (e.g., testing Wake Lock on tablets, printing from `ReceiptSheet`, KDS dark mode, or preparing a project release when requested).

Open findings from the 2026-12-22 review, none decided yet:

- Writes: a 3-line order through the full flow writes about 263 rows, so the Free Plan's 100k a day is about 380 orders for all outlets together.
- The customer display has one active bill per outlet: two cashiers overwrite each other's.
- Kiosk actions are audited under the manager who paired the screen, with nothing that names the screen.
- Promo slides are BLOBs in the Durable Object (up to 12 MB per outlet), against the media rule in `AGENTS.md`.
- `SPEC.md` still calls revision 2 "not implemented" and does not cover the kiosk screens.

## Good to know

- Single-company per instance: the user decided 1 Worker deployment = 1 company with multiple outlets; `/admin/resto` is hidden from the `/admin` sidebar while backend endpoints remain intact.
- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped.
- Sidebar entries link through the starter's `href(user)` (`livePath` in `app/navState.ts`), giving the screen of the outlet last visited (localStorage `resto.outlet`), or `/app/resto/go/<screen>` without one. The outlet switcher is the `sidebarHeader` slot (`app/OutletSwitcher.tsx`).
- Local dev data (not reset): `admin` / `Password123!@#`.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow. Do not inflate timeouts to hide it.
- Browser checks use the dev server the user runs on http://localhost:5173 (it hot-reloads); do not start and stop one.
