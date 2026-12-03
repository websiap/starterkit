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
- [ ] `src/project/config.ts`: `disabled: ['notes']`, `areas: 'combined'`; `head.tsx` with `noindex`.

### 1. Foundation: servers, enrollment, relay
- [ ] Read how `catatbareng`/`ruangtim` accept sockets and how a second Durable Object class is declared (wrangler `migrations` v2, `src/durable-objects.ts`, `Cloudflare.Env` in `src/project/env.d.ts`).
- [ ] Plugin `servers`, migration `servers_0001_core`: `srv_servers`, `srv_enroll_tokens`, `srv_grants`, `srv_sessions`.
- [ ] Add/rename/delete a server (admin); one-time token (15 min, single use); enroll route trades it for a secret (hash stored).
- [ ] `ServerRelay` DO: agent upgrade (secret checked by the Worker through `Db`), hello frame, online/offline and last seen written through `Db` RPC, ping auto-response, metrics in the socket attachment.
- [ ] Tests with a fake agent (a WebSocket client in workerd): enrollment refusals (expired, reused, wrong), wrong secret refused, online/offline, delete closes the agent, member cannot see an ungranted server (404).

### 2. Agent (Go)
- [ ] `agent/`: connect, frames, reconnect with backoff, PTY sessions (`open/data/resize/close/exit`), metrics, `enroll`, `uninstall`; Go tests for frames and the session table.
- [ ] `install.sh` served by the app; agent downloads from R2 (`AGENT` bucket); GitHub Actions builds amd64/arm64 and uploads.
- [ ] Try on a real server or a local VM with the user.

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

- 2026-12-03: Shell is always root for now (user's choice); per-user Linux accounts are out of scope.
