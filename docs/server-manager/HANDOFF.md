# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **0.5.0 prepared locally (agent stays `0.3.0`, no Go changes):**
  1. **Admin session history deletion** (`servers_0008_session_deletion`, `recordings.ts`, `sessions.ts`, `plugin.ts`, `routes/api/admin/servers/[id]/sessions/{[sid],delete,deletions}.ts`, `SessionHistory.tsx`, `PlayerPage.tsx`):
     - Single delete on every finished history row and on the player page; bulk **Hapus riwayat** dialog with choices `all`, `7`, `30`, or `90` days (counted from `ended_at`). Both also work on **Server yang dihapus** (`/app/servers/deleted`), where **Hapus riwayat** stays visible even when the list is empty and the dialog notes purged rows not shown in the list are included.
     - Admin-only under `/api/admin/**` (`adminAccess` applies; members get `403` even for their own sessions), reusing the existing 10-minute `srv_reauth` password confirmation (`reauthUntil`).
     - Running, resumable, and unexpired pending sessions (`started_at IS NULL OR ended_at IS NULL`) are never deleted: `409` on single delete, skipped with exact count on bulk. Check and delete happen in one `Db` transaction.
     - Confirmation dialog shows the exact server-side count (not capped at the 200-row table), states rows and recordings are deleted permanently while earlier backups still hold the rows (not recordings), and reminds admins to rotate any secrets seen on screen.
     - Deleting removes the `srv_sessions` row at once (so the player refuses direct URLs immediately), records an immutable entry in `srv_history_deletions` (kept in backups, never deletable in the app, keeping copied `server_name`/`user_name`/`actor_name`), and queues unpurged session IDs in `srv_recording_deletes`.
     - One unified alarm path (`purgeRecordings`, `bookPurge`) drains both the daily 90-day purge and admin deletions, capped at `40` R2 subrequests per run, retrying with backoff on R2 errors, and performing a second sweep 5 minutes later for recently ended sessions so late relay flushes never stay behind in R2. Restored backups with missing R2 files answer clearly (`404`) in `recording.ts`.
  2. **RAM and disk sizes on server cards** (`app/format.ts`, `app/Metrics.tsx`, `app/ServerList.tsx`):
     - `MetricsLine` shows CPU as before, plus RAM and main disk with used, total, and percentage (`formatUsage` writes the unit once when both share it). Root mount `/` renders as `Disk utama:` so `/` never sits next to a slash; other mounts keep their paths and truncate cleanly at 360 px (`min-w-0` on grid card).
- **0.4.1** (tag `server-manager/v0.4.1`) is the latest tagged release. Migration `servers_0008_session_deletion` means 0.5.0 cannot be downgraded to 0.4.1. `upgrade.test.ts` proves all rows stay intact from `0.3.2`, `0.4.0`, and `0.4.1`.
- **Agent binaries** in `public/agent/` stay `0.3.0` (`linux/amd64`, `linux/arm64`, `SHA256SUMS`, `VERSION`).
- **Release notes** `## 0.5.0` are in `src/project/release-notes.md`.

## Next

- See [PLAN.md](./PLAN.md) for phase tracking.
- Tag/release `server-manager/v0.5.0` once approved.
- **Try on a real server (not yet tested in production):**
  - Upgrade app from `0.4.1` to `0.5.0` with a backup taken first.
  - Delete one finished session and run bulk **Hapus riwayat** on a real server and on `/app/servers/deleted`, confirming R2 objects disappear and the deletion audit line stays.
  - Verify server cards render cleanly on real phones with various mount names.
  - Previous `0.4.0`/`0.4.1` real-server checks still worth confirming: tokenless `sh -s update` from `0.1.x`/`0.2.0`/`0.3.0`, in-agent guard on `sh -s <token>`, per-grant ordinary Linux accounts, privileged-group warnings, and HTTPS **Perbarui agent** self-update.

## Good to know

- Protocol: `src/features/servers/frames.ts` and `agent/frames.go` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Frame types: 1 hello, 2 metrics, 3 open, 4 data, 5 resize, 6 close, 7 exit, 8 resume, 9 info, 10 update. Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (agent exits 0), 4002 bad frame.
- `agent/` is a Go module, not part of the Worker build. After changing it: bump `agent/VERSION`, run `bun run agent:build`, and commit `public/agent/` with the source.
- Trying the agent locally without root: `WEBSIAP_AGENT_CONFIG=<file> public/agent/websiap-agent-linux-amd64 enroll http://localhost:5173 <token>`, then `... run`. Plain `http` is accepted only for `localhost`/`127.0.0.1`.
- Install test: `bun run agent:test-install` (`agent/test/install.sh`, accepts `APP_URL=http://localhost:<port>`). Needs docker, curl, jq, bun, and (for the `0.2.0` update check) git + go.
- Metrics arrive 30 s after the agent connects; the server page polls `/api/servers/:id` every 30 s (update progress/results reuse this refresh with no new polling).
- Self-update rollback limitation: there is no separate watchdog daemon outside the systemd service, so a binary that passes `<tmp> version` yet crashes inside `run()` before reading `update.json` (or hangs without exiting) cannot roll itself back automatically. `install.sh update` reuses `update.json` + `.prev` when both old and new versions are strict `x.y.z`; when rolling back to `0.1.x`/`0.2.0`, the old agent starts normally without sending a failure report or deleting `update.json`.
- `useradd -m -s /bin/bash <name>` writes `!` (Debian/Ubuntu) or `!!` (RHEL) in `/etc/shadow`, and `adduser --disabled-password` / cloud images write `*` or `!*`; the agent allows any run of only `!`/`*` and refuses locked password hashes (`!<hash>`, `*<hash>`) and whole-field `LK` (after leading `!`/`*`), never matching `LK` inside a hash.
- Self-update refuses HTTP redirects; token-based `install.sh` and `uninstall` both remove any leftover `update.json` and `websiap-agent.prev` (and `.tmp`).
- Pending reinstall credentials have no expiry: they stay valid until promoted on connect, replaced by another enroll, or deleted with the server (`serversConnectAgent` is wrapped in `write(...)` for backup-lock safety).
- `srv_recording_deletes` is kept in backups (not rowless) so a backup taken mid-purge finishes deleting queued R2 chunks; when idle it has 0 rows. `srv_history_deletions` is kept in backups and never deletable in the app.
- A stale online status is corrected by the relay's alarm within 15 minutes (`status.test.ts`).
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- A plugin `alarm` counts as a write method: it must call `ctx.write` at least once per run, or `tests/backup-lock.test.ts` fails.
- Local dev data holds a member account `budi` (password `Budi-Password-123!`) used for browser checks; local only.
- Do not `pkill -f` a pattern that also matches your own shell command line.
- Next release: every release needs its section in `src/project/release-notes.md`. The installer names the R2 bucket `<worker-name>-files`, not `server-manager-recordings`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
