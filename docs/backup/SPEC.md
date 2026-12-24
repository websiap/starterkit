# Database Backup Spec

Status: implemented 2026-11-13, merged into `main` (merge `91dfd73`). Not yet merged into the `usecase/*` branches. Steps and build log: [PLAN.md](./PLAN.md).

An admin downloads a plain `.sql` dump of the live database from `/admin/backup`. The dump is a consistent snapshot: the `Db` Durable Object generates it while a write lock holds back every write, and streams it to the browser.

## Goals

- A file that loads into an empty SQLite database with `sqlite3 new.db < backup.sql` and reproduces every table, index, and row (except the excluded rows below).
- A file a person can read: plain SQL, one `INSERT` per row.
- A choice per download: the full database (schema and rows) or the schema only.
- A consistent snapshot: no write lands between the first and the last row of the dump.
- Streaming end to end: the Durable Object holds at most a bounded part of the dump in memory (32 MB generated ahead of the reader), and the browser writes it straight to disk.
- New tables from any feature or downstream project (`usecase/*`) are included with no change to the backup code.

## Non-goals (v1)

- Restore or upload through the UI. A restore tool, if needed, is a separate CLI script like `auth:recover`, designed separately.
- A one-step import into the local dev Durable Object (`.wrangler/state`). The dump is checked with `sqlite3`; turning it into local dev state is manual for now.
- Disaster recovery for production. Durable Object SQLite already has point-in-time recovery (30 days, bookmark API); the backup page says so.
- Scheduled or automatic backups, storage in R2, retention.
- Compression (`.sql.gz`).
- An audit table. The download is logged with `console.log` only.
- Redacting sensitive columns.
- Backing up other Durable Object classes that a project may add (they have their own storage).

## Access

- Every user with `role = 'admin'` (the existing `/api/admin` folder rule plus `administrator()` inside the Durable Object). Members get `403`, anonymous users `401`.
- The admin re-enters their password before every download (see Download flow).
- Or whoever holds the Worker's `BACKUP_EXPORT_CODE`, without signing in (see Export with a code). Only the Cloudflare account owner can set that secret.

## What the dump contains

Tables come from `sqlite_master`, read inside the lock:

| Object | Schema | Rows |
|---|---|---|
| Any table not matched below | yes | yes |
| `_migrations` | yes | yes (so `applyMigrations` does not run the migrations again on the loaded copy) |
| `auth_sessions`, `auth_attempts` | yes | **no** (short-lived data; leaving them out keeps live session hashes out of the file) |
| `sqlite_sequence` | no (SQLite creates it) | yes, as `DELETE FROM sqlite_sequence;` then one `INSERT` per row, like `sqlite3 .dump`, so `AUTOINCREMENT` counters survive |
| `_cf_*` (Cloudflare internal) | no | no |
| `__miniflare_*` (local dev adds `__miniflare_do_name` to every object; not in production or the Vitest pool) | no | no |
| other `sqlite_*` (`sqlite_stat1`, …) | no | no |
| virtual tables (FTS5) | yes (`CREATE VIRTUAL TABLE`) | yes, as `INSERT`s into the virtual table with their `rowid` (an app may compute it), which rebuild its index on load |
| shadow tables of virtual tables (`pragma_table_list` type `shadow`: FTS5's `<name>_data`, `_idx`, `_content`, `_docsize`, `_config`) | no (`CREATE VIRTUAL TABLE` makes them) | no |
| indexes, triggers, views | yes (their `sql` from `sqlite_master`; auto-indexes with `sql IS NULL` are skipped) | – |

The rows excluded are one constant list in the backup module (`ROWLESS_TABLES`), so a project can add its own short-lived tables there.

`password_hash` and the encrypted values in `settings` are dumped as stored. They are only usable with the same `AUTH_PEPPER` and `SETTINGS_KEY`. A copy with other secrets needs `bun run auth:recover` for a login and the secret settings re-entered.

## Modes

The admin picks one per download; the page sends it as `mode` on the download URL.

| Mode | Rows in the file | File name |
|---|---|---|
| `full` (default) | every table except `ROWLESS_TABLES`; `sqlite_sequence` | `backup-<app>-<time>.sql` |
| `schema` | only `_migrations` (without it a loaded copy would run every migration again and fail on the existing tables); no `sqlite_sequence` | `backup-<app>-schema-<time>.sql` |

Both modes carry every table, index, trigger and view, take the same lock, and log `mode`. A schema-only header says `-- Schema only: no table rows except _migrations.` instead of the `Rows of …` line and leaves out the sensitive-data line, since the file holds no data. An unknown `mode` answers `400` "Mode backup tidak dikenal." before the ticket is redeemed, so the ticket stays usable.

## File format

```sql
-- <APP_NAME> database backup
-- Created: 2026-11-13T08:15:02.123Z by <username>
-- Migrations: 0001_auth, 0002_notes, 0003_users_created_at, 0004_settings
-- Rows of auth_sessions, auth_attempts are not included.
-- Contains password hashes and encrypted settings. Keep this file private.
PRAGMA foreign_keys=OFF;
BEGIN TRANSACTION;
CREATE TABLE users (...);
INSERT INTO "users" ("id","username",...) VALUES (1,'admin',...);
...
DELETE FROM sqlite_sequence;
INSERT INTO sqlite_sequence (name, seq) VALUES ('users',3);
CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
...
COMMIT;
```

- Order: tables (schema, then rows, in `sqlite_master` order), then `sqlite_sequence` (one chunk), then indexes, triggers, views in `sqlite_master` order. The `-- Rows of … are not included.` line appears only when such a table exists. Indexes come after the rows so loading is faster.
- Values are turned into SQL literals by SQLite, not by JavaScript, because the JavaScript side cannot tell `1` from `1.0` and loses integers above 2^53. Each column is selected as `CASE typeof(c) WHEN 'real' THEN <real literal> ELSE quote(c) END`: `quote()` gives `NULL`, exact integers, text with `'` doubled, and BLOBs as `X'<hex>'`; reals use `printf('%!.17g', c)` (round-trips, keeps `.0`), with infinities (`printf` writes `Inf` / `-Inf`) mapped to `9e999` / `-9e999` like `sqlite3 .dump`. These functions are allowed in Durable Object SQLite (checked in step 1); the round-trip test is the proof.
- Identifiers in `INSERT` are double-quoted with `"` doubled.
- The file ends with `COMMIT;`. A dump that was cut off (timeout, error) has no `COMMIT;`, so `sqlite3` rolls it back instead of loading half.
- Encoding UTF-8, `\n` line endings.
- File name: `backup-<app>-<YYYYMMDD-HHmmss>.sql` (UTC), `<app>` = `APP_NAME` lowercased with non-`[a-z0-9]` runs replaced by `-`.

## Consistency: the write lock

The dump is read in chunks across many event-loop turns, so other requests run in between. A lock inside `Db` makes the snapshot consistent.

### Rules

- The lock is `WriteLock` in `src/server/lock.ts`, held by `Db` in the private field `#lock` (private fields are not RPC methods). It keeps two in-memory fields: `writers` (write methods currently running) and `held` (a backup holds the lock). `Db.lockOf(db)` (static, so not an RPC method either) hands it to the backup code; tests use the module function `lockOf(instance)` from `@/server/db`, so they never name the class (projects rename it).
- Every `Db` RPC method is either **read** or **write**. A write method's body is wrapped: `return this.#lock.write(() => auth.login(...))`.
- `write(fn)`:
  - While a backup is running, wait for it to end, up to **10 s**. Still running → throw `DbBusy` (message "Sedang membuat backup database. Coba lagi sebentar."). Write methods return different shapes (`Note | null`, `boolean`, `{ error, status }` unions), so the error is thrown rather than returned: it crosses RPC as an `Error` with the same message, and `app.onError` in `src/index.tsx` answers `503 { error }` for it. Non-HTTP callers (`auth:recover`) get the exception.
  - Re-check `held` after every wake-up (a new backup may take the lock between the wake-up and the continuation), then `writers++` in the same synchronous step, run `fn`, `writers--` in `finally`.
- Starting a backup (`acquire()` → `{ release }` or `{ error, status }`):
  - Another backup running → `409` "Backup lain sedang berjalan."
  - Set `held` first (new writes now wait), then wait until `writers === 0`, up to 10 s; timeout → clear `held`, wake waiting writes, `503`. This matters because write methods `await` (password hashing) before their `transactionSync`.
- The object generates the dump up to **32 MB ahead of the reader** (`ByteLengthQueuingStrategy`, `limits.bufferBytes`). The lock ends when the dump is fully generated, which for a database that fits the buffer is well under a second however slowly the admin downloads, or when the client cancels (`cancel()` on the stream), or when generation passes **60 s** from the start. On timeout the stream errors, so the download fails and the file has no `COMMIT;`. Once generation has ended the time limit no longer applies: the rest is only the buffer draining. In all cases waiting writes are woken.
- A database bigger than the buffer holds the lock while the reader catches up, so a slow download makes writes wait (and give `503` after 10 s), and a download that needs more than 60 s fails. Checked in local dev: for a 40 MB database a stopped download was **not** reported back to the object as a cancel; the lock was released by the 60 s timeout. Below the buffer size neither matters.
- Read methods never wait.
- Lock state is in memory. If the Durable Object restarts mid-backup the stream breaks and the lock is gone with it, which is the wanted result.
- No size limit. The 60 s generation timeout is the limit; the page shows the current database size.

### Method classification

Read: `authStatus`, `listUsers`, `userStats`, `adminSettings`, `publicSettings`, `listNotes`, `getNote`, `findPublishedNote`, `backupInfo`, `startBackup` and `startBackupExport` and the streams they return (the backup itself; `startBackupExport` records its code as used while it holds the lock, which nothing else can share).

Write: `register`, `login`, `logout`, `changePassword`, `createUser`, `updateUser`, `deleteUser`, `recoverAdmin`, `authRecoveryAdmins`, `authRecover`, `saveSettings`, `saveNote`, `deleteNote`, `createBackupTicket` (it writes `auth_attempts`).

The lists are `METHOD_KINDS` in `src/server/db.ts`, next to the methods, so a project that adds methods edits that file only. A test compares them with every method on the class (`rpcMethods()`). A method that is in neither list fails the test, so a new feature cannot forget the lock. A second test holds the lock and calls every method over RPC: each write must still be waiting, each read must have answered. Durable Object handlers (`fetch`, `alarm`, `webSocketMessage`, `webSocketClose`, `webSocketError`) are listed the same way but called inside the object, since they are not RPC methods. `db.ts` has a comment stating the rule.

## Download flow

1. The page loads `GET /api/admin/backup` → `{ sizeBytes, tables: [{ name, rows }], excludedRows: ['auth_sessions', 'auth_attempts'] }` (`ctx.storage.sql.databaseSize`, row counts).
2. The admin types their password and presses **Unduh backup**. The page sends `POST /api/admin/backup/ticket` with `{ password }`.
   - Rate limit: the same `auth_attempts` mechanism as login, key `backup:<userId>`, `MAX_ATTEMPTS` per `ATTEMPT_WINDOW`. `429` when exceeded. A correct password clears the key.
   - Wrong password → `400` "Kata sandi salah." No password rehash is written here.
   - Success → `{ ticket }`: 32 random bytes as 64 hex characters (the session token format, so `sessionHash` hashes it). `Db` keeps `sha256(ticket) → { userId, expiresAt }` in memory (`BackupTickets`, `src/features/backup/tickets.ts`), valid **30 s**, single use: any redeem removes it, also one by the wrong admin. Expired tickets are dropped on each ticket call.
   - Asking for a ticket is a write (it updates `auth_attempts`), so while another backup runs it waits like any write (up to 10 s, then `503`).
3. The page navigates to `GET /api/admin/backup/download?ticket=<ticket>` (hidden `<a>` click, so the page stays). The browser handles the download.
   - The ticket must exist, be unexpired, and belong to the user of the current session cookie, who must still be an admin. It is removed on first use, even if the backup then fails. Bad ticket → `403` "Tiket tidak valid atau kedaluwarsa. Ulangi."
   - Then the backup starts (lock rules above). Errors before the first byte are JSON (`409`, `503`, `403`).
   - Response: `200`, `Content-Type: application/sql; charset=utf-8`, `Content-Disposition: attachment; filename="…"`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, body = the stream from `Db`.
   - The route is a `GET` (a link the browser opens), so the existing same-origin check for non-`GET` API requests does not apply to it; the single-use ticket, bound to the session's admin, is what protects it. The ticket request is a `POST` and does get the check.
4. Ticket storage is in memory: a Durable Object restart between steps 2 and 3 loses it and the admin repeats the download. Acceptable.

Because errors at step 3 happen after navigation, the page cannot show them inline. The browser shows the JSON for an error response; the page also tells the admin to retry if the download does not start. (Step 3 errors are rare: a concurrent backup or a slow write.)

## Export with a code

For the web installer's **Backup sekarang**, so an owner can back up an app without signing in to it. The same pattern as admin recovery (`ADMIN_RECOVERY_CODE`).

1. The Cloudflare account owner (the installer, with their token) sets the Worker secret `BACKUP_EXPORT_CODE` to `<expiry, Unix seconds>.<64 hex>`. Setting a secret deploys a new version of the Worker; data is untouched.
2. The browser opens `GET /api/backup/export?code=<code>` (public route; `404` while the Worker has no code).
3. `startBackupExport` compares SHA-256 digests of the given and expected codes, refuses a code that expired or expires more than **1 hour** ahead, then takes the lock as a backup and, while holding it, records the digest in `backup_export_codes` (rows left out of dumps). A used code → `403` "Kode backup salah, sudah dipakai, atau kedaluwarsa." Mode is always `full`.
4. The response is the same stream and headers as the download route, plus `Referrer-Policy: no-referrer`. The dump header names `kode backup (Cloudflare)` as its author.

`/api/version` lists `backup-export` in `capabilities`, so the installer offers the button only to builds that have this route.

## Streaming

- `startBackup(token, ticket)` on `Db` returns `{ stream, fileName }` over RPC (a `ReadableStream<Uint8Array>` nested in an object crosses RPC fine) or an error object. The stream's `pull()` runs inside the Durable Object.
- On the 60 s timeout the object errors the stream; the Worker's reader sees a generic `ReadableStream received over RPC disconnected prematurely`, not the object's message. The response is already streaming by then, so the browser shows a failed download either way.
- The stream uses `ByteLengthQueuingStrategy({ highWaterMark: bufferBytes })`, so the runtime keeps calling `pull()` until 32 MB are queued. Each `pull()` emits one chunk: the header, a table's schema, up to **500 rows** or about **1 MB** of statements, whichever comes first (a statement is never split; one cursor per table, `sql.exec(...).raw()`, kept open across chunks; safe because nothing writes during the lock), `sqlite_sequence`, the trailing objects, `COMMIT;`. Rows are read with `sql.exec(...).raw()`: one string literal per column (see File format), joined into the `INSERT`. Column names come from `PRAGMA table_info`.
- Each chunk is UTF-8 encoded with one `TextEncoder`.
- The Worker route returns the stream as the response body without reading it.

## Logging

One `console.log` line per backup, JSON: `{ event: 'db.backup', userId, username, mode, outcome: 'done' | 'cancelled' | 'timeout' | 'error', bytes, rows, ms }`. Ticket failures are not logged beyond the rate limit.

## HTTP routes

| Route | Access | Purpose |
|---|---|---|
| `GET /api/admin/backup` | admin (folder) | Size and row counts for the page |
| `POST /api/admin/backup/ticket` | admin | Body `{ password }` → `{ ticket }`, or `400`/`429` |
| `GET /api/admin/backup/download?ticket=&mode=full\|schema` | admin | The `.sql` stream, or `400` (unknown mode)/`403`/`409`/`503` JSON |
| `GET /api/backup/export?code=` | public, with the Worker's code | One full `.sql` stream, or `403`/`404`/`409`/`503` JSON |

## Admin UI

- Route `/admin/backup`, nav item "Backup" (icon `DatabaseBackup` from lucide) in `src/admin.tsx`, after "Pengaturan".
- Page `src/features/backup/admin/Backup.tsx`, top to bottom:
  - Heading "Backup database" and a short text: what the file is for (open with sqlite3 / DB Browser, move data to another environment).
  - Note: the file contains password hashes and encrypted settings; store it safely; it only works with the same `AUTH_PEPPER` and `SETTINGS_KEY`.
  - Card "Unduh backup":
    - A collapsed `<details>` whose summary reads "Isi database: N tabel, N baris, <size>" (`sizeBytes`, formatted). Opened, it shows the row count per table, each marked "Struktur + isi" or "Struktur saja". Collapsed by default so the form stays near the top however many tables a project has.
    - A radio group "Isi file" (**Lengkap (struktur + data)**, the default, or **Struktur saja**, each with a one-line hint; the per-table marks follow the choice), a password input (required) and the **Unduh backup** button, disabled while empty and while the ticket request runs. Errors (`400`, `429`, `503`) under the input. On success the password field clears and a status line says "Unduhan dimulai. Jika tidak mulai dalam beberapa detik, ulangi."
  - Note: restoring production after a mistake uses Cloudflare's point-in-time recovery, not this file.
- Indonesian text, same components as the other admin pages. The two static notes (sensitive data, point-in-time recovery) use `role="note"`, not the `Alert` default `role="alert"`, so screen readers do not announce them on load; the password error is the only live alert.

## Tests

- `tests/backup-dump.test.ts`: round trip of seeded data (users, notes, a settings row, a table with REAL/BLOB/NULL/quotes/large integers/emoji, a `WITHOUT ROWID` table with quoted names, a view, a trigger, an index, a `__miniflare_do_name` table; separately an FTS5 table, whose shadow tables stay out
  and whose index answers a search after the load) into a second `Db` object (wiped, then the dump run in one `transactionSync` without the three lines Durable Object SQLite refuses); `sqlite_master`, every row as SQL literals, and `sqlite_sequence` compared. Excluded rows absent, their schema present, no internal names, header and order, chunk size, a cursor kept across event-loop turns, file name.
- `tests/backup-lock.test.ts`: `WriteLock` unit tests (wait then run, `503` after the wait, a backup waits for a running async write, `409`, release after a failing write, re-check after a same-turn release and acquire); every `Db` method listed as read or write, and with the lock held every write waits and every read answers; `503` and a completed waiting write over HTTP.
- `tests/backup-server.test.ts`: ticket class (single use, owner, expiry, cleanup); `backupInfo`; ticket password, rate limit, admin only; the stream (full dump, ticket rules, `401`/`403`, snapshot with no buffer, lock released while a slow reader drains the buffer, time limit does not cut a generated dump, `409`, cancel releases and logs, timeout errors without `COMMIT;` and releases, log fields).
- `tests/backup-routes.test.ts`: `401`/`403` on all three routes, info, ticket `400`/`429`/same-origin, download headers and body, used or unknown ticket `403`, `409` while a download is open.
- Checked by hand (PLAN.md log): the real `sqlite3` CLI loads a dump and refuses a cut-off one; the page and a download in a browser against local dev; 27 MB and 40 MB databases with slow and stopped downloads.
