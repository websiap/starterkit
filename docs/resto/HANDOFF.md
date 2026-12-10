# Resto handoff

## Status

Worktree: `/Users/fadlee/Projects/websiap-starterkit-resto` on `usecase/resto`. An older worktree at `/Users/fadlee/Projects/fullstack-hono-react-cf-resto` is behind; do not work there.

Steps 0 to 15 of [PLAN.md](PLAN.md) are done (SPEC revision 2 implemented). Step 11 is committed and pushed (`18a75076`). Steps 12 to 15 (shifts, one-screen cashier, product form, onboarding and navigation, the new Beranda) and the UI fixes after review are committed and pushed. See the PLAN.md Log entries of 2026-12-11.

## Next

All planned steps (0 to 15) and the review fixes are done, including the outlet switcher and the cashier focus mode (the starter's `focus`: folded sidebar, no breadcrumb or search; the cashier's actions in the top bar as dialogs; the order detail in a sheet). Recent commits are local until the user asks to push. Next work comes from the user's review; there is no open plan step.

## Good to know

- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Comparison app: notapintar.com (demo account in the user's browser). Its flow is summarized in the PLAN.md Log entry of 2026-12-10.
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped (the suite has about 680 tests instead of about 810).
- The order detail is a sheet on the cashier (`app/cashier/BillSheet.tsx`); there is no `cashier/:billId` page any more.
- Sidebar entries link through the starter's `href(user)` (`livePath` in `app/navState.ts`), giving the screen of the outlet last visited (localStorage `resto.outlet`), or `/app/resto/go/<screen>` without one. The outlet switcher is the `sidebarHeader` slot (`app/OutletSwitcher.tsx`).
- Local dev data (not reset): `admin` / `Password123!@#` with company "Warung Websiap" (outlets PST and CBG, products incl. Kopi Susu); `owner2` / `Password123!@#` (a second starter admin made for the wizard walkthrough) with "Warung Bu Sri", outlet WBS, one paid order and an open shift.
- Editing a page during a browser check triggers HMR, which empties forms already filled; refill after an edit.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow. Do not inflate timeouts to hide it.
- `TaskStop` on `bun run dev` can leave the Vite child running on its port; the next dev server then takes another port (5174, 5175). Read the port from the dev log instead of assuming 5173.
