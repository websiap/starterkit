# Resto handoff

## Status

Worktree: `websiap-starterkit-resto` on `usecase/resto`, next to the main checkout.

As of 2027-01-01. Steps 0–18 of [PLAN.md](PLAN.md) are built. Merged starter `main` `0c7c0a8823` (via `c56fd24dfb`).

- **Prepared locally (not pushed, not tagged)**: `0.3.4` release prep on top of `resto/v0.3.3`, no new migrations:
  - Added shared `ResponsiveTable` (`src/features/resto/app/MobileCards.tsx`) matching the starter's `DataTable` mobile card pattern (`matchMedia('(max-width: 639px)')`, single mounted view so IDs/labels never duplicate, `<ul role="list">` + `<dl>` wrapping fields/badges, optional `stacked` full-width field and `cardFooter` actions).
  - Converted 13 hand-made tables to cards below `sm` (desktop `<table>` unchanged from `sm` up): `CompanyMembers`, `CompanyOutlets`, `OutletMenu` (products with name/price/availability visible at once, modifiers with footer actions), `catalog/NamedPanel`, `catalog/ProductsPanel`, `OutletSetup` (`OutletStaffReadOnly`), `setup/StationsPanel`, `reports/AuditList`, `reports/OutletReport` (refunds, transactions, paid voids), and `shift/ShiftScreen` (`AllShifts` with cashier/time/cash difference).
  - Kept `CompanyReport` and `OutletReport` (`scope === 'all'`) `Per outlet` tables as tables with a sticky `Outlet` first column (`min-w-36 max-w-44`) for side-by-side number comparison. Left `reports/parts.tsx` payment-methods 2-column table unchanged (already fits 320/320 px at 360 px).
  - Left-aligned scrollable `TabsList` (`justify-start`) on `OutletMenu`, `OutletSetup`, and `OutletReport` so the first tab is not clipped on the left at 360 px.
  - Added `## 0.3.4` in `src/project/release-notes.md` (553 chars, plain Indonesian, no backup warning because there are no new migrations).
  - Verified starter changes since `resto/v0.3.3` at 360 px in headless Chromium (`/admin/backup`, `/admin/brand`, `/admin/users`): zero horizontal overflow, readable cards and `FileUpload` dropzone.
  - Verified all changed resto tables before and after at 360 px (touch emulation, light + dark mode on menu, filtered-empty state, long names/large amounts) and 1280 px desktop: zero document overflow.
- **Released**: `resto/v0.3.3`, `resto/v0.3.2` (`c3f678190d`), `resto/v0.3.1` (`32bb4136b7`), `resto/v0.3.0` (`b43f075b4d`).
- After updating from 0.2.0: reload open cashier tabs (an old tab cannot change quantities).
- After updating from 0.3.1 to 0.3.2: database changes cannot be rolled back to 0.3.1, so download a backup first.

## Next

1. Review, push, and tag `resto/v0.3.4` when ready (and verify the release package in the installer catalog).
2. Decide whether to enable `accountPerEmail: true` in `src/project/config.ts` or export a starter helper for adding waiting Google accounts from project plugins.
3. The open findings below: the user has not decided which to fix next.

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
- Single-company per instance: 1 Worker deployment = 1 company with multiple outlets; `/admin/resto` is hidden from the `/admin` sidebar while backend endpoints remain intact.
- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`) and opens zero-float shifts for boss (A, B), cashier and supervisor (A). A test of the short flow sets it with `flow()` from `test-helpers.ts`.
- `notes` and `mcp` are disabled in `src/project/config.ts`, so their tests are skipped.
- Sidebar entries link through the starter's `href(user)` (`livePath` in `app/navState.ts`), giving the screen of the outlet last visited (localStorage `resto.outlet`), or `/app/resto/go/<screen>` without one. The outlet switcher is the `sidebarHeader` slot (`app/OutletSwitcher.tsx`).
- Local dev data (not reset): `admin` / `Password123!@#`.
- `bun run test` already runs with `--maxWorkers=2`; do not pass `--maxWorkers=2` a second time (Vitest errors on duplicate flag). Use `TMPDIR` under home cache when `/tmp` is tight.
- Browser checks use the dev server the user runs on http://localhost:5173 (it hot-reloads). When none is running, start one on another port with a temporary `persistState` folder and stop it afterwards.
