# Handoff: BukuWarga

Rewrite this file (replace, do not append) at the end of every session and whenever work stops mid-step, in the same commit as the work. History belongs in `PLAN.md`'s log and in git.

## Where the work stands (2026-12-31)

- Repository and branch: `usecase/bukuwarga`, worktree `../websiap-starterkit-bukuwarga`. Latest starter (`main` `38c03d5139`) is merged. Latest released tag: `bukuwarga/v0.1.0` (commit `7182e5bcf8`).
- Release `0.1.1` preparation is done as local commits (not pushed or tagged yet):
  - `src/features/bukuwarga/upgrade.test.ts`: verifies upgrading a fresh database from the exact `bukuwarga/v0.1.0` schema (all 3 new migrations: `auth_0006_verified_emails`, `auth_0007_google_waiting`, `mcp_0004_token_names`) keeps every row intact across accounts, settings, `mcp_grants`, and all 27 data-keeping `bukuwarga_*` tables.
  - `src/project/release-notes.md`: adds `## 0.1.1` release notes for the installer catalog (plain Indonesian, leaving out disabled features such as `mcp`, `home`, and `notes`).
- Phase 8 is done: the dashboard per role and the first-run steps. The findings of the review of phases 5 to 7 are fixed (an approved letter keeps its house and community data). With 500 houses and 36 months the dashboard reads 14 rows once arrears are in memory. Receipt, report, and letter each print on one A4 page.

## Next

1. Review, push the local commits, and tag `bukuwarga/v0.1.1` only when the user asks (`websiap-release` skill).
2. Show the app in the installer catalog or deploy the Worker, only when the user asks.
3. Republish the `spec-interactive.html` artifact, when the user asks.
4. Offer a starter fix on `main`: its `Combobox` does not focus the search box inside a `Sheet` (`HousePicker` in `app/pay.tsx` works around it).

## What exists

- `src/features/bukuwarga/`: the whole app, one server file per area; `access.test.ts` lists every `Db` method with the roles that may call it; `upgrade.test.ts` checks upgrading from `bukuwarga/v0.1.0`.
- `src/project/installer.json` and `src/project/release-notes.md`: installer catalog metadata and release notes (`## 0.1.1`).
- `prototypes/` is still the empty template.
- `spec-interactive.html`: the visual spec (mockups, diagrams, decisions), also published as a private artifact. Change it after `SPEC.md`, then republish. The artifact does not have the review's changes yet.

## Good to know

- Dev: `bun run dev`; local account `admin` / `Password123!@#` (create it on `/setup` when local data is new).
- Prototypes: `python3 -m http.server -d docs/bukuwarga/prototypes 8080`.
- Tests: use `bun run test` (Vitest inside workerd, never `bun test`). When other projects test in parallel on a 6-core machine, pass `--maxWorkers=2`.
- The user wants to be asked before any skill is used.
- Before the first deploy, R2 must be enabled on the Cloudflare account; `bun run deploy` then creates the bucket `bukuwarga-private-files`. Nothing is deployed yet.
