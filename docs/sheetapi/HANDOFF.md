# SheetAPI Handoff

## Where the work stands

- The API-first cutover is the `sheetapi/v0.2.0` release on `usecase/sheetapi`. See [SPEC.md](SPEC.md) for the contract and [PLAN.md](PLAN.md) for the completed phases. The release tag builds installer artifacts; it does not deploy a Worker.
- One encrypted Service Account per instance; one stable endpoint and rotatable key per registered spreadsheet. The old account/token dashboard, admin routes, and v1 spreadsheet listing are gone. The new dashboard includes sharing recovery, API detail and permissions, and 30-day usage.
- The local database was reset. Previous state is archived at `.wrangler/state-before-api-cutover-20261208T120804Z`. `.dev.vars` and `SETTINGS_KEY` were preserved. The fresh instance at `http://127.0.0.1:5174` has one local admin, no registered APIs, and only `sheetapi_apis` and `sheetapi_usage_daily` as SheetAPI tables. It is ready for **Hubungkan Google**. No fixture or test key was written to that instance.

## Verification

- `bun run init-project --check`, `bun run check`, and `bun run build` passed.
- `bun run test src/features/sheetapi tests/backup-lock.test.ts`: 28 passed in 5 files. Tests exercise real Worker routes and Durable Object storage with synthetic Google responses.
- Chromium on the fresh instance: `/setup` and **Hubungkan Google**. A separate ephemeral instance with mocked Google verified credential validation/upload, sharing retry with URL retained, one-time key display and copy, list search and endpoint copy, both detail tabs, usage, Viewer→Editor permission changes, public read, key rotation/revocation, deletion, and the Google settings route. Detail was also checked at 390 px. The fixture server and files were removed after the smoke.

## Next

- Before deploying, run the live Google smoke with a disposable spreadsheet and a real Service Account. No live Google credentials were used in this session.
- Worker `sheetapi`, Durable Object `SheetapiDb`. `/home/fadlee/Projects/sheetapi` remains the read-only legacy payload reference.
