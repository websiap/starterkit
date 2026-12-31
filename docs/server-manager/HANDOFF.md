# server-manager Handoff

Rewrite this file at the end of every session.

## Where the work stands

- **0.4.1 prepared locally (agent stays `0.3.0`, no Go changes):** fixes the manual agent-update fault where running `Perintah pemasangan baru` inside the web terminal stopped the old agent (`exit 0` after close `4001`), killed `install.sh` with the cgroup, consumed the token, and left `config.json` unchanged with the server offline.
  1. **Tokenless update mode** (`src/features/servers/install.sh`): `curl -fsSL <origin>/install.sh | sudo sh -s update` checks `config.json` exists and matches the script's origin (on mismatch, names both addresses and suggests opening the app at `cfg_url` if it is also the app's address; leaves agent unchanged), checks the systemd unit exists, downloads into a temp directory on `/usr/local/bin`'s filesystem, verifies SHA-256 and `<tmp> version`, exits harmlessly if already on that version and running, reuses agent `0.3.0`'s startup rollback (`update.json` + `.prev`) when both versions are `x.y.z`, atomically replaces the binary, removes the temp directory, prints a notice before restart, and runs `systemctl --no-block restart websiap-agent`. Works from web terminal and SSH, from agents `0.1.x`, `0.2.0`, and `0.3.0`.
  2. **In-agent guard for token installs** (`src/features/servers/install.sh`): `sh -s <token>` refuses to run before downloading, modifying anything, or consuming the token when `/proc/self/cgroup` contains `websiap-agent.service` or any ancestor PID matches `websiap-agent` (`comm` or `exe`, catching `sudo` with `pam_systemd` and `tmux` in web terminal).
  3. **Pending secret on reinstall** (`servers_0007_pending_secret`, `server.ts`, `routes/api/agent/enroll.ts`, `routes/api/agent/connect.ts`, `relay.ts`): reinstall stores the new SHA-256 hash in `pending_secret_hash` with **no expiry** (so a reboot after a half-finished install that wrote `config.json` never gets 401); the old credential stays active (also across restarts) until an agent connects with the pending secret. A second enroll replaces the pending secret; deleting the server invalidates both. On `GET /api/agent/connect`, `Db` atomically promotes the pending secret; only on that switch does `ServerRelay.acceptAgent` close the old socket with `4001` and end old terminals (`agent_lost`) before accepting the new socket, keeping `watch`/`alarm` state intact.
  4. **UI copy & recovery guidance** (`ServerPage.tsx`, `ServerActions.tsx`, `ServerDialogs.tsx`, `AccessPanel.tsx`, `update-agent.ts`, `enroll.ts`): renamed menu item to **Pasang ulang agent** with visible warnings not to run it in the app's terminal; outdated agents without `self_update` show the copyable `sh -s update` command (keeping the **Perbarui agent** button for `self_update` agents); offline enrolled servers show step-by-step SSH/console recovery instructions.
- **0.4.0** (tag `server-manager/v0.4.0`) is the latest tagged release. Migration `servers_0007_pending_secret` means 0.4.1 cannot be downgraded to 0.4.0. `upgrade.test.ts` proves all rows stay intact from both `0.3.2` and `0.4.0`.
- **Agent binaries** in `public/agent/` stay `0.3.0` (`linux/amd64`, `linux/arm64`, `SHA256SUMS`, `VERSION`).
- **Release notes** `## 0.4.1` are in `src/project/release-notes.md`.

## Next

1. Review `0.4.1` and release when ready (tag `server-manager/v0.4.1`).
2. **Try on a real server (not yet tested in production):**
   - Upgrade app from `0.4.0` to `0.4.1` with a backup taken first.
   - Run `curl -fsSL https://<app>/install.sh | sudo sh -s update` on a real server running agent `0.1.x` or `0.2.0`, both inside the app's web terminal (confirming the server comes back online with `0.3.0` and the same credential) and over SSH.
   - Run `sh -s update` a second time on `0.3.0` inside the web terminal and confirm it exits harmlessly without closing the terminal.
   - Try running `sh -s <token>` inside the app's web terminal (including via `sudo` with `pam_systemd` and inside `tmux`) and confirm it refuses without consuming the token or disconnecting the server.
   - Reinstall via SSH or VPS provider console on a real server, and verify an interrupted reinstall leaves the old agent running and reconnectable.
   - Recover a real server that was previously cut off (offline) by generating a **Pasang ulang agent** command and running it over SSH or the VPS provider console; confirm grants and session history remain.
   - Previous `0.4.0` real-server checks still worth confirming: per-grant ordinary Linux accounts on Ubuntu/Debian and RHEL-like VPSs, privileged-group warnings, account-change disconnect, HTTPS **Perbarui agent** self-update once a version newer than `0.3.0` ships, >2 min unreachable rollback, and locked/expired account refusal messages.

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
- A stale online status is corrected by the relay's alarm within 15 minutes (`status.test.ts`).
- Writes to the app API with curl need `Origin` and `Content-Type: application/json`, even a POST without a body (415 otherwise).
- A plugin `alarm` counts as a write method: it must call `ctx.write` at least once per run, or `tests/backup-lock.test.ts` fails.
- Local dev data holds a member account `budi` (password `Budi-Password-123!`) used for browser checks; local only.
- Do not `pkill -f` a pattern that also matches your own shell command line.
- Next release: every release needs its section in `src/project/release-notes.md`. The installer names the R2 bucket `<worker-name>-files`, not `server-manager-recordings`.
- Local tests print "Missing required secrets" from wrangler; harmless (tests get fixed values).
