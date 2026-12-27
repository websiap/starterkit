# SheetAPI Handoff

## Where the work stands (2026-12-27)

- Branch `usecase/sheetapi` of the starter's repository. Last tag: `sheetapi/v0.2.1`. Release **0.2.2 is prepared, not pushed and not tagged**; its notes are in `src/project/release-notes.md`.
- 0.2.2 fixes three things in `src/features/sheetapi` (rules: [SPEC.md](SPEC.md) section 4, "Rows by column"): a missing column or an empty cell no longer matches "undefined"/"null"; the app's own row writes to one spreadsheet take turns and read just the needed columns right before writing; `cast_numbers` sorts by size.
- `bun run check`, the whole test suite, and `bun run init-project --check` pass.
- Upgrade tried in a throwaway copy: data made by 0.2.1 (four APIs, key, usage, Google connection, time zone) opened with 0.2.2. All of it kept, old key and addresses work, 15 migrations became 19. The new ones all come from the starter (auth, mail, mcp).

## Next

1. Push, then tag `sheetapi/v0.2.2` (skill `websiap-release`), when the user asks.
2. Bring the installer page draft (`docs/installer/content/sheetapi.md` on `usecase/installer`) up to date.
3. Still open: a smoke test with a real Service Account and a disposable spreadsheet. Everything so far used a stand-in for Google.

## What exists

- `sheets.ts`: `rowsToWrite` finds the rows for PATCH and DELETE, and its comment says what Google cannot guarantee. `auth.ts`: `exclusive`. `server.ts`: `exclusive`, the turns per spreadsheet, in the Durable Object's memory.
- `api-v1.test.ts`: a stand-in for Google with a tab that really changes (`writable`), and `beforeRead` to change it during a request.

## Good to know

- An edit made in Google Sheets between the last read and the write can still hit the wrong row. Google has no conditional write.
- Left as is: `>` and `<` see "28.000" as 28 (values are read as shown). A search on a missing column with an empty value or a negation (`?typo=`, `?typo=!x`) matches every row; it only reads.
- Dev port 5182 (`--strictPort`, 127.0.0.1). `/home/fadlee/Projects/sheetapi` is the read-only legacy reference.
