# SheetAPI Handoff

## Where the work stands (2026-12-31)

- Branch `usecase/sheetapi` of the starter's repository (includes starter `main` at `38c03d5139`). Last tag: `sheetapi/v0.2.2`. Release **0.2.3 is prepared, not pushed and not tagged**; its notes are in `src/project/release-notes.md`.
- 0.2.3 brings starter updates only (`src/features/sheetapi/` is unchanged from 0.2.2): admin password confirmation for admin account changes (`auth.confirmAdminChanges`), per-session rate limit on wrong current passwords when changing a password, pending URL state in `DataTable` so rapid search/filter/sort updates do not undo each other, and cross-area reload navigation (`otherAreaRoutes`) so clicking `Buka Pengaturan Google` from `/app/apis` opens `/admin/sheetapi/google` cleanly.
- `mcp` stays disabled in `src/project/config.ts`, but its new migration `mcp_0004_token_names` still runs and adds `name` (`DEFAULT ''`) to `mcp_grants`. Database migrations grew from 19 to 20.
- `bun run check`, `bun run init-project --check`, and the full test suite (`bun run test --maxWorkers=2`) pass: 75 passed | 1 skipped (76) files, 663 passed | 25 skipped (688) tests.
- `src/features/sheetapi/upgrade.test.ts` proves an upgrade from the exact 0.2.2 schema to 0.2.3 keeps all rows in `users`, `settings`, starter data tables (including `mcp_grants` with `name: ''`), `sheetapi_apis`, and `sheetapi_usage_daily`, and that old API keys, permissions, encrypted Google credentials, and usage counts still work.

## Next

1. Push, then tag `sheetapi/v0.2.3` (skill `websiap-release`), when the user asks.
2. Bring the installer page draft (`docs/installer/content/sheetapi.md` on `usecase/installer`) up to date.
3. Still open: a smoke test with a real Service Account and a disposable spreadsheet. Everything so far used a stand-in for Google.

## What exists

- `sheets.ts`: `rowsToWrite` finds the rows for PATCH and DELETE, and its comment says what Google cannot guarantee. `auth.ts`: `exclusive`. `server.ts`: `exclusive`, the turns per spreadsheet, in the Durable Object's memory.
- `api-v1.test.ts`: a stand-in for Google with a tab that really changes (`writable`), and `beforeRead` to change it during a request.
- `upgrade.test.ts`: upgrade regression test from `sheetapi/v0.2.2` to `0.2.3`.

## Good to know

- An edit made in Google Sheets between the last read and the write can still hit the wrong row. Google has no conditional write.
- Left as is: `>` and `<` see "28.000" as 28 (values are read as shown). A search on a missing column with an empty value or a negation (`?typo=`, `?typo=!x`) matches every row; it only reads.
- Dev port 5182 (`--strictPort`, 127.0.0.1). `/home/fadlee/Projects/sheetapi` is the read-only legacy reference.
