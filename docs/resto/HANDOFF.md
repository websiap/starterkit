# Resto handoff

## Status

Worktree: `websiap-starterkit-resto` on `usecase/resto`, next to the main checkout.

As of 2026-12-26. Making the app sellable (from 2026-12-24). Steps 0–18 of [PLAN.md](PLAN.md) are built. `check` and `init-project --check` clean; tests: 92 files, 894 passed, 1 skipped.

- **Released**: `resto/v0.3.1` at `32bb4136b7` (2026-12-26), pushed: three layout fixes found after 0.3.0 (PLAN log): the kiosk screens' missing styles (files now in `app/kiosk/`), the cashier on phones from 360 px, and the restaurant's logo on the customer's screen. No new migrations. CI and the Release workflow passed, and the package is in the installer's bucket; how the installer lists 0.3.1 was not checked. No GitHub Release and no deploy.
- Before it: `resto/v0.3.0` at `b43f075b4d` (`resto_0014` to `resto_0019`: charges, discounts, refunds, fewer rows written, one customer screen per cashier).
- After updating from 0.2.0: reload open cashier tabs (an old tab cannot change quantities).

Built before that and already released: the sidebar and screens of revision 2, the kiosk at `/layar` (kitchen, waiter, customer), and the flat rows-read work (`rows-read.test.ts`). The plan's log has the details.

Checked in a browser on 2026-12-26, on throwaway data and a production build: a full sale (choices, note, table, name, discount, cash with change, three methods, receipt) at 360, 390, 768, and 1280 px; the bar offline and without a shift; the payment windows at 480 px height, as with a phone's keyboard; pairing, the customer's screen (idle, order, thanks, dark), and the kitchen screen. Not checked: the waiter's paired screen, a real phone or its keyboard, printing, a deployed Worker.

## Next

1. The open findings below: the user has not decided which to fix next.

Open findings:

- A device that has not picked a customer screen drives all of them, over the other cashiers' choice.
- Promo slides are BLOBs in the Durable Object (up to 12 MB per outlet), against the media rule in `AGENTS.md`. The app has no restore; production is restored with point-in-time recovery (README).
- The shift recap's paid voids are not limited in time.
- Pairing allows 30 pending codes; `readScreenSlideImage` does not check that the outlet is active.
- `SPEC.md` does not cover the kiosk screens, and `spec.html` predates revision 2.
- Free Plan: about 1,200 three-line orders a day by rows written (PLAN step 18). Requests and rows read per order were not estimated.

## Good to know

- Components with Tailwind classes go under `app/`, `admin/`, or `routes/{app,admin}/`; elsewhere their classes are not made (`styles.test.ts`).
- There is no `AGENTS.project.md` in this project; `docs/resto/` holds everything.
- Single-company per instance: the user decided 1 Worker deployment = 1 company with multiple outlets; `/admin/resto` is hidden from the `/admin` sidebar while backend endpoints remain intact.
- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped.
- Sidebar entries link through the starter's `href(user)` (`livePath` in `app/navState.ts`), giving the screen of the outlet last visited (localStorage `resto.outlet`), or `/app/resto/go/<screen>` without one. The outlet switcher is the `sidebarHeader` slot (`app/OutletSwitcher.tsx`).
- Local dev data (not reset): `admin` / `Password123!@#`.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow. Do not inflate timeouts to hide it.
- Browser checks use the dev server the user runs on http://localhost:5173 (it hot-reloads). When none is running, start one on another port and stop it afterwards.
