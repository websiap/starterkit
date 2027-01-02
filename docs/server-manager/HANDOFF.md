# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **Date:** 2027-01-02. Branch `usecase/server-manager` (ahead of `server-manager/v0.6.0`, no new database migrations, agent unchanged at `0.4.0`).
- **0.6.1 prepared locally (mobile table cards):**
  - Made the two plain tables owned by this project's plugins readable on phones at 360 px without sideways scrolling, while keeping the desktop layout (`sm` and up) unchanged:
    - `src/features/servers/app/SessionHistory.tsx`: session history on `/app/servers/:id?tab=riwayat` and `/app/servers/deleted` renders stacked cards below `sm` (`divide-y sm:hidden`) with user name, server name (deleted view), Linux account badge, start/end times, status/reason, playback link (or "Rekaman dihapus"), and admin delete button; long names wrap cleanly (`break-words` / `break-all`). The deletion log list items also wrap (`break-words`).
    - `src/features/alerts/admin/AlertsPage.tsx`: alert log on `/admin/alerts` renders stacked cards below `sm` (`divide-y sm:hidden`) with event label, Telegram status badge, timestamp, server link, and error text; long server names and error messages wrap cleanly.
  - Verified with headless Chromium screenshots at 360 px and 1280 px (mocked local rows with long names; no real server commands sent) saved in `~/.cache/websiap-tables-server-manager/`: document and container widths fit 360/360 with zero sideways scroll, all actions remain reachable, and 1280 px keeps the original tables.
  - Release notes `## 0.6.1` added to `src/project/release-notes.md`.
- **Previous 0.6.0** (tagged `server-manager/v0.6.0`): remote agent removal inside Hapus server (`agent/uninstall.go`, `FRAME.uninstall = 11`, capability `self_uninstall`). Agent binaries in `public/agent/` are `0.4.0`; `src/features/servers/agent-version.ts` matches `0.4.0`.
- **No starter files edited** (`bun run init-project --check` passes).
- **Checks:** `bun run check`, `bun run init-project --check`, and `bun run test --maxWorkers=2 --testTimeout=20000 --hookTimeout=30000` run before committing (see latest run in git commit history / session report).

## Next

- See [PLAN.md](./PLAN.md) for phase tracking.
- Tag/release `server-manager/v0.6.1` once approved (note: no push/tag/release has been run from this session).
- **Real-server checks still pending from 0.6.0 (use SSH, not the web terminal):**
  1. Deploy app `0.6.1` (no database migration required).
  2. Connect to a disposable or test Linux server over **SSH** and confirm SSH login works reliably before touching the agent.
  3. On a server running agent `0.3.0`, open **Hapus server** and verify no checkbox, `sudo websiap-agent uninstall` copy command, and prompt to run **Perbarui agent** first.
  4. Update the agent from `0.3.0` to `0.4.0` via **Perbarui agent** (or `curl -fsSL https://<app>/install.sh | sudo sh -s update` over SSH). Confirm it comes back online at `0.4.0`.
  5. Open **Hapus server**, verify **Copot juga agent dari server** is checked by default, confirm removal, and wait until the server disappears from the list.
  6. Over **SSH**, verify `systemctl status websiap-agent` (inactive/not found), `systemctl is-enabled websiap-agent` (not enabled), and `/usr/local/bin/websiap-agent`, `/etc/websiap-agent`, `/etc/systemd/system/websiap-agent.service` are absent. Optionally reboot to confirm it does not start.
  7. Confirm unrelated Linux accounts, data, and services are untouched, and session history remains visible under **Server yang dihapus** (`/app/servers/deleted`).

## Good to know

- Protocol: `src/features/servers/frames.ts` and `agent/frames.go` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Frame types: 1 hello, 2 metrics, 3 open, 4 data, 5 resize, 6 close, 7 exit, 8 resume, 9 info, 10 update, 11 uninstall. Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (agent exits 0), 4002 bad frame.
- Capabilities in `hello.caps`: `linux_user`, `self_update`, `self_uninstall`.
- `agent/` is a Go module, not part of the Worker build. After changing it: bump `agent/VERSION`, run `bun run agent:build`, and commit `public/agent/` with the source.
- Trying the agent locally without root: `WEBSIAP_AGENT_CONFIG=<file> public/agent/websiap-agent-linux-amd64 enroll http://localhost:5173 <token>`, then `... run`. Plain `http` is accepted only for `localhost`/`127.0.0.1`. Remote uninstall refuses to run in this non-systemd mode without deleting anything.
- Install test: `bun run agent:test-install` (`agent/test/install.sh`, accepts `APP_URL=http://localhost:<port>`). Needs docker (with `--privileged`), curl, jq, bun, and (for the `0.2.0` / `0.3.0` update checks) git + go.
- `update-agent` requires the 10-minute password confirmation (`srv_reauth`); `DELETE /api/admin/servers/:id` (with or without `?uninstall=1`) does not ask for the password again.
- The systemd unit uses systemd's default `KillMode=control-group`, so stopping `websiap-agent` terminates all processes in its cgroup (including `tmux`, `screen`, and `nohup` started inside the web terminal).
- Pending reinstall credentials have no expiry: they stay valid until promoted on connect, replaced by another enroll, or deleted with the server (`serversConnectAgent` is wrapped in `write(...)` for backup-lock safety).
- `srv_recording_deletes` and `srv_history_deletions` are kept in backups; `purgeRecordings` drains R2 deletions at 40 ops/run with retry backoff and a 5-minute second sweep.
- Metrics arrive 30 s after the agent connects; the server page polls `/api/servers/:id` every 30 s.
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
