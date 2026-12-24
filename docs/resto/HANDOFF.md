# Resto handoff

## Status

Worktree: `websiap-starterkit-resto` on `usecase/resto`, next to the main checkout.

Making the app sellable (from 2026-12-24). Steps 0–18 of [PLAN.md](PLAN.md) are built. After the last merge of `origin/usecase/resto` (with `main` up to `c0705ac`): `check` and `init-project --check` clean, 86 test files, 849 passed, 1 skipped.

- **Not pushed** (the user has not said so for this): one customer screen per cashier and the screen's name on what it changed (`resto_0019`), the merge after it, and this handoff. `git status -sb` shows how far ahead.
- **Pushed**: the release-review fixes; void of delivered lines; PB1, service charge, rounding, discounts, refunds (`resto_0014`, `resto_0015`; SPEC.md, "Charges, discounts, and refunds"); fewer rows written per order (`resto_0016`, `resto_0017`); backup statements under 100 KB (`resto_0018`); quantity not overwritten from a second device; "today" from the outlet's timezone.
- **Not released, not deployed**: the latest tag, `resto/v0.2.0`, has none of this. The next one is `resto/v0.3.0`.

Built before that and already released: the sidebar and screens of revision 2, the kiosk at `/layar` (kitchen, waiter, customer), and the flat rows-read work (`rows-read.test.ts`). The plan's log has the details.

Checked in a browser on local data on 2026-12-24: two customer screens with the pick at the cashier (kept after a reload, both directions, the screen page), the audit row of a waiter screen's delivery, the cashier bar at 768 and 1280 px, quantity buttons on a stale screen, the report day from another timezone, charges and refunds. Not checked: a kitchen screen's change in the browser (tests only), real devices, a deployed Worker.

## Next

1. Push when the user says so, then release `resto/v0.3.0` when asked (skill `websiap-release`).
2. The open findings below: the user has not decided which to fix before selling.

Open findings:

- The cashier's top bar is wider than a phone screen (475 px at 390), so Pesanan baru is partly off screen. Older than the screen picker, which adds no width below 1280 px.
- A device that has not picked a customer screen drives all of them, over the other cashiers' choice.
- Promo slides are BLOBs in the Durable Object (up to 12 MB per outlet), against the media rule in `AGENTS.md`. The app has no restore; production is restored with point-in-time recovery (README).
- The shift recap's paid voids are not limited in time.
- Pairing allows 30 pending codes; `readScreenSlideImage` does not check that the outlet is active.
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
