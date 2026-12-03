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
- [ ] Servers page (list, add with the command, rename, delete, new token): with phase 3's UI, or earlier if the agent is ready first.

### 2. Agent (Go)
- [x] `agent/` (Go, `coder/websocket`, `creack/pty`): enroll, connect, hello, `ping` every 30 s and drop after 90 s of silence, reconnect with backoff 1–60 s, exit 0 when revoked, PTY sessions (`open/data/resize/close/exit`, at most 32), metrics from /proc every 30 s, `uninstall`. Go tests: frames (same bytes as `frames.ts`), sessions in a real PTY (output, resize, exit code, hang-up), metric parsers.
- [x] `bun run agent:build` → `public/agent/` (amd64, arm64, `SHA256SUMS`, `VERSION`), committed. `/install.sh` route (`install.sh` with the app's origin): checks root/systemd/arch, downloads and verifies, enrolls, writes and starts the systemd unit. `ci:project` runs `go vet` and `go test`.
- [x] Tried locally against `bun run dev` (2026-12-03): enroll, token reuse refused, online with hostname/OS, offline on stop, delete → agent exits 0, app restart → agent reconnects with backoff.
- [x] `install.sh` in a Debian 13 container with systemd against `bun run dev` (2026-12-03): install → online; reinstall with a new token → old agent revoked and exits, new one online; `uninstall` → service, binary, config, unit removed, offline. Repeatable as `bun run agent:test-install`. A real VPS with a deployed app is still to try with the user.

### 3. Terminal in the browser
- [ ] Re-auth: password check, 10 minutes per login session.
- [ ] Browser upgrade: Origin check, session, grant, re-auth, then forward to the relay; relay pairs a browser socket with an agent session.
- [ ] Terminal page: xterm.js, fit and resize, phone key bar, end-of-session message.
- [ ] Idle and maximum time (settings), force close by an admin, `srv_sessions` end reasons.
- [ ] Tests: refusals (no re-auth, wrong Origin, no grant, agent offline), data both ways through the fake agent, idle and max close, force close.

### 4. Access and audit
- [ ] Grants page (admin): give and revoke root access per server, logged.
- [ ] Recording: output chunks to R2 every 10 s or 64 KB, asciicast v2; 90-day retention.
- [ ] Session history and player; a member sees only their own sessions.
- [ ] Tests: recording never contains input, chunk order, access to recordings.

### 5. Metrics and alerts
- [ ] Server list and Ringkasan with the latest metrics and outdated-agent marker.
- [ ] Plugin `alerts`: Telegram settings and secret (after reading `usecase/mailbox`), relay alarm 2 minutes after a drop, down and recovery alerts, alert log.
- [ ] Tests with Telegram mocked.

## Log

- 2026-12-03: Agent binaries are committed in `public/agent/` instead of R2 (user's choice): every deploy and installer release carries them.

- 2026-12-03: Phase 1 done without a page; the API is enough until the agent exists (phase 2).

- 2026-12-03: Shell is always root for now (user's choice); per-user Linux accounts are out of scope.
