# server-manager Spec

Manage Linux servers from the browser, including servers without a public IP: a root terminal, online status, basic metrics, and down alerts. Decisions below were made with the user on 2026-12-03 (design interview in four rounds).

## Users and access

- A small team, through the starter's accounts. An admin reaches every server; a member reaches only the servers an admin granted (`srv_grants`). There is no other role.
- The shell is always **root** (decision Q9: "c for now"). A grant is therefore root access; the UI labels it "akses root", and every grant and revoke is logged.
- A server a user may not reach answers like a missing one (404), in `server.ts`.
- Opening a terminal needs the password typed again; the confirmation holds for 10 minutes for that login session. TOTP comes later, likely as a feature on `main`.
- Terminal WebSocket upgrades check the `Origin` header (same origin only) as well as the session cookie: a browser sends cookies on cross-site WebSocket requests.

## Architecture

```
[Browser: xterm.js] ──wss /api/servers/:id/terminal──▶ Worker ──▶ ServerRelay DO (one per server) ◀──wss /api/agent── [websiap-agent]
                                                         │
                                                         └── Db (accounts, servers, grants, sessions, status) via RPC
```

- No cloudflared, no inbound port: the agent opens an outbound WebSocket to the Worker and keeps it.
- **`ServerRelay`**, a second Durable Object class exported from `src/durable-objects.ts` (binding `RELAY`, `idFromName(serverId)`), holds the agent's socket and the browsers' sockets and passes bytes between them. It cannot read `Db`'s tables: the Worker checks the session, grant, and re-auth through `Db` before it forwards a browser upgrade, and checks the agent secret through `Db` before it forwards an agent upgrade. The relay reports to `Db` through write RPC methods (online/offline, last seen, session opened/closed).
- Terminal traffic never passes through `Db`, which stays free for the app's own requests.
- The relay uses the WebSocket Hibernation API. The agent's ping is answered with `setWebSocketAutoResponse`, so pings never wake it. The latest metrics live in the agent socket's attachment (`serializeAttachment`, under 2 KB), so they survive hibernation without a storage write.

## Servers and enrollment

- Admin presses **Tambah server** (name) and gets a one-time command, valid 15 minutes:
  `curl -fsSL https://<app>/install.sh | sudo sh -s <token>`
- `install.sh` (a route that fills in the app's address) downloads the agent binary for the machine (amd64/arm64) from `/agent/`, checks its SHA-256, installs a systemd unit, and runs `websiap-agent enroll <token>`. The agent trades the token for a permanent per-server secret (32 random bytes). `Db` stores only its SHA-256 hash; the token is single use.
- The agent connects with `Authorization: Bearer <serverId>.<secret>`. Deleting a server revokes the secret, makes the relay close the agent, and removes the server's rows. Its session history and recordings stay until their retention ends, for admins on **Server yang dihapus** (`/app/servers/deleted`). The app shows the uninstall command (`sudo websiap-agent uninstall`).

## Agent (`agent/`, Go)

- One static binary per architecture (`linux/amd64`, `linux/arm64`), runs as root under systemd. Code in `agent/` on this branch (a Go module; not part of the Worker build). Commands: `enroll <app-url> <token>`, `run`, `uninstall`, `version`; config in `/etc/websiap-agent/config.json` (mode 600).
- One WebSocket to the relay, carrying many terminal sessions. Binary frames: `[type u8][session u32][payload]`. Types: `open(cols, rows)`, `data`, `resize(cols, rows)`, `close`, `exit(code)`, `resume`, `ping`/`pong`, `metrics(json)`, `hello(version, os, arch, hostname, sessions)`.
- Each `open` starts `bash -l` as root in a PTY (`creack/pty`). Ping every 30 s, reconnect after 90 s of silence, with backoff from 1 s up to 60 s; while a terminal is open 10 s, 30 s, and up to 10 s.
- Metrics every 30 s: CPU %, memory, disk per mounted filesystem (read-only ones left out, except `/`), load average, uptime, OS release, agent version.
- Updates are manual (run the install command again). The app marks agents older than the current release. No auto-update until binaries are signed.
- Binaries are built with `bun run agent:build` (`agent/build.sh`, version from `agent/VERSION`) into `public/agent/` and **committed** (decision 2026-12-03, replacing R2): they ship as static assets with every deploy and installer release, so the agent always matches the app and no bucket or CI token is needed. `public/agent/SHA256SUMS` lets `install.sh` check the download. CI runs the agent's Go tests (`ci:project`).
- Credential revoked (401 at connect, or close 4001): the agent exits 0, so systemd does not restart it.

## Terminal sessions

- Opening is two steps, because a browser cannot read why a WebSocket handshake failed: `POST /api/servers/:id/sessions` (access, password confirmation, agent online; clear errors) records a pending session, then the WebSocket `/api/servers/:id/terminal?session=…` claims it within a minute. Pending sessions never claimed are dropped.
- Close codes a page sees: 1000 the shell exited, 4003 closed by an admin, 4004 idle, 4005 maximum time, 4006 agent lost, 4007 resumed in another tab, 4008 nothing to resume, 4009 whoever opened it lost the right to.
- Several tabs on one server are allowed, each its own session. Leaving the terminal page ends its session (close 1000; the shell gets SIGHUP), after a confirmation while it is connected.
- **Resuming** (decision 2026-12-22, replacing "a disconnect ends the session"): when a page's connection breaks any other way (network, reload, closed tab), the shell runs on for 10 minutes (`RESUME_MS`) and the page reconnects by itself with `?resume=1&received=<bytes>`. The relay keeps the last 256 KB of output (in its storage, so it survives hibernation) and sends what the page missed, or all of it after a reload. The page finds a dead connection within about 25 s (ping every 15 s, answer within 10 s). Input is not sent while disconnected; keys typed before the page notices may be lost.
- Opening a terminal while this login session has running ones on that server (a closed tab, another tab) first offers to continue one of them or to open a new one (`GET /api/servers/:id/resumable`). Continuing one that another tab shows moves it here.
- Resuming needs the same login session that opened the terminal, and access to the server, but no new password confirmation. The idle and maximum limits, force close, and revoking access also apply to a session without a page. One nobody comes back to ends as `closed`.
- **A lost agent connection** (network, or an app deploy, which drops every socket) does not end sessions either (agent 0.2.0 and later). The agent keeps its shells and the last 256 KB of their output, and lists them in its next hello. The relay closes the ones it no longer has and sends `resume {from, cols, rows}` for the others; the agent answers `resume {at}` and sends its output from there. `from` is the relay's count of output bytes, so nothing is missing or doubled; when the agent kept too little, `at` is later, and the page is cleared. Meanwhile the page says it waits for the server, and input is dropped, never sent later.
- Either side gives up after 10 minutes (`RESUME_MS`; `keepFor` in the agent, which hangs up a shell nobody resumed). A session closed while the agent is away (force close, revoked access, limits) is hung up when the agent returns, or by those 10 minutes. Shells still end when the agent's service or the server restarts, and when the credential is revoked. An agent before 0.2.0 sends no session list: its sessions end with its connection.
- The relay keeps every running session in its storage (`session:<id>`, `output:<id>`), saved with the recording every 10 s, so a restart continues both from the same byte.
- A session ends after 30 minutes without input or 8 hours in total (settings `servers.idleMinutes`, `servers.maxHours`). An admin can force-close any live session from the server page.
- **Losing the right to a terminal ends it at once**, shown or waiting for a connection, and nothing can be resumed: signed out, password changed or reset, account disabled or deleted, role changed, access taken away, login expired. `srv_sessions.login_hash` ties a terminal to the login session that opened it, and the starter ends that session in all these cases. After every write to `Db`, the plugin's `afterWrite` looks for running sessions whose login or grant is gone and tells their relay (`closeSessions`): one indexed read of the running sessions. The relay asks again when a session starts and on its alarm (every 15 minutes while the agent is up), which covers a failed call and a login that expired without a write. Recorded as `forced`. After an admin's reset or a role change the person signs in and opens a new one.
- `srv_sessions` records who, which server, start, end, and how it ended (`exit`, `closed`, `idle`, `max`, `forced`, `agent_lost`).

## Recordings

- Output only, never input (typed passwords and secrets would land in the recording). Format asciicast v2.
- The relay buffers output and writes it to R2 every 10 s or 64 KB as numbered chunk objects `rec/<sessionId>/<seq>`; the player joins them (`text/plain`, one asciicast line per event). The bucket is the `RECORDINGS` binding (`server-manager-recordings`). A recording stops at 50 MB with a marker line. Retention 90 days after the session ended: the `servers` plugin's daily `alarm` deletes the chunks in batches and sets `recording_purged` on the session row; the player then answers 410.
- Session history and the player are on the server page (admins see everyone's sessions; a member sees their own). Sessions of deleted servers: `/app/servers/deleted`, admins only, until their recordings are purged, at most the 1,000 newest; the API takes `deleted` in place of the server's id. Resizes are recorded (`r` events) so playback keeps the layout.
- Grants and revocations are logged in `srv_access_log` (shown on the admin's Akses tab). Revoking access closes the member's running sessions (`forced`).

## Status and alerts

- `Db` keeps `online`, `last_seen`, `agent_version`; the relay writes them when the agent connects or drops, not on every ping.
- The latest metrics live only in the relay (the agent socket's attachment). The list and server routes ask the relay of each online server (`relay.status()`). An agent older than `AGENT_VERSION` (`src/features/servers/agent-version.ts`, written by `agent/build.sh` from `agent/VERSION`) is marked "Agent perlu diperbarui"; updating means running a new install command (manual updates).
- The relay keeps one record in its own storage, the agent's state (`up`, `lost`, `down`), since sockets do not outlive a restart. When the agent drops, the relay's alarm rings 2 minutes later (`DOWN_AFTER_MS`); if the agent has not come back, the state becomes `down` and a down alert goes out once. A hello after `down` sends a recovery alert. While `up`, the alarm checks every 15 minutes (`CHECK_MS`) that the agent's socket still exists, so a relay restarted without a close event (or a replacement connection that never said hello) does not leave the server marked online. Deleting or re-enrolling a server clears the record: no alert.
- Free-plan budget (2026-12-03, Durable Objects: 100,000 requests a day, alarms and RPC 1:1, incoming WebSocket messages 1:20): an idle agent costs about 400 requests a day (metrics and pings every 30 s, the 15-minute check alarm), so the agents alone allow about 250 servers. People cost more: the server list refreshes every 30 s and asks each online server's relay for its metrics, and an open terminal keeps the relay awake (about 450 GB-s an hour of the 13,000 a day). Keep new polling and alarms within this.
- Alerts go to Telegram in a separate plugin `alerts`, after the approach of `usecase/mailbox` (`mailbox-telegram`). The bot token is a starter `secret` setting (encrypted with `SETTINGS_KEY`), the chat id and an on/off switch plain settings, all in the starter's settings form (section "Peringatan Telegram"). The admin page `/admin/alerts` sends a test message (even while off) and shows the log (last 200 entries; `off` when nothing was sent). The relay calls `notifyServer` (`src/features/alerts/telegram.ts`), which never throws.

## Plugins

| Plugin | Holds | RPC prefix | Tables | Migrations |
|---|---|---|---|---|
| `servers` | servers, enrollment tokens, agent secrets, grants, re-auth, sessions, recordings index, `ServerRelay`, terminal page, `install.sh` and agent downloads | `servers` | `srv_` | `servers_` |
| `alerts` | Telegram settings, down/up alerts, alert log | `alerts` | `alr_` | `alerts_` |

## UI

- One app with one sidebar (`areas: 'combined'`). `notes` disabled.
- **Server** list: card per server with name, online/offline, CPU/RAM/disk, last seen, agent version, a Terminal button.
- **Server page**: tabs Ringkasan, Terminal, Riwayat sesi (with the player), Akses (admin only: grants).
- **Terminal**: xterm.js, full screen, fit to window (resize frames). On phones a key bar: Esc, Tab, Ctrl, Alt, arrows.

## Out of scope for now

Service/Docker/file management (all possible through the terminal), metric history and charts, session sharing, auto-update, non-root shells, Windows/macOS, TOTP, cloudflared.
