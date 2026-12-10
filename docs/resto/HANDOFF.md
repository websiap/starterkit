# Resto handoff

## Status

Worktree: `/Users/fadlee/Projects/websiap-starterkit-resto` on `usecase/resto`. An older worktree at `/Users/fadlee/Projects/fullstack-hono-react-cf-resto` is behind; do not work there.

Steps 0 to 11 of [PLAN.md](PLAN.md) are done. [SPEC.md](SPEC.md) revision 2 was agreed on 2026-12-11 (docs pushed in `9f4e02bf`). Step 11 (outlet flow options, AC-21) is implemented and tested; see the PLAN.md Log entry of 2026-12-11 for what changed.

## Next

1. Step 12 (cashier shifts, AC-22 to AC-26), then 13 (cashier screen), 14 (product form), 15 (onboarding and navigation), test-first.

## Good to know

- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Comparison app: notapintar.com (demo account in the user's browser). Its flow is summarized in the PLAN.md Log entry of 2026-12-10.
- Test fixtures: `setupCompany` switches outlets A and B to the full flow (`FULL_FLOW`), so older tests keep the slow variant. A test of the short flow sets it with `flow()` from `test-helpers.ts` (see `flow.test.ts`).
- Local dev data (reset 2026-12-10): `admin` / `Password123!@#`, company "Warung Websiap", outlet PST "Pusat" with station "Dapur", table 3, product Ayam Goreng (Rp18.000). PST was switched to the short flow on 2026-12-11 during the browser check, and bill PST-20261210-0001 is now paid and closed automatically.
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow (see the 2026-11 Log). Do not inflate timeouts to hide it.
