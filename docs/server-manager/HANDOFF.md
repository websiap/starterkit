# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **0.6.0 prepared locally (agent bumped to `0.4.0`, no new database migrations):**
  1. **Remote agent removal inside Hapus server** (`agent/uninstall.go`, `agent/frames.go`, `agent/conn.go`, `agent/main.go`, `src/features/servers/frames.ts`, `contract.ts`, `relay-client.ts`, `relay.ts`, `server.ts`, `plugin.ts`, `routes/api/admin/servers/[id].ts`, `routes/api/admin/servers/[id]/update-agent.ts`, `app/ServerActions.tsx`):
     - One shared Go removal implementation (`agent/uninstall.go`) backs both CLI `websiap-agent uninstall` and `FRAME.uninstall = 11` (capability `self_uninstall` in `hello.caps`). The frame carries only `{id}` (no path, command, or URL).
     - Pre-checks run before deleting any file: root UID, running under systemd (remote only), `systemctl` present (remote only), and parent-directory writability (`EROFS`/`EACCES`/`EPERM`) for every existing target file (and `/etc/websiap-agent` parent when removing that dir). Non-systemd runs (such as local tries) refuse cleanly without touching anything.
     - Removal order is retry-safe: temp update/config files → `systemctl disable websiap-agent` → `wants` symlink → unit file → `config.json` → empty `/etc/websiap-agent` (never deletes unrelated files or custom config dirs) → `.prev`/`.prev.tmp`/binary → `systemctl daemon-reload` and `reset-failed`. Remote sends `{id, state: "ok"}` before stopping, waits briefly for `4001`, then stops terminals, queues `systemctl --no-block stop websiap-agent`, resets failed state, and exits `0` so systemd never restarts it.
     - Relay persists `PendingUninstall` in DO storage (surviving hibernation) and matches strictly by `serverId`, `connId`, and `requestId`. Race guards reject concurrent uninstalls (`busy`), active updates (`updating`), pending reinstall credentials (`pending_reinstall`), and updates started during uninstall.
     - UI keeps **Hapus server** as the only entry:
       - Online agent with `self_uninstall`: default-checked **Copot juga agent dari server** checkbox; unchecking preserves immediate delete. Failure keeps the server in the list with plain Indonesian reason, **Coba lagi**, and **Hapus dari aplikasi saja**. Timeout, lost connection, network loss, or unknown 5xx errors report honestly that removal is uncertain (never "belum berhasil dicopot"), with **Coba lagi** and **Hapus dari aplikasi saja**. If the agent confirmed `ok` but deleting the DB row threw (e.g. backup write lock), the route still calls `relay.disconnect()` and returns `removed_not_deleted` (503/500); the dialog shows a dedicated title with **Hapus dari aplikasi saja** and no **Coba lagi**.
       - Offline server or older online agent: no checkbox, shows `sudo websiap-agent uninstall` with a copy button to run over SSH; for an older online agent, also notes that running **Perbarui agent** first enables removal from the app. Deleting stays possible in every case.
       - Warns that the web terminal will be gone (verify SSH or provider console), that programs started from the web terminal can stop too (systemd default `KillMode=control-group`), that Linux accounts/data/other programs are untouched, and that session history stays up to 90 days.
  2. **Earlier 0.5.0 changes** (already released as `server-manager/v0.5.0`): admin session history deletion (`servers_0008_session_deletion`) and RAM/disk sizes on server cards.
- **No new migrations** since `server-manager/v0.5.0` (0.6.0 can be rolled back to 0.5.0 cleanly; starter commits merged since 0.5.0 only touched disabled `mcp`).
- **Agent binaries** in `public/agent/` are `0.4.0` (`linux/amd64`, `linux/arm64`, `SHA256SUMS`, `VERSION`). `src/features/servers/agent-version.ts` matches `0.4.0`.
- **Release notes** `## 0.6.0` are in `src/project/release-notes.md`.

## Next

- See [PLAN.md](./PLAN.md) for phase tracking.
- Tag/release `server-manager/v0.6.0` once approved.
- **Try on a real server (use SSH, not the web terminal):**
  1. Deploy app `0.6.0` (no database migration required).
  2. Connect to a disposable or test Linux server over **SSH** (not the web terminal) and confirm SSH login works reliably before touching the agent.
  3. On a server running agent `0.3.0`, open the server page in the app and verify the **Hapus server** dialog has no checkbox, shows `sudo websiap-agent uninstall` with a copy button, and tells you to run **Perbarui agent** first.
  4. Still keeping SSH open, update the agent from `0.3.0` to `0.4.0` using **Perbarui agent** (or `curl -fsSL https://<app>/install.sh | sudo sh -s update` over SSH). Confirm the server comes back online with version `0.4.0`.
  5. Open **Hapus server**, verify **Copot juga agent dari server** is checked by default, confirm removal, and wait until the server disappears from the list.
  6. Over **SSH**, verify the agent is completely gone: `systemctl status websiap-agent` (inactive/not found), `systemctl is-enabled websiap-agent` (not enabled), `test ! -e /usr/local/bin/websiap-agent && test ! -e /etc/websiap-agent && test ! -e /etc/systemd/system/websiap-agent.service`. Optionally reboot the test server and confirm `websiap-agent` does not start.
  7. Confirm unrelated Linux accounts, data, and services on the test server were untouched, and that session history remains visible under **Server yang dihapus** (`/app/servers/deleted`).
  8. Previous `0.4.x`/`0.5.0` real-server checks still worth confirming when convenient: tokenless `sh -s update` from `0.1.x`/`0.2.0`/`0.3.0`, per-grant ordinary Linux accounts, privileged-group warnings, and admin session history deletion with R2 cleanup.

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
- Metrics arrive 30 s after the agent connects; the server page polls `/api/servers/:id` every 30 s (no new polling for update or uninstall).
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
