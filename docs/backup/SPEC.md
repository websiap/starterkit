# Database Backup Spec

Status: draft 2026-11-13, not implemented. Branch `feat/db-backup`. Steps and build log: [PLAN.md](./PLAN.md).

An admin downloads a plain `.sql` dump of the live database from `/admin/backup`. The dump is a consistent snapshot, streamed from the `Db` Durable Object to the browser while a write lock holds back every write.

## Goals

- A file that loads into an empty SQLite database with `sqlite3 new.db < backup.sql` and reproduces every table, index, and row (except the excluded rows below).
- A file a person can read: plain SQL, one `INSERT` per row.
- A consistent snapshot: no write lands between the first and the last row of the dump.
- Streaming end to end: the Durable Object never holds the whole dump in memory, and the browser writes it straight to disk.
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
| indexes, triggers, views | yes (their `sql` from `sqlite_master`; auto-indexes with `sql IS NULL` are skipped) | – |

The rows excluded are one constant list in the backup module (`ROWLESS_TABLES`), so a project can add its own short-lived tables there.

`password_hash` and the encrypted values in `settings` are dumped as stored. They are only usable with the same `AUTH_PEPPER` and `SETTINGS_KEY`. A copy with other secrets needs `bun run auth:recover` for a login and the secret settings re-entered.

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

- The lock is `WriteLock` in `src/server/lock.ts`, held by `Db` in the private field `#lock` (private fields are not RPC methods). It keeps two in-memory fields: `writers` (write methods currently running) and `held` (a backup holds the lock). `Db.lockOf(db)` (static, so not an RPC method either) hands it to the backup code and to tests.
- Every `Db` RPC method is either **read** or **write**. A write method's body is wrapped: `return this.#lock.write(() => auth.login(...))`.
- `write(fn)`:
  - While a backup is running, wait for it to end, up to **10 s**. Still running → throw `DbBusy` (message "Sedang membuat backup database. Coba lagi sebentar."). Write methods return different shapes (`Note | null`, `boolean`, `{ error, status }` unions), so the error is thrown rather than returned: it crosses RPC as an `Error` with the same message, and `app.onError` in `src/index.tsx` answers `503 { error }` for it. Non-HTTP callers (`auth:recover`) get the exception.
  - Re-check `held` after every wake-up (a new backup may take the lock between the wake-up and the continuation), then `writers++` in the same synchronous step, run `fn`, `writers--` in `finally`.
- Starting a backup (`acquire()` → `{ release }` or `{ error, status }`):
  - Another backup running → `409` "Backup lain sedang berjalan."
  - Set `held` first (new writes now wait), then wait until `writers === 0`, up to 10 s; timeout → clear `backup`, wake waiting writes, `503`. This matters because write methods `await` (password hashing) before their `transactionSync`.
- The object generates the dump up to **32 MB ahead of the reader** (`ByteLengthQueuingStrategy`, `limits.bufferBytes`). The lock ends when the dump is fully generated, which for a database that fits the buffer is well under a second however slowly the admin downloads, or when the client cancels (`cancel()` on the stream), or when generation passes **60 s** from the start. On timeout the stream errors, so the download fails and the file has no `COMMIT;`. Once generation has ended the time limit no longer applies: the rest is only the buffer draining. In all cases waiting writes are woken.
- A database bigger than the buffer holds the lock while the reader catches up, so a slow download makes writes wait (and give `503` after 10 s), and a download that needs more than 60 s fails. Checked in local dev: for a 40 MB database a stopped download was **not** reported back to the object as a cancel; the lock was released by the 60 s timeout. Below the buffer size neither matters.
- Read methods never wait.
- Lock state is in memory. If the Durable Object restarts mid-backup the stream breaks and the lock is gone with it, which is the wanted result.
- No size limit. The 60 s generation timeout is the limit; the page shows the current database size.

### Method classification

Read: `authStatus`, `listUsers`, `userStats`, `adminSettings`, `publicSettings`, `listNotes`, `getNote`, `findPublishedNote`, `backupInfo`, `startBackup` and the stream it returns (the backup itself).

Write: `register`, `login`, `logout`, `changePassword`, `createUser`, `updateUser`, `deleteUser`, `recoverAdmin`, `saveSettings`, `saveNote`, `deleteNote`, `createBackupTicket` (it writes `auth_attempts`).

A test lists every method on `Db.prototype` with its class. A method that is in neither list fails the test, so a new feature cannot forget the lock. A second test holds the lock and calls every method over RPC: each write must still be waiting, each read must have answered. `db.ts` has a comment stating the rule.

## Download flow

1. The page loads `GET /api/admin/backup` → `{ sizeBytes, tables: [{ name, rows }], excludedRows: ['auth_sessions', 'auth_attempts'] }` (`ctx.storage.sql.databaseSize`, row counts).
2. The admin types their password and presses **Download backup**. The page sends `POST /api/admin/backup/ticket` with `{ password }`.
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

## Streaming

- `startBackup(token, ticket)` on `Db` returns `{ stream, fileName }` over RPC (a `ReadableStream<Uint8Array>` nested in an object crosses RPC fine) or an error object. The stream's `pull()` runs inside the Durable Object.
- On the 60 s timeout the object errors the stream; the Worker's reader sees a generic `ReadableStream received over RPC disconnected prematurely`, not the object's message. The response is already streaming by then, so the browser shows a failed download either way.
- Each `pull()` emits one chunk: the header, a table's schema, up to **500 rows** (one cursor per table, `sql.exec(...).raw()`, kept open across chunks; safe because nothing writes during the lock), `sqlite_sequence`, the trailing objects, `COMMIT;`. Rows are read with `sql.exec(...).raw()`: one string literal per column (see File format), joined into the `INSERT`. Column names come from `PRAGMA table_info`.
- Each chunk is UTF-8 encoded with one `TextEncoder`.
- The Worker route returns the stream as the response body without reading it.

## Logging

One `console.log` line per backup, JSON: `{ event: 'db.backup', userId, username, outcome: 'done' | 'cancelled' | 'timeout' | 'error', bytes, rows, ms }`. Ticket failures are not logged beyond the rate limit.

## HTTP routes

| Route | Access | Purpose |
|---|---|---|
| `GET /api/admin/backup` | admin (folder) | Size and row counts for the page |
| `POST /api/admin/backup/ticket` | admin | Body `{ password }` → `{ ticket }`, or `400`/`429` |
| `GET /api/admin/backup/download?ticket=` | admin | The `.sql` stream, or `403`/`409`/`503` JSON |

## Admin UI

- Route `/admin/backup`, nav item "Backup" (icon `DatabaseBackup` from lucide) in `src/admin.tsx`, after "Pengaturan".
- One card:
  - Title "Backup database", short text: what the file is for (open with sqlite3 / DB Browser, move data to another environment).
  - Current size (`sizeBytes`, formatted) and a small table of row counts per table; excluded tables marked "struktur saja".
  - Warning: the file contains password hashes and encrypted settings; store it safely; it only works with the same `AUTH_PEPPER` and `SETTINGS_KEY`.
  - Note: restoring production after a mistake uses Cloudflare's point-in-time recovery, not this file.
  - Password input (required) and the **Download backup** button. Disabled while the ticket request runs. Errors (`400`, `429`) under the input. On success the password field clears and a short note says "Unduhan dimulai. Jika tidak mulai, ulangi."
- Indonesian text, same components as the other admin pages. The two static notes (sensitive data, point-in-time recovery) use `role="note"`, not the `Alert` default `role="alert"`, so screen readers do not announce them on load; the password error is the only live alert.

## Tests

- Dump round trip: seed users, notes, settings (including a secret), and a BLOB/REAL/NULL/quote-heavy test table through a test migration; dump; load into a fresh SQLite (inside the Workers pool: a second Durable Object instance running the dump with `sql.exec` per statement, or the `sqlite3` CLI if the pool cannot); compare every table's rows and `sqlite_master` entries. Excluded rows are absent, their schema present; `sqlite_sequence` matches.
- File shape: header lines, ends with `COMMIT;\n`, no `_cf_` names.
- Lock: a write started during a backup waits and then succeeds; a write held longer than 10 s gets `503`; a backup waits for an in-flight write; a second backup gets `409`; `cancel()` releases the lock; the 60 s timeout errors the stream and releases the lock (fake timers or an injectable clock and limits).
- Snapshot: a write issued between two chunks is not in the dump and is in the database afterwards.
- Classification: every `Db.prototype` method is in exactly one list.
- Ticket: wrong password `400`; rate limit `429` after `MAX_ATTEMPTS`; a ticket works once; expired ticket `403`; ticket of another admin `403`; member `403` on all three routes; anonymous `401`.
- Response headers on download.
