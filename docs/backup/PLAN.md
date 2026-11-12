# Database Backup Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step (each step ends with one or more commits named after it, prefix `backup:`).
3. Run `bun install && bun run check && bun run test && bun run build` before continuing. If one of these fails on a clean tree, fix that first.
4. Add short notes under **Log** when a decision changes or something surprising happens.

Rules for every step:
- Keep `check`, `test`, and `build` green at the end of the step.
- New behaviour goes test-first: write the failing test, watch it fail, then implement.
- No `Co-Authored-By` lines in commits.
- No remote deploy, secret change, or push without asking the user.
- Work on `feat/db-backup`. Merging into `main` and then into `usecase/*` branches needs the user's go-ahead.

## Steps

### 0. Preparation
- [x] Grilling session; write SPEC.md and PLAN.md.
- [x] User reviews SPEC and PLAN.

### 1. Spikes (confirm platform behaviour before building on it)
- [x] In the Vitest workers pool: a `ReadableStream` returned from a Durable Object RPC method reaches the Worker, and `pull()` runs inside the object (it can call `ctx.storage.sql`).
- [x] Cancelling the response body in the Worker calls the stream's `cancel()` inside the object. If it does not, the 60 s timeout is the only release path for a dropped download; note it in Log and in SPEC.
- [x] `quote()`, `typeof()`, and `printf('%!.17g', …)` work in Durable Object SQLite; integers above 2^53, `1.0`, infinities, BLOBs, and text with quotes and newlines come out as the SPEC says.
- [x] Names of the `_cf_*` tables in `sqlite_master` in local workerd (so the filter is tested against real names).
- [x] Throwaway code only; delete it at the end of the step. Record results in Log.

### 2. Dump generator (pure-ish, no lock yet)
- [x] `src/features/backup/dump.ts`: `dumpChunks(sql, { appName, username, now, rowlessTables, chunkRows })` as a generator of strings in SPEC order (header, per table schema + rows, `sqlite_sequence`, indexes/triggers/views, `COMMIT;`). `ROWLESS_TABLES = ['auth_sessions', 'auth_attempts']`. File-name helper `backupFileName(appName, now)`.
- [x] Tests (`tests/backup-dump.test.ts`): round trip into a fresh database (test migration with REAL/BLOB/NULL/quotes/large integers, plus real users, notes, settings with a secret), excluded rows absent and schema present, `sqlite_sequence` restored, no `_cf_` names, header and trailing `COMMIT;`, file name format. Decide in this step how the round trip loads the dump (second Durable Object instance executing the statements, or `sqlite3` CLI); note it in Log.

### 3. Write lock and method classification
- [x] In `src/server/db.ts`: `writers`, `backup` state, `write(fn)` (wait up to 10 s, then `503` result), and the backup start/finish hooks per SPEC. Limits (10 s, 60 s) as constructor-overridable fields or module constants the tests can lower.
- [x] Wrap every write method listed in SPEC with `this.write(...)`. Comment in `db.ts` with the rule.
- [x] Tests (`tests/backup-lock.test.ts`): classification of every `Db.prototype` method; a write during a backup waits then succeeds; a write held past the wait limit gets `503`; a backup waits for an in-flight write (one that is still awaiting password hashing); second backup `409`; existing auth, notes, settings, users tests still pass unchanged.

### 4. Backup stream, tickets, RPC
- [x] `src/features/backup/server.ts`: `backupInfo(storage, token)`, `createBackupTicket(storage, env, token, password, tickets)` (admin check, `auth_attempts` key `backup:<userId>`, `verifyPassword` without rehash write, in-memory ticket map of hashes, 30 s, single use), and the stream builder that pulls from `dumpChunks`, enforces the 60 s timeout, releases the lock on done/cancel/timeout/error, and logs the `db.backup` line.
- [x] `Db` RPC: `backupInfo(token)`, `createBackupTicket(token, password)` (write), `startBackup(token, ticket)` (read; takes the lock itself).
- [x] Tests: snapshot (a write sent between two chunks is absent from the dump and present afterwards); `cancel()` releases the lock; timeout errors the stream, leaves no `COMMIT;`, releases the lock; ticket wrong password `400`, `429` after `MAX_ATTEMPTS`, single use, expiry, other admin's ticket `403`; log line fields.

### 5. HTTP routes
- [x] `src/routes/api/admin/backup/index.ts` (`GET` info), `ticket.ts` (`POST`), `download.ts` (`GET`, headers per SPEC, body is the RPC stream unread).
- [x] Tests (`tests/backup-routes.test.ts`): anonymous `401`, member `403` on all three; full flow ticket → download returns the dump with `Content-Disposition`, `Content-Type`, `Cache-Control: no-store`; errors before the first byte are JSON.

### 6. Admin page
- [x] `src/features/backup/admin/Backup.tsx`, `src/routes/admin/backup.tsx`, nav item "Backup" (`DatabaseBackup` icon) after "Pengaturan" in `src/admin.tsx`.
- [x] Card per SPEC: size, row counts (excluded tables marked "struktur saja"), sensitive-data warning, PITR note, password field, Download button, `400`/`429` errors under the field, "Unduhan dimulai…" note.
- [x] Check in a browser against local dev: download starts, file loads with `sqlite3`, wrong password message, a note saved in another tab during a download still saves. Record what was and was not checked in Log.

### 7. Docs
- [x] README: a "Backup" section (what is in the file, the secrets it depends on, PITR for production, `ROWLESS_TABLES` for projects, the read/write rule for new `Db` methods).
- [x] Correct SPEC wherever the build differed; mark Status implemented.
- [x] `docs/starter/SPEC.md`: one line pointing to this spec.

### 8. Merge (only with the user's go-ahead)
- [x] Merge `feat/db-backup` into `main`.
- [ ] Per `usecase/*` branch: wrap that branch's own write methods on its `Db` class (the classification test will fail until they are), add its short-lived tables to `ROWLESS_TABLES` if any, and note any second Durable Object class whose data the backup does not cover.

## Log

- 2026-11-13 (step 0): Decisions from the grilling session: purpose is moving and inspecting data (production recovery stays with PITR); all admins; download only; schema of every table, rows of all but `auth_sessions`/`auth_attempts`; sensitive columns as stored; password re-entry with rate limit; `console.log` only; streaming with an application write lock (writes wait up to 10 s, one backup at a time, 60 s limit, released on done/cancel/timeout); explicit `this.write(...)` plus a classification test; plain `.sql`; page `/admin/backup`; two-step ticket download.
- 2026-11-13 (step 0): Found while writing the SPEC: write methods `await` password hashing before their transaction, so starting a backup must also wait for in-flight writes (`writers === 0`), not only block new ones. Values are formatted with SQLite's `quote()`/`printf` instead of JavaScript, because JavaScript numbers cannot tell `1` from `1.0` and lose integers above 2^53.
- 2026-11-13 (step 0): User approved SPEC and PLAN (commit `c524f72`).
- 2026-11-13 (step 1): A `ReadableStream` returned from a `Db` RPC method reaches the caller and its `pull()` runs inside the object with `this.sql` usable. With `highWaterMark: 0` the transport still pulls one chunk ahead of the reader (`pull 0`, `pull 1` before the first chunk was consumed), so the lock may be held one chunk past a cancel; harmless.
- 2026-11-13 (step 1): Cancel propagates: `reader.cancel()` on the RPC stream, and cancelling a `new Response(stream).body` (what the Worker route returns), both call the object's `cancel()` within 200 ms, with reason `Error: Network connection lost.`. Not yet seen with a real browser closing the download; check in step 6.
- 2026-11-13 (step 1): `quote()`, `typeof()`, `printf('%!.17g')` are allowed in Durable Object SQLite (`sqlite_version()` is not: "not authorized to use function"). Output: `1.0` stays `1.0`, `0.1`, `1.0e-300`, BLOB `X'00FF10'` and empty `X''`, text with `'` and a newline quoted correctly, `9007199254740993` exact. Reading the same integer through JavaScript gave `9007199254740992`, which confirms formatting in SQL. `printf` writes infinities as `Inf` / `-Inf`; the dump maps exactly those two strings (only the real branch can produce them unquoted) to `9e999` / `-9e999`.
- 2026-11-13 (step 1): No `_cf_*` table shows in `sqlite_master` in local workerd (the list was exactly the app's tables, their indexes, and `sqlite_sequence`). The filter stays, since production may differ. Auto-indexes (`sqlite_autoindex_*`) have `sql IS NULL` and are skipped as planned.
- 2026-11-13 (step 2): Rows are read through one cursor per table (`sql.exec(...).raw()`) that stays open across chunks, not `LIMIT/OFFSET` as SPEC first said: no `O(n²)` rescans, and no reliance on an order for tables without a rowid. A test drives the generator with `setTimeout` between chunks and gets the same text; the write lock (step 3) is what keeps the cursor's rows stable. SPEC updated.
- 2026-11-13 (step 2): The round trip loads the dump into a second `Db` object (`idFromName('restore')`, wiped first) with one `sql.exec` inside `transactionSync`, after dropping the three lines Durable Object SQLite refuses (`PRAGMA foreign_keys=OFF;`, `BEGIN TRANSACTION;`, `COMMIT;`) and setting `PRAGMA defer_foreign_keys = ON`. It compares `sqlite_master`, every table's rows as SQL literals, and `sqlite_sequence`.
- 2026-11-13 (step 2): Also checked by hand with the real `sqlite3` CLI (3.54.1): the dump of the test data loads, `integrity_check` ok, `foreign_key_check` empty, `1.0` stays `real`, `9007199254740993` exact, BLOBs, infinities, `sqlite_sequence` (`odd` = 4 after a deleted row), and the `WITHOUT ROWID` table with quoted names. A copy cut off after 3,000 bytes failed to load and left an empty database (no `COMMIT;`, so nothing applied).
- 2026-11-13 (step 2): A column declared `ANY` in a non-`STRICT` table has NUMERIC affinity and stores `1.0` as integer `1`; that is SQLite, not the dump. The test uses an untyped column for the `1.0` case.
- 2026-11-13 (step 2): In the starter, `_migrations` is the first table in `sqlite_master` (created before the migrations run), so it is dumped first. `sqlite_sequence` rows come as one chunk (one row per AUTOINCREMENT table), not split by `chunkRows`.
- 2026-11-13 (step 3): The lock is its own class, `WriteLock` in `src/server/lock.ts`, held in `Db`'s private `#lock` and reached through the static `Db.lockOf(db)`. Neither a `#` field nor a static method is an RPC method, so a Worker cannot call `acquire` over RPC, and the classification test does not see them. The lock is unit-tested without a Durable Object.
- 2026-11-13 (step 3): A busy write throws `DbBusy` instead of returning `{ error, status: 503 }` as SPEC first said: notes methods return `Note | null` and `boolean`, not an error union. `app.onError` maps it to `503 { error }`. Found on the way: an error with a custom `name` crosses RPC with the name prefixed to its message (`"DbBusy: Sedang …"`), so `DbBusy` keeps the default name and `isBusy` compares the message. SPEC updated.
- 2026-11-13 (step 3): Race found by a test: `release()` wakes a waiting write, and an `acquire()` in the same turn takes the lock before the write's continuation runs. The write now re-checks `held` in a loop and does `writers++` in the same synchronous step. `acquire` needs no re-check: while `held` is set no write can start.
- 2026-11-13 (step 3): Tests that hold the lock must take and release it inside `runInDurableObject`; promises and timers created in the test's context and resolved from the object fail with "Cannot perform I/O on behalf of a different Durable Object". Helper `holdLock()` in the test file.
- 2026-11-13 (step 3): Dropped one planned integration test ("a backup waits for a login that is still hashing"): from the test's context the whole login (14 ms) finished before the test's first timer, so polling `writers` could not catch it. Covered instead by the unit test (a backup waits for a write that is awaiting before its transaction) plus the classification test (login waits for the lock). Lock tests ran 5 times in a row green.
- 2026-11-13 (step 3): The read list was checked against the code: `authStatus`, `listUsers`, `userStats`, `adminSettings`, `publicSettings` and the notes reads run only `SELECT`. `applyMigrations` in the constructor writes, but before any request, so it needs no lock.
- 2026-11-13 (step 3): workerd prints `Uncaught (in promise) … Sedang membuat backup database` when a write gives up; it is the runtime logging the rejected RPC call, the Worker still answers 503.
- 2026-11-13 (step 4): Ticket handling is its own class, `BackupTickets` (`src/features/backup/tickets.ts`), held in `Db`'s private `#tickets`. Tickets are 64 hex characters (not base64url as SPEC first said) so `sessionHash` validates and hashes them. A wrong-admin redeem also uses the ticket up. SPEC updated.
- 2026-11-13 (step 4): `auth/server.ts` gained `reserveAttemptKeys(sql, keys)` and `clearAttemptKeys(sql, keys)`; the private login helpers now call them with the same two keys, so login behaviour is unchanged (auth and password tests green). The backup uses key `backup:<userId>`.
- 2026-11-13 (step 4): `createBackupTicket` checks the admin and reserves an attempt in one transaction, verifies the password outside it, then re-checks admin and password hash before clearing the count, the same shape as `login`. Non-string or over-128-character passwords answer the same `400`.
- 2026-11-13 (step 4): Asking for a ticket is a write, so it waits while a backup runs. The `409` test therefore gets its second ticket before starting the first backup. For the UI this means a second admin pressing Download during someone else's backup waits up to 10 s and then gets `503` at the ticket step, not `409`. SPEC says so.
- 2026-11-13 (step 4): `ReadableStream` nested in the returned object (`{ stream, fileName }`) crosses RPC. The table list and row counts for the page come from `tableSizes()` in `dump.ts`, which shares the object filter with the dump. `backupMs` (60 s) moved into `LockLimits` so a test can lower it per object.
- 2026-11-13 (step 4): On timeout the reader in the Worker gets `ReadableStream received over RPC disconnected prematurely` rather than the object's error message; the file has no `COMMIT;` and the lock is free for the next write (tested). workerd also prints the object's error as `Uncaught (in promise)`. Backup and lock tests ran 5 times in a row green; full suite 204 tests.
- 2026-11-13 (step 5): Routes are thin: `index.ts` (`GET`), `ticket.ts` (`POST`, `jsonInput` → `400 Input tidak valid.` for a non-object body), `download.ts` (`GET`, returns `new Response(stream)` with the four headers; `nosniff` added beyond SPEC). The existing `/api/*` middleware already gives `401`/`403` by folder, the same-origin check on `POST`, and `Cache-Control: no-store`. 8 route tests, including `409` for a second download while the first response is still open. Full suite 212 tests, `build` green.
- 2026-11-13 (step 6): Page `src/features/backup/admin/Backup.tsx`, route `src/routes/admin/backup.tsx`, nav "Backup" (`DatabaseBackup`). `BackupInfo` moved to `src/features/backup/contract.ts` so the page imports no server module. The page is three cards and two notes rather than the one card SPEC sketched: notes for sensitive data and PITR, a card with size and per-table rows ("Struktur + isi" / "Struktur saja"), a card with the password form.
- 2026-11-13 (step 6): Checks against local dev (`bun run dev`, real `.wrangler/state` moved aside to the scratchpad and put back after each round): login, `/admin/backup` renders in the dark theme with the nav item; a wrong password shows "Kata sandi salah." under the field (`aria-invalid`, described by the message, announced); the right password clears the field, shows the status line, and the browser fetched the download (server log `done`, 3,444 bytes). curl: ticket then download gives the four headers and a file that loads with `sqlite3` (`integrity_check` ok, notes with quotes intact).
- 2026-11-13 (step 6): Found in local dev, not in tests: miniflare adds a table `__miniflare_do_name` to every Durable Object. It showed in the page's table list and would have been dumped. Now filtered with `_cf_*` and `sqlite_*`; the dump test creates the table and was watched failing without the filter.
- 2026-11-13 (step 6): Screenshot showed `AUTH_PEPPER` / "dan" / `SETTINGS_KEY` stacked on separate lines: `AlertDescription` is a grid, so loose text and `<code>` become rows. Wrapped in one `<p>`. The two static notes got `role="note"`.
- 2026-11-13 (step 6): Load test with 302 notes of 90 KB (27 MB): a full-speed download took 0.54 s. With the original `highWaterMark: 0` a curl download limited to 200 KB/s held the lock as long as it ran, although the object had generated all but the last chunk at once (log: 27,056,428 of 27,057,042 bytes): a note saved meanwhile waited 2 s until the download was stopped, and with 100 KB/s it got `503` after 10 s. The lock length followed the admin's connection, not the work. The user chose a 32 MB generate-ahead buffer (`ByteLengthQueuingStrategy`, `limits.bufferBytes`).
- 2026-11-13 (step 6): After the change, same 27 MB at 2 MB/s (13 s download): the log says `done` after 118 ms, a note saved during the download answered `201` in 47 ms, and the downloaded file loads with `sqlite3` without that note (still a snapshot). At 40 MB (above the buffer) the lock is held while the reader catches up, as designed; but stopping curl after 4 s was not reported to the object as a cancel, and the lock stayed until the 60 s timeout (`outcome: timeout`, 60,013 ms; 40,583,257 bytes generated, so the transport also buffers beyond our 32 MB). Earlier, without the buffer, stopping curl was reported within about 3 s. Recorded in SPEC as a known limit above the buffer size.
- 2026-11-13 (step 6): Tests: the snapshot, cancel, timeout and both `409` tests set `bufferBytes: 1` (otherwise the backup is done at once and nothing holds the lock); two new tests: the lock is released and a write goes through while a reader has read only the first piece, and the time limit does not cut a download whose dump was already generated. RPC can deliver several queued chunks in one `read()`. 214 tests, backup tests 5 times green.
- 2026-11-13 (step 6): Not checked: closing a real browser tab mid-download (curl stopping the transfer was used instead; same TCP close), the light theme, a phone width, production buffering and memory.
- 2026-11-13 (step 7): README: new "Backup" section (file contents, `ROWLESS_TABLES`, loading with `sqlite3`, PITR for production, the write lock, the 32 MB buffer, limits, the classification test), the lock rule in "Layering rules", step 4 of "Add a feature", and "Gotchas", plus `lock.ts`, `features/backup/`, and `docs/backup/` in "Structure". `docs/starter/SPEC.md` got a "Backup" pointer and `/admin/backup` in the admin line.
- 2026-11-13 (step 7): SPEC corrected where the build differed: the summary and the streaming goal (the 32 MB buffer means the object can hold part of the dump), `held` instead of `backup` in the acquire rule, the button label (**Unduh backup**), the page layout (two notes and two cards rather than one card), the buffer in the streaming section, and the Tests section now lists what the four test files actually cover. Status: implemented on `feat/db-backup`, not merged.
- 2026-11-13 (step 8): Merged `feat/db-backup` into `main` with a merge commit (`91dfd73`, `--no-ff`; `main` had not moved, so there were no conflicts). On `main`: `tsc` clean, 214 tests pass, build succeeds. Local only, not pushed. The `usecase/*` merges are still open.
