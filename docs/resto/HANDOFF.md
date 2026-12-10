# Resto handoff

## Status

Worktree: `/Users/fadlee/Projects/websiap-starterkit-resto` on `usecase/resto` (in sync with `origin/usecase/resto` at `9aa206bb` before this change). An older worktree at `/Users/fadlee/Projects/fullstack-hono-react-cf-resto` is behind; do not work there.

Steps 0 to 10 of [PLAN.md](PLAN.md) are done. [SPEC.md](SPEC.md) revision 2 (onboarding and navigation, one-screen cashier, outlet flow options, cashier shifts, AC-17 to AC-26) and PLAN.md steps 11 to 15 were agreed on 2026-12-11 and committed (docs only, not pushed). No code changed for revision 2 yet.

## Next

1. Implement from step 11 (flow options), then 12 (shifts), 13 (cashier screen), 14 (product form), 15 (onboarding and navigation), test-first.

## Good to know

- Interactive mockup of the target screens: claude.ai artifact "Resto, revisi 2: mockup UI", https://claude.ai/artifact/UZkXx28RafHP8f6hgWH5cG (private to the user; SPEC.md wins when they differ).
- Comparison app: notapintar.com (demo account in the user's browser). Its flow is summarized in the PLAN.md Log entry of 2026-12-10.
- Local dev data was reset on 2026-12-10 at the user's request. It now holds `admin` / `Password123!@#`, company "Warung Websiap", outlet PST "Pusat" with station "Dapur", table 3, product Ayam Goreng (Rp18.000), and bill PST-20261210-0001 paid but not closed (item sent, not delivered).
- `bun run test` runs with `--maxWorkers=2`; account-heavy fixtures are slow (see the 2026-11 Log). Do not inflate timeouts to hide it.
