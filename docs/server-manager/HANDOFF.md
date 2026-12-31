# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **0.4.0 prepared locally (agent `0.3.0`):** built two features on top of `0.3.2`:
  1. **Per-grant Linux accounts** (`servers_0005_linux_user`): admins choose per member and per server whether terminals run as an existing ordinary Linux account or explicit `root`. Admins stay `root`; old grants and sessions stay `root`. Changing an account logs the change, clears cached privileged-group warnings, and immediately closes running and resumable sessions via `afterWrite` (`HAS_RIGHTS` checks `g.linux_user = s.linux_user`). Pending sessions and WebSocket claims must agree inside `Db`. Non-root opens are refused both in `POST /api/servers/:id/sessions` and inside `ServerRelay` unless the agent advertised `linux_user` in `hello.caps`. Go agent (`agent/linuxuser.go`, `agent/session.go`) uses pure-Go `/etc/passwd`/`/etc/group`/`/etc/shadow` lookup (`CGO_ENABLED=0`), `SysProcAttr.Credential`, user-owned PTY (`0600`), clean env, `umask 0022`, `FRAME.info` privileged-group reporting, and exit refusal reasons.
  2. **Per-server Perbarui agent button** (`servers_0006_agent_updates`, `FRAME.update`, `agent/update.go`): admin-only with the same 10-minute password confirmation (`srv_reauth`), logged in `srv_agent_updates`, concurrency-locked for 5 minutes per server, gated on `self_update` in `hello.caps`. Downloads only from the app URL in the agent's own config, verifies `SHA256SUMS` and `<tmp> version`, refuses same/older version, saves a `.prev` backup, swaps atomically, exits `1` for systemd `Restart=on-failure`, and rolls back automatically on crash loop (>3 attempts) or 2-minute connect timeout.
- **0.3.2** (tag `server-manager/v0.3.2`) is the latest tagged release. Migrations `servers_0005_linux_user` and `servers_0006_agent_updates` mean 0.4.0 cannot be downgraded to 0.3.2. `upgrade.test.ts` proves all rows from 0.3.2 stay intact (old grants/sessions/access log entries default to `root`).
- **Agent binaries** in `public/agent/` are rebuilt for `0.3.0` (`linux/amd64`, `linux/arm64`, `SHA256SUMS`, `VERSION`) with `src/features/servers/agent-version.ts` updated.
- **Verified locally:** typecheck, `init-project --check`, Go vet/tests, full Vitest suite, root-only `TestUserShellAsRoot` in Docker (`id`, groups, tty owner, `HOME`, `umask`, clean env, `/proc/self/fd`, foreground process cleanup), `agent:test-install` in Debian systemd container, end-to-end systemd self-update + crash-loop rollback in Docker, and Playwright desktop (1280×800) + phone (360×800) browser checks on an isolated copy of local data.
- **Release notes** `## 0.4.0` are in `src/project/release-notes.md`. `src/project/installer.json` still describes root-only terminals (unchanged here).

## Next

1. Review `0.4.0` and release when ready (tag `server-manager/v0.4.0` after updating `src/project/installer.json` if desired).
2. **Try on a real server (not yet tested in production):**
   - Upgrade app from `0.3.2` to `0.4.0` with a backup taken first.
   - Install agent `0.3.0` manually (over SSH, not web terminal) on a real Ubuntu/Debian VPS and a RHEL-like VPS (Rocky/Alma/Fedora).
   - Create an ordinary account with `sudo useradd -m -s /bin/bash <name>`, grant it to a member, open a terminal, run `tmux`/`screen`, verify `id`/`groups`/`$HOME`/tty owner, and test a member in `sudo` or `docker` shows the privileged-group warning in the Akses tab.
   - Change the member's account while a terminal is open and confirm it closes immediately and cannot resume.
   - Test an actual HTTPS self-update via the **Perbarui agent** button once a newer version (> `0.3.0`) is deployed, including checking `srv_agent_updates` and confirming credentials survive.
   - Test a real server where the app is unreachable for >2 minutes during an update, verifying rollback and failure report when connectivity returns.
   - Verify a locked account (`usermod -L` on a hashed-password user) and an expired account (`usermod -e 1`) are refused with clear Indonesian reasons in the browser terminal.
   - Check `../websiap-starterkit-installer/docs/installer/content/server-manager.md` for outdated root-only / disabled-account / deleted-server text.

## Good to know

- Protocol: `src/features/servers/frames.ts` and `agent/frames.go` (binary `[type u8][session u32 BE][payload]`; text `ping`/`pong` only). Frame types: 1 hello, 2 metrics, 3 open, 4 data, 5 resize, 6 close, 7 exit, 8 resume, 9 info, 10 update. Close codes in `relay.ts` (`CLOSE`): 4000 replaced, 4001 revoked (agent exits 0), 4002 bad frame.
- `agent/` is a Go module, not part of the Worker build. After changing it: bump `agent/VERSION`, run `bun run agent:build`, and commit `public/agent/` with the source.
- Trying the agent locally without root: `WEBSIAP_AGENT_CONFIG=<file> public/agent/websiap-agent-linux-amd64 enroll http://localhost:5173 <token>`, then `... run`. Plain `http` is accepted only for `localhost`/`127.0.0.1`.
- Install test: `bun run agent:test-install` (`agent/test/install.sh`, accepts `APP_URL=http://localhost:<port>`). Needs docker, curl, jq.
- Metrics arrive 30 s after the agent connects; the server page polls `/api/servers/:id` every 30 s (update progress/results reuse this refresh with no new polling).
- Self-update rollback limitation: there is no separate watchdog daemon outside the systemd service, so a binary that passes `<tmp> version` yet crashes inside `run()` before reading `update.json` (or hangs without exiting) cannot roll itself back automatically.
- `useradd -m -s /bin/bash <name>` writes `!` (Debian/Ubuntu) or `!!` (RHEL) in `/etc/shadow`, and `adduser --disabled-password` / cloud images write `*` or `!*`; the agent allows any run of only `!`/`*` and refuses locked password hashes (`!<hash>`, `*<hash>`) and whole-field `LK` (after leading `!`/`*`), never matching `LK` inside a hash.
- Self-update refuses HTTP redirects; `install.sh` and `uninstall` both remove any leftover `update.json` and `websiap-agent.prev` (and `.tmp`).
- A stale online status is corrected by the relay's alarm within 15 minutes (`status.test.ts`).
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- A plugin `alarm` counts as a write method: it must call `ctx.write` at least once per run, or `tests/backup-lock.test.ts` fails.
- Local dev data holds a member account `budi` (password `Budi-Password-123!`) used for browser checks; local only.
- Do not `pkill -f` a pattern that also matches your own shell command line.
- Next release: every release needs its section in `src/project/release-notes.md`. The installer names the R2 bucket `<worker-name>-files`, not `server-manager-recordings`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
