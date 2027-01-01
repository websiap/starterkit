# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. Latest starter (`main` `0c7c0a8823`, including `/admin/backup` mobile layout) is merged. Latest released tag: `bukuwarga/v0.1.2`.
- Release `0.1.3` preparation is done as local commits (not pushed or tagged yet):
  - `HouseImport` Excel preview shows mobile cards (`sm:hidden`) sorted with problem rows first, a problem count at the top, field-labeled mistake details, wrapped names, and zero horizontal overflow at 360 px; laptops (`sm:table`) keep the exact table layout.
  - Replaced `bukuwarga`'s 36 px `NativeSelect` copy in `src/features/bukuwarga/app/bits.tsx` with the starter's `@/ui/components/native-select` (44 px on touch screens) across `MonthSelect` and all 13 consumer files, moving width classes to `wrapperClassName`.
  - Widened the RT filter select (`w-36`) in `Dues.tsx` and `Billing.tsx` so "Semua RT" is not clipped next to the chevron icon.
  - Added `## 0.1.3` release notes at the top of `src/project/release-notes.md` (no new migrations since `bukuwarga/v0.1.2`).
- Earlier releases: `0.1.2` enabled `mobileCards` on all 6 `DataTable` pages; phases 1–8 are done. With 500 houses and 36 months the dashboard reads 14 rows once arrears are in memory. Receipt, report, and letter each print on one A4 page.

## Next

1. Review, push the local commits, and tag `bukuwarga/v0.1.3` only when the user asks (`websiap-release` skill).
2. Show the app in the installer catalog or deploy the Worker, only when the user asks.
3. Republish the `spec-interactive.html` artifact, when the user asks.
4. Optional follow-ups: offer a starter fix on `main` for `Combobox` not focusing its search box inside a `Sheet` (`HousePicker` in `app/pay.tsx` works around it), and for `SheetContent`'s 44 px touch close button slightly touching long `SheetDescription` text at 360 px (`pr-14` is slightly tight).

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it; `upgrade.test.ts` checks upgrading from `bukuwarga/v0.1.0`.
- `src/project/installer.json` and `src/project/release-notes.md`: installer catalog metadata and release notes (`## 0.1.3`, `## 0.1.2`, `## 0.1.1`).
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new). To test against a throwaway database, run `bun run build && bunx wrangler dev --port 5243 --ip 127.0.0.1 --persist-to <temp-dir>`.
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- Tests: use `bun run test` (Vitest inside workerd, never `bun test`). When other projects test in parallel on a 6-core machine, pass `--maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` with `TMPDIR` under your home cache.
- Before the first deploy, R2 must be enabled on the Cloudflare account; `bun run deploy` then creates the bucket `bukuwarga-private-files`. Nothing is deployed yet.
