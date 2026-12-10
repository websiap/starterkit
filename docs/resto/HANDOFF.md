# Resto handoff

## Status

Worktree: `/Users/fadlee/Projects/websiap-starterkit-resto` on `usecase/resto`. An older worktree at `/Users/fadlee/Projects/fullstack-hono-react-cf-resto` is behind; do not work there.

Steps 0 to 15 of [PLAN.md](PLAN.md) are done (SPEC revision 2 implemented). Step 11 is committed and pushed (`18a75076`). Steps 12 to 15 (shifts, one-screen cashier, product form, onboarding and navigation, the new Beranda) and the UI fixes after review are committed and pushed. See the PLAN.md Log entries of 2026-12-11.

## Next

1. Outlet switcher in the sidebar's logo area (the user's request on 2026-12-11): the `sidebarHeader` slot is in PR websiap/starterkit#9 (branch `feat/sidebar-header-slot`, check-branches passed). Once it is merged into `main`: commit here, `bun run sync-main`, then add `sidebarHeader: { app: OutletSwitcher }` to `client.ts` (`app/OutletSwitcher.tsx` is written, not wired yet), drop the "Ganti outlet" sidebar entry, and check it in the browser. Today "Ganti outlet" (`/app/resto`) is highlighted on every outlet page because it is the longest matching sidebar path; removing it fixes that.

## Good to know

- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Comparison app: notapintar.com (demo account in the user's browser). Its flow is summarized in the PLAN.md Log entry of 2026-12-10.
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped (the suite has about 680 tests instead of about 810).
- Sidebar entries are fixed paths `/app/resto/go/<screen>`; the outlet they open is the last one visited (localStorage `resto.outlet`, `app/navState.ts`).
- Local dev data (not reset): `admin` / `Password123!@#` with company "Warung Websiap" (outlets PST and CBG, products incl. Kopi Susu); `owner2` / `Password123!@#` (a second starter admin made for the wizard walkthrough) with "Warung Bu Sri", outlet WBS, one paid order and an open shift.
- Editing a page during a browser check triggers HMR, which empties forms already filled; refill after an edit.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow. Do not inflate timeouts to hide it.
