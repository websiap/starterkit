# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2027-01-01)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. Latest starter (`main` `14b732e3f7`) is merged. Latest released tag: `bukuwarga/v0.1.1`.
- Release `0.1.2` preparation is done as local commits (not pushed or tagged yet):
  - Enabled `mobileCards` on all 6 `DataTable` pages (`Cash`, `Payments`, `Proofs`, `Houses`, `Letters`, `History`) so phones (< 640 px) display cards with zero horizontal overflow while laptops (>= 640 px) keep the exact table layout.
  - Changed `truncate` to `sm:truncate` in `Payments` and `Houses`, and `line-clamp-2` to `sm:line-clamp-2` in `Letters`, so long names and details wrap cleanly on mobile cards.
  - Added `src/features/bukuwarga/tables.test.ts` covering `mobileCards` opt-in, plain string headers, no `cardHidden`, wrapping classes, and role guards.
  - Added `## 0.1.2` release notes at the top of `src/project/release-notes.md` (no new migrations since `bukuwarga/v0.1.1`).
- Earlier phases 1–8 are done. With 500 houses and 36 months the dashboard reads 14 rows once arrears are in memory. Receipt, report, and letter each print on one A4 page.

## Next

1. Review, push the local commits, and tag `bukuwarga/v0.1.2` only when the user asks (`websiap-release` skill).
2. Show the app in the installer catalog or deploy the Worker, only when the user asks.
3. Republish the `spec-interactive.html` artifact, when the user asks.
4. Optional follow-ups: swap `bukuwarga`'s own `NativeSelect` (`src/features/bukuwarga/app/bits.tsx`) to the starter's `@/ui/components/native-select` so touch height matches `SearchBox` and `FacetFilter`; consider a card/scroll improvement for `HouseImport`'s 8-column Excel preview sheet at 360 px.
5. Offer a starter fix on `main`: its `Combobox` does not focus the search box inside a `Sheet` (`HousePicker` in `app/pay.tsx` works around it); `/admin/backup` table still overflows horizontally on 360 px without `mobileCards`.

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it; `upgrade.test.ts` checks upgrading from `bukuwarga/v0.1.0`; `tables.test.ts` checks the 6 `DataTable` mobile card configurations.
- `src/project/installer.json` and `src/project/release-notes.md`: installer catalog metadata and release notes (`## 0.1.2`, `## 0.1.1`).
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new). To test against a throwaway database, run `bun run build && bunx wrangler dev --port 5241 --ip 127.0.0.1 --persist-to <temp-dir>`.
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- Tests: use `bun run test` (Vitest inside workerd, never `bun test`). When other projects test in parallel on a 6-core machine, pass `--maxWorkers=2 --testTimeout=20000 --hookTimeout=30000`.
- Before the first deploy, R2 must be enabled on the Cloudflare account; `bun run deploy` then creates the bucket `bukuwarga-private-files`. Nothing is deployed yet.
