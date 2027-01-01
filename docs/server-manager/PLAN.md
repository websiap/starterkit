# server-manager Plan and Tracking

Spec: [SPEC.md](./SPEC.md). Update this file in the same commit as the work it tracks.

## How to resume

1. Read [HANDOFF.md](./HANDOFF.md), then SPEC.md, then the first unchecked step below.
2. `git log --oneline` shows the last finished step.
3. Run `bun install && bun run check && bun run test` before continuing.
4. Add short notes under **Log** when a decision changes.

Rules for every step:
- Keep `check` and `test` green at the end of the step.
- No remote deploy, secret change, or push without asking the user.
- Starter layering: `contract.ts` → `server.ts` → `plugin.ts` RPC → thin routes. RPC names start with the plugin's name.
- Before building a piece, look for it on `main` and in other `usecase/*` branches (AGENTS.md, "Reuse before building").

## Steps

### 0. Preparation
- [x] Design interview with the user, decisions in SPEC.md (2026-12-03).
- [x] Worktree `../websiap-starterkit-server-manager`, branch `usecase/server-manager` from `main`; `bun run init-project server-manager --app-name "Server Manager"` (Worker `server-manager`, class `ServerManagerDb`).
- [x] `src/project/config.ts`: `disabled: ['notes']`, `areas: 'combined'`; `head.tsx` with `noindex`.

### 1. Foundation: servers, enrollment, relay
- [x] Read how `catatbareng`/`ruangtim` accept sockets and how `ai-agent-meal-helper` declares its second Durable Object class (`Chat`): wrangler binding + migration `v2`, `src/durable-objects.ts`, `src/project/env.d.ts`.
- [x] Plugin `servers`, migration `servers_0001_core`: `srv_servers`, `srv_enroll_tokens` (rowless), `srv_grants`. `srv_sessions` comes with phase 3.
- [x] Admin API: add (`POST /api/admin/servers`, answers the install command once), rename, delete, new token (`POST /api/admin/servers/:id/token`). `GET /api/servers` lists what the user may reach. No page yet.
- [x] Agent API (`serverApi` prefix `/api/agent`): `POST enroll` trades the token for `<serverId>.<secret>` (hash stored, older agent disconnected); `GET connect` checks the secret and forwards the upgrade to the relay.
- [x] `ServerRelay` (`relay.ts`): one agent socket per server (a new one replaces the old, close 4000), hello frame → online with hostname/OS/arch/version, offline on close (not for a replaced or revoked socket), `ping`→`pong` auto-response, `disconnect()` (close 4001) on delete and re-enroll. Frames in `frames.ts`. Metrics frames are ignored until phase 5.
- [x] Tests (`servers.test.ts`, 8): admin-only writes, member sees only granted, token single use and expiry, only hashes stored, bad secret refused, online/offline, ping, bad frames closed, replacement keeps online, re-enroll and delete disconnect.
- [x] Servers page (list, add with the command, rename, delete, new token): done in phase 3.

### 2. Agent (Go)
- [x] `agent/` (Go, `coder/websocket`, `creack/pty`): enroll, connect, hello, `ping` every 30 s and drop after 90 s of silence, reconnect with backoff 1–60 s, exit 0 when revoked, PTY sessions (`open/data/resize/close/exit`, at most 32), metrics from /proc every 30 s, `uninstall`. Go tests: frames (same bytes as `frames.ts`), sessions in a real PTY (output, resize, exit code, hang-up), metric parsers.
- [x] `bun run agent:build` → `public/agent/` (amd64, arm64, `SHA256SUMS`, `VERSION`), committed. `/install.sh` route (`install.sh` with the app's origin): checks root/systemd/arch, downloads and verifies, enrolls, writes and starts the systemd unit. `ci:project` runs `go vet` and `go test`.
- [x] Tried locally against `bun run dev` (2026-12-03): enroll, token reuse refused, online with hostname/OS, offline on stop, delete → agent exits 0, app restart → agent reconnects with backoff.
- [x] `install.sh` in a Debian 13 container with systemd against `bun run dev` (2026-12-03): install → online; reinstall with a new token → old agent revoked and exits, new one online; `uninstall` → service, binary, config, unit removed, offline. Repeatable as `bun run agent:test-install`. A real VPS with a deployed app is still to try with the user.

### 3. Terminal in the browser
- [x] Re-auth: `POST /api/servers/reauth` checks the password (attempt key `servers-reauth:<userId>`, login limits) and stores `srv_reauth` per login session (FK to `auth_sessions`, so logout drops it) for 10 minutes. Users without a password (Google-only) cannot open terminals.
- [x] Two-step open (a browser cannot read why a WebSocket handshake failed): `POST /api/servers/:id/sessions` checks access, re-auth (`code: 'reauth'`), and that the agent is online, then records a pending session; `GET /api/servers/:id/terminal?session=&cols=&rows=` (same Origin only) claims it within a minute and the relay takes the socket. Migration `servers_0002_sessions` (`srv_sessions`, `srv_reauth`).
- [x] Relay: bytes both ways, resize, exit (text event), idle and maximum time in one alarm (settings `servers.idleMinutes` 30, `servers.maxHours` 8), force close by an admin (`POST /api/admin/servers/:id/sessions/:sid/close`), every terminal closed when the agent drops or is replaced; each end recorded with its reason. A new hello also ends sessions left open in `Db`.
- [x] Pages: `/app/servers` (cards, admin actions), `/app/servers/:id` (Ringkasan, running sessions, force close), `/app/servers/:id/terminal` (xterm.js full screen, password dialog, phone key bar with sticky Ctrl/Alt, reconnect).
- [x] Tests (`terminal.test.ts`, 8): re-auth, refusals (not granted, offline, other Origin, claimed twice), data both ways and resize and exit, page close hangs up, force close admin-only, agent drop closes all, idle and maximum with a fake clock. Checked in Chromium (Playwright) against a real agent in Docker: desktop and phone, no console errors.

### 4. Access and audit
- [x] Grants page (admin): give and revoke root access per server, logged.
- [x] Recording: output chunks to R2 every 10 s or 64 KB, asciicast v2; 90-day retention.
- [x] Session history and player; a member sees only their own sessions.
- [x] Tests: recording never contains input, chunk order, access to recordings.

### 5. Metrics and alerts
- [x] Server list and Ringkasan with the latest metrics and outdated-agent marker.
- [x] Plugin `alerts`: Telegram settings and secret (after reading `usecase/mailbox`), relay alarm 2 minutes after a drop, down and recovery alerts, alert log.
- [x] Tests with Telegram mocked.

### 6. Sessions that survive a lost connection
- [x] Browser side: the relay keeps the session for 10 minutes and the page resumes it (SPEC, "Terminal sessions"). No agent change.
- [x] Agent side (agent 0.2.0): the agent keeps its shells while its own connection is down, and the relay resumes them after the hello (SPEC, "Terminal sessions"). Needs the new agent on every server.
- [x] Agent: read-only mounts left out of the disk metrics.

### 7. Per-grant Linux accounts and Perbarui agent (0.4.0)
- [x] Per-grant Linux accounts (`servers_0005_linux_user`): ordinary account or explicit root per member per server; old grants stay root; account changes close running and resumable sessions immediately via `afterWrite`; claim and pending session must agree; capability-gated (`linux_user` in `hello.caps`) in both API and relay.
- [x] Agent 0.3.0 (`agent/linuxuser.go`, `agent/session.go`): pure-Go `/etc/passwd`, `/etc/group`, `/etc/shadow` lookup (`CGO_ENABLED=0`), `SysProcAttr.Credential`, user-owned PTY (`0600`), clean env, `umask 0022`, privileged-group warning (`FRAME.info`), refusal reason in `exit`, verified as root in Docker.
- [x] Per-server **Perbarui agent** (`servers_0006_agent_updates`, `FRAME.update`, `agent/update.go`): admin-only with `srv_reauth`, capability-gated (`self_update`), downloads only from config URL, verifies SHA-256 and `version`, atomic swap + `.prev` backup + systemd `Restart=on-failure`, automatic crash-loop/timeout rollback, verified end-to-end with real systemd in Docker.
- [x] Upgrade test from `server-manager/v0.3.2` through both new migrations (`upgrade.test.ts`), release notes `## 0.4.0`.

### 8. Safe manual agent update and pending reinstall credential (0.4.1)
- [x] Reproduced the real fault in Docker with agent `0.2.0` (built from `server-manager/v0.3.2`) inside a web terminal WebSocket (`4006` close, agent exited `0`, cgroup killed `install.sh`, binary updated but `config.json` unchanged, token consumed, server permanently offline).
- [x] Added tokenless `sh -s update` mode to `install.sh` (verifies config + origin + systemd unit, downloads to `/usr/local/bin` filesystem, checks SHA-256 and `version`, idempotent on latest version, reuses agent `0.3.0` rollback via `update.json` + `.prev`, atomic swap, `systemctl --no-block restart websiap-agent`).
- [x] Added in-agent guard to token-based `install.sh` (`/proc/self/cgroup` + ancestor process walk) refusing before touching disk or consuming the token.
- [x] Added `servers_0007_pending_secret` (append-only, `pending_secret_hash` only with no expiry so a reboot after a half-finished install never gets 401) and atomic credential promotion on `GET /api/agent/connect`; old agent stays alive until new connects, then gets `4001` and old terminals end (`agent_lost`) without closing the new socket or clearing `watch`/`alarm`.
- [x] Updated UI wording and recovery instructions (`ServerPage`, `ServerActions`, `ServerDialogs`, `AccessPanel`, `update-agent.ts`, `enroll.ts`), tests (`servers.test.ts`, `update-agent.test.ts`, `upgrade.test.ts`, `agent/test/install.sh`), and `SPEC.md`.
- [x] Verified Worker tests, upgrade test from `0.4.0`, Docker systemd install checks `(a)`–`(e)`, and desktop/phone Chromium screenshots on an isolated state copy.

### 9. Session history deletion and RAM/disk card sizes (0.5.0)
- [x] Migration `servers_0008_session_deletion` (`srv_history_deletions` immutable audit log kept in backups, `srv_recording_deletes` durable R2 deletion queue) and `SPEC.md` updated.
- [x] Admin-only routes under `/api/admin/servers/:id/sessions/` (`DELETE [sid]`, `GET`/`POST delete`, `GET deletions`) supporting both server IDs and `deleted`, reusing `srv_reauth` (`reauthUntil`), refusing active sessions (`409` on single, skipped with count on bulk), and returning exact server-side preview counts.
- [x] Unified `purgeRecordings` alarm path for both daily 90-day purge and admin deletions: bounded to 40 R2 ops per run, retry backoff on R2 errors, and a 5-minute second sweep for recently ended sessions so late relay flushes never remain in R2; clear 404 message in `recording.ts` when a restored backup lacks R2 files.
- [x] UI (`SessionHistory.tsx`, `PlayerPage.tsx`): single delete button on finished rows and player toolbar, **Hapus riwayat** dialog with exact count, skipped count, permanent/backup/secret warnings, re-auth prompt, and small read-only **Riwayat penghapusan** log below the list.
- [x] Server card metrics (`format.ts`, `Metrics.tsx`, `ServerList.tsx`): RAM and main disk show used/total and percentage with unit once when matching, `Disk utama:` for `/` and preserved paths for other mounts, truncating long mounts at 360 px with `min-w-0` and zero horizontal scroll.
- [x] Tests (`history-delete.test.ts`, `format.test.ts`, `upgrade.test.ts` from `0.4.1`), Chromium desktop/360 px light/dark check on an isolated state copy, and `0.5.0` release notes. Released as `server-manager/v0.5.0`.

### 10. Remote agent uninstall on server delete (0.6.0)
- [x] Shared Go removal (`agent/uninstall.go`, `agent/main.go`, `agent/conn.go`, `agent/frames.go`, `agent/VERSION` `0.4.0`), rebuilt `public/agent/` binaries and `src/features/servers/agent-version.ts`.
- [x] Protocol (`FRAME.uninstall = 11`, `CAP_SELF_UNINSTALL = 'self_uninstall'`), `ServerRelay` hibernation-safe correlation (`serverId` + `connId` + `requestId`) and race guards, `Db` read guard (`serversCheckUninstall`, no migration), `DELETE /api/admin/servers/:id?uninstall=1`, `update-agent` conflict check.
- [x] UI (`ServerActions.tsx`): single **Hapus server** entry, default-on **Copot juga agent dari server** checkbox when online & supported, honest uncertain/failure states with **Coba lagi** and **Hapus dari aplikasi saja**, SSH `sudo websiap-agent uninstall` copy command for offline/old agents, and `KillMode=control-group` warning.
- [x] Tests (`agent/uninstall_test.go`, `agent/frames_test.go`, `src/features/servers/uninstall.test.ts`, `agent/test/install.sh`), `SPEC.md`, and `0.6.0` release notes.

## Log

- 2027-01-01: Prepared `0.6.0` locally with agent `0.4.0` (no new migrations): remote agent uninstall inside **Hapus server** with shared Go removal, `FRAME.uninstall` + `self_uninstall` cap, hibernation-safe relay matching, race guards, and SSH fallback for offline/older agents.

- 2027-01-01: Prepared `0.5.0` locally (no agent Go changes, stays `0.3.0`): admin deletion of session history (single and bulk with `all`/7/30/90 days, exact server counts, active-session guards, `srv_reauth`, immutable `srv_history_deletions` audit log, unified `srv_recording_deletes` alarm queue with backoff and late-chunk re-sweep) and RAM/disk used/total sizes on server cards.

- 2027-01-01: Prepared `0.4.1` locally (no agent Go changes, stays `0.3.0`): reproduced the web-terminal reinstall cutoff with agent `0.2.0`, added tokenless `install.sh update` (with helpful dual-origin mismatch message), in-agent guard for token installs, pending secret without expiry and atomic switch on connect, plain Indonesian UI separation (**Perbarui agent** vs **Pasang ulang agent**) with offline recovery guidance.

- 2026-12-31: Prepared `0.4.0` locally with agent `0.3.0` (per-grant Linux accounts + **Perbarui agent** button with rollback). Verified Worker tests, Go tests (including root PTY test in Docker), `agent:test-install`, real systemd self-update/rollback in Docker, and Playwright desktop/mobile browser checks on an isolated data copy.

- 2026-12-30: Released `server-manager/v0.3.1` (`2fe053ff`). Terminals end at once when their login session or access is gone (`login_hash`, migration `servers_0004_login`, `afterWrite`); before, a disabled account kept its open root shells. History of deleted servers opens again for admins.

- 2026-12-23: Released `server-manager/v0.3.0` (phase 6, agent side, with agent 0.2.0).

- 2026-12-23: Phase 6, agent side. Sessions moved from socket attachments to the relay's storage: a deploy drops all sockets without close events. Output is counted in bytes on both sides, so the agent sends again exactly what a restarted relay had not saved.

- 2026-12-23: Released `server-manager/v0.2.1`: opening a terminal offers to continue this login session's running ones.

- 2026-12-23: Released `server-manager/v0.2.0` (phase 6, browser side, and the question before leaving a connected terminal).

- 2026-12-22: Phase 6, browser side. The relay tracks its pages itself instead of asking `getWebSockets`: the runtime drops a closed socket from there before the close event arrives.

- 2026-12-03: Phase 5 done. Bot token as an encrypted starter setting instead of a Worker secret (editable by an admin, as mailbox does). The relay's alarm also reconciles a stale online status. `AGENT_VERSION` lives in a generated `agent-version.ts`: the browser cannot import `agent/VERSION?raw` (in dev `/agent/VERSION` is answered by the static file in `public/agent/`).

- 2026-12-03: Phase 4 done. Recordings are purged by the `servers` plugin's `alarm` (no R2 lifecycle rule); the alarm reads under `ctx.write` so it always takes the backup lock (`tests/backup-lock.test.ts`).

- 2026-12-03: Agent 0.1.1: the shell starts in root's home (systemd gives the agent no $HOME).

- 2026-12-03: Agent binaries are committed in `public/agent/` instead of R2 (user's choice): every deploy and installer release carries them.

- 2026-12-03: Phase 1 done without a page; the API is enough until the agent exists (phase 2).

- 2026-12-03: Shell is always root for now (user's choice); per-user Linux accounts are out of scope.
