# 0003: Imports are pasted text from a spreadsheet, not uploaded files

Date: 2026-11-19. Status: accepted.

## Context

Bigcapital imports CSV and XLSX files: upload, map columns, preview, commit, with files kept in storage and removed by a job. Our users keep their data in Excel or Google Sheets. Parsing XLSX in a Worker is CPU-heavy and needs a large library; uploads need storage and cleanup.

Copying cells from Excel or Google Sheets puts tab-separated text on the clipboard (`text/plain`), with quoted cells when a cell contains a tab, a newline, or a quote.

## Decision

1. Every import starts with a paste box. A shared parser (`src/ui/paste/parse.ts` on `main`) turns the text into rows: tab-separated, quoted cells allowed, trailing empty rows dropped. A text with no tab but a semicolon on every line is parsed as semicolon CSV (what Indonesian Excel saves); never comma CSV, because the comma is the decimal separator here.
2. The shared `PasteImport` component (on `main`) shows the steps: paste, map columns (guessed from header aliases each import declares), preview with validation per cell from the server, commit.
3. The browser maps columns to fields, then validation and commit run on the server with the mapped records (field → cell text): `<plugin>PreviewImport(records)` (read) returns per-row, per-field errors; `<plugin>CommitImport(records)` (write) re-validates and writes everything or nothing. Limit 1,000 rows per commit.
4. The same parser lets a user paste several rows into any line editor (journal lines, invoice lines).
5. Lists and reports export the other way: "Salin" copies tab-separated text that pastes cleanly into a sheet.

## Alternatives considered

- **CSV/XLSX upload (Bigcapital).** Familiar, but needs storage, cleanup, and an XLSX parser; it gives nothing a paste does not for a few thousand rows.
- **Client-only validation.** Faster preview, but the rules (unique codes, existing accounts) live on the server; validating twice in two places drifts.

## Consequences

- No file storage for imports.
- Very large imports (over 1,000 rows) are done in several pastes; acceptable for a small business.
- `PasteImport` and the parser are generic and live on `main` for other projects.
