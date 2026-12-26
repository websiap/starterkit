# InfaqLink handoff

## Where the work stands (2026-12-27)

- Branch `usecase/infaqlink` of the starter's repository, worktree `../websiap-starterkit-infaqlink`.
- Goal: release 0.1.1. The five fixes are committed locally: open redirect, archived materials, neutral brand defaults, limits per visitor, the text after a voucher. Not pushed, not tagged, package not built.
- `bun run check`, `bun run test`, `bun run ci:project`, `bun run build`, and `bun run init-project --check` pass.

## Next

1. The user reviews and approves; push the branch.
2. Release 0.1.1 (skill `websiap-release`): build and check the package, then tag `infaqlink/v0.1.1`. The notes are in `src/project/release-notes.md`. The version lives only in the tag.
3. Update the installer's page draft (`docs/installer/content/infaqlink.md` on `usecase/installer`): most of "What does not work yet" is solved.

## What exists

- One plugin, `src/features/infaqlink/`. [SPEC](SPEC.md) has the rules, [PLAN](PLAN.md) the history. New in 0.1.1: `targets.ts` (where a gate may lead), `limits.ts`, `admin/BrandNotice.tsx`, `testing.ts` (a fake Duitku for tests).
- `public/dakwah-*` and `public/infaqlink-logo.png` belong to installs from before 0.1.1: do not delete them. `public/favicon.ico` is gone on purpose (a route answers it); on a merge conflict keep it deleted.

## Good to know

- Dev server: `bun run dev --host 127.0.0.1 --port 5182 --strictPort`. Local account `admin` / `Password123!@#`.
- After the update a site cannot go back to 0.1.0 (it does not know the new migration).
- Never tried: a real payment at Duitku, also not in its sandbox. Without credentials only vouchers and imported payments can be shown in a browser.
- Known, not changed: a voucher is in the transaction list and its CSV as "Berhasil" with an amount (totals and reports leave it out); `/api/gate-view` has no limit; the gate is no lock, the address of an active material is public.
