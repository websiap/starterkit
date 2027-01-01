# Pantaw: requirements and design

Status: approved by the user on 2027-01-01.

Pantaw is a light server monitor for someone who runs their own servers: it shows which servers are up, how full they are, and sends a Telegram message when something is wrong. It is a hub for the **unmodified** [Beszel](https://github.com/henrygd/beszel) agent (MIT), hosted on Cloudflare Workers. Only behaviour and the agent protocol are taken from Beszel: its code, text, logo, and name are not. The protocol facts and measurements are in [`SPIKE.md`](SPIKE.md).

This file wins over the prototypes and `spec-interactive.html`. Build order: [`PLAN.md`](PLAN.md).

## 1. Scope

UI language: Indonesian.

- Add, rename, and delete servers; connect the official Beszel agent to each (tested with 0.22.0).
- Online/offline status, live CPU, memory, disk, network, load, and uptime.
- History charts for CPU, memory, disk, and network, up to 30 days.
- The server's current Docker containers.
- Telegram alerts: server down and recovered, and resource thresholds.
- Up to 100 servers on the Free Plan.

Out of scope unless the user asks:

- SMART, ZFS, Proxmox, network monitors, GPU and temperature views, systemd services, container logs and history, package updates.
- Beszel's universal tokens (auto-registration), SSH connections from the hub, sharing servers between users, quiet hours, webhooks and other alert channels, a public status page.
- An own agent, or changes to the Beszel agent.

### Where we deliberately differ from the reference

- WebSocket only: the hub never connects to a server.
- One history resolution (10 minutes) instead of Beszel's five tiers.
- Alert thresholds are global, not per server.

## 2. Roles and access

| Role | Sees | Changes |
|---|---|---|
| Admin | Every server, its history, containers, and the alert log | Servers, alert settings |
| Member | Nothing of Pantaw | Nothing |

Every page and API of Pantaw is under the admin area. The agent endpoint `GET /api/beszel/agent-connect` is the only other route; it authenticates the agent by its token.

## 3. Data model

Tables live in `Db`. Times are ISO strings unless said otherwise.

### `agents_hub_keys` (one row)

The hub's Ed25519 key pair, created when first needed. `public_key_ssh` is what agents get as `KEY`. The private key is stored **encrypted with `SETTINGS_KEY`**, never sent to the browser, never logged.

### `agents_systems` (a server)

`id`, `name` (1–100 characters, unique ignoring case), `token_hash` (SHA-256; the token itself is not stored), `fingerprint` (pinned at the first connection), `hostname`, `os_name`, `arch`, `cores`, `threads`, `memory_total`, `agent_version`, `status` (`pending`, `up`, `down`), `last_seen_at`, `down_since`, `created_at`.

### `agents_history`

One row per server per 10 minutes: `system_id`, `bucket` (epoch seconds, start of the 10 minutes), average CPU %, memory %, disk %, bytes sent and received per second, load (1 min), and the number of samples. Primary key `(system_id, bucket)`, `WITHOUT ROWID`. Rows older than 30 days are deleted daily. Left out of backups.

### `agents_alert_state`

Per server and alert kind: whether the alert is active and since when, so each problem is announced once.

### `alerts_log`

The last 200 alerts: time, kind, server name, status (`sent`, `failed`, `off`), error.

## 4. Connection and collection

- One Durable Object, `AgentHub`, holds the sockets of **all** agents (hibernation API) with **one** alarm. It reads and writes `Db` only through RPC methods.
- A connection needs a valid `X-Token` of an existing server, a semver `X-Beszel`, and a WebSocket upgrade. The hub signs the token; the agent verifies it with `KEY` and answers with its fingerprint. No answer in 30 seconds closes the socket.
- A different fingerprint than the pinned one is refused (close 4003). The admin can clear it with **Setel ulang sidik jari** after moving a server.
- A second connection with the same token replaces the first.
- Every 60 seconds the alarm asks each connected agent for data (`GetData`, `CacheTimeMs` 60000).
- The newest summary of a server is kept in its socket attachment (under 2 KiB, survives hibernation), with the running sums of the current 10 minutes. Nothing is written to `Db` per poll.
- At each 10-minute boundary the hub sends all finished buckets in **one** RPC call. A bucket without samples has no row. A restart or deploy may lose the running bucket.
- A deploy drops every socket; agents reconnect by themselves within seconds.
- Changing the app's address means changing `HUB_URL` on every server.

## 5. Servers

Page **Server** (`/admin/servers`): one card or row per server with name, status (**Menunggu agent**, **Aktif**, **Mati**), CPU, memory, disk bars, network speed, uptime, and agent version. Values refresh every 30 seconds while the page is visible. A server that is down shows its last seen time instead of values.

- **Tambah server** (name) shows, once, the token and ready-to-copy install instructions for the official agent: the install script command and a `docker compose` file, both with `KEY`, `TOKEN`, and the app's address filled in.
  - Empty name: "Nama server wajib diisi."
  - Used name: "Nama server sudah dipakai."
  - 101st server: "Batas 100 server sudah tercapai."
- **Ubah nama**: same name rules.
- **Buat token baru**: the old token stops working, the agent is disconnected, the fingerprint is cleared, and the instructions are shown again.
- **Hapus server** asks for confirmation; it disconnects the agent and removes the server, its history, and its alert state. Alert log entries stay. Afterwards a dialog shows how to uninstall the agent from that server (install script `-u`, or Docker Compose). Added on 2027-01-01 by the user.
- A missing server answers 404: "Server tidak ditemukan."
- Without a usable `SETTINGS_KEY` adding a server is refused: "SETTINGS_KEY belum diatur, jadi kunci hub tidak bisa disimpan."

## 6. Server page

`/admin/servers/:id`:

- System facts: hostname, OS, architecture, cores and threads, memory size, agent version, uptime, last seen.
- Current values: CPU, memory, swap, disk, network, load (1, 5, 15 min).
- Charts of CPU, memory, disk, and network with ranges **24 jam** (10-minute points), **7 hari** (hourly), **30 hari** (4-hourly). Gaps stay gaps. An empty range says "Belum ada data."
- **Container**: name, image, status, health, CPU, memory. Fetched from the agent when the page opens and on **Muat ulang**; not stored. When the server is not connected: "Server sedang tidak tersambung." When the agent does not answer in 10 seconds: "Agent tidak menjawab. Coba lagi."

## 7. Alerts

Page **Peringatan** (`/admin/alerts`): settings live in the starter's settings form (section "Peringatan Telegram"); the page sends a test message (also while alerts are off) and shows the log. Bot token is a `secret` setting; chat id and switches are plain settings.

- **Server mati**: sent once when a server that was up has given no report for 3 minutes. **Server pulih** is sent once when it reports again. A server that never connected raises no alert.
- **Thresholds** for CPU, memory, and disk, in percent (1–100, 0 turns one off; default 0). An alert starts when a 10-minute average is at or above the threshold and ends when it is 5 points below it; both are announced once.
  - Out of range: "Isi angka 0 sampai 100."
- With alerts off or not configured, entries are logged as `off`. A failed send is logged with its error and not retried. A slow or failing Telegram never delays collection.

## 8. Cost on the Free Plan

**Estimate from the code as built, NOT yet measured on a deployed Worker.** Recheck after 24 hours on a real deploy in Phase 6.

Cloudflare Workers Free Plan limits for SQLite-backed Durable Objects (checked against `developers.cloudflare.com`, resetting daily at 00:00 UTC): **100,000 requests/day**, **13,000 GB-s/day** compute duration (fixed 128 MB = `0.125 GB` per DO instance), **5,000,000 SQL rows read/day**, **100,000 SQL rows written/day**, **5 GB** stored SQLite data.

Assumptions for **100 connected servers**, steady state, 60 s polling (`1,440` alarms/day, `144` ten-minute buckets/day):

| Per day (100 servers) | Breakdown from code (`hub.ts`, `server.ts`) | Estimate | Free Plan limit |
|---|---|---:|---:|
| **DO requests** | `AgentHub`: `1,440` alarms + `7,200` WS frames (`144,000 ÷ 20:1`) + `~100` reconnects. `Db`: `144` `agentsFlushHistory` + `~400` reconnect RPCs. Dashboard (2 h/day @ 30 s): `~960`. | **~10,300** | 100,000 |
| **SQL rows written** | `AgentHub` storage: `1,440` `NEXT_POLL_KEY` puts + `1,440` `setAlarm` + `144` `pendingBuckets` puts + `144` deletes + `1` `lastPurgeAt` put = `3,169`. `Db`: `14,400` `agents_history` inserts (`WITHOUT ROWID`, 0 secondary indexes) + `14,400` `agents_systems.last_seen_at` updates (touches neither `UNIQUE` index) + `14,400` daily purge deletes = `43,200`. Plus rare reconnects/alerts (`~300`). | **~46,700** | 100,000 |
| **SQL rows read** | `AgentHub` storage reads: `~4,600`. `Db` `agentsFlushHistory`: `14,400` `agents_systems` + `14,400` `agents_history` read-back + `43,200` `agents_alert_state` PK lookups + `432` `settings` reads ≈ `72,500`. Daily purge full scan (no secondary index on `bucket`): `432,000`. | **~510,000** | 5,000,000 |
| **Compute duration** | `AgentHub` (128 MB): `1,440` waves × `~5 s` active ≈ `900 GB-s/day` (conservative `20 s` active/min ≈ `3,600 GB-s/day`). `Db`: flushes + reconnects + light dashboard ≈ `60–250 GB-s/day`. | **~1,000–3,850 GB-s** | 13,000 GB-s |
| **Stored SQLite data** | 30 days × 144 buckets × 100 servers = `432,000` `WITHOUT ROWID` rows (~60–80 B/row). | **~26–40 MB** | 5 GB |

A 30-day chart reads at most `4,320` rows.

**Risks to watch when measuring (no code built yet):**
- **Worst-case non-hibernating duration:** A single DO awake 24 h straight (`86,400 s × 0.125 GB`) uses `10,800 GB-s/day`; if both `AgentHub` and `Db` stayed awake continuously without hibernating, combined usage (`21,600 GB-s/day`) would exceed `13,000 GB-s/day`. *Cheapest fix if measured high:* increase `POLL_INTERVAL_MS` from `60 s` to `90 s` (still under Beszel's `120 s` `wsDeadline`).
- **Late replies crossing a 10-minute boundary:** `stageBucket()` in `webSocketMessage` writes `pendingBuckets` once per late reply; if all 100 agents answered a `:09:00` poll after `:10:00`, that could add up to `14,400` writes/day (still within `100,000`, pushing total to `~61,000`). *Cheapest fix if seen:* skip updating `last_seen_at` in `agentsFlushHistory` on every 10-minute flush (or update hourly), saving `~12,000–14,400` writes/day.
- **Purge scan:** `DELETE FROM agents_history WHERE bucket < ?` scans all `432,000` rows once/day because `agents_history` has no secondary index on `bucket` (chosen to avoid doubling write cost). *Cheapest fix if needed:* delete per `system_id` using the primary key (`WHERE system_id = ? AND bucket < ?`).

### Measured on a deploy (2027-01-01)

`0.1.1` on a Free Plan account, about **5 hours** of data, **about one connected server**, read from the Cloudflare dashboard. Daily figures are that sample scaled to 24 hours, not a measured day. It says nothing yet about 100 servers, so the table above stays an estimate.

| Object | Measured (~5 h) | Scaled per day | Free Plan limit |
|---|---:|---:|---:|
| `AgentHub` duration | 1.03 GB-s | ~5 GB-s | 13,000 GB-s |
| `AgentHub` requests | 622 | ~3,000 | 100,000 |
| `AgentHub` rows written / read | 346 / 668 | ~1,700 / ~3,300 | 100,000 / 5,000,000 |
| `Db` duration | 0.42 GB-s | ~2 GB-s | 13,000 GB-s |
| `Db` rows written | 175, mostly at first setup | under 500 | 100,000 |
| `Db` rows read | 27,000 | ~125,000 | 5,000,000 |

- Both objects hibernate between polls: the worst case below (an object awake all day) does not happen here.
- `Db` rows read come mainly from `AgentHub` waking it every minute: `reconcileUpSystems` runs once per wake-up, which is once per poll, and each cold `Db` reads its schema and migration list. Inferred from the code and the graph (~87 rows a minute), not traced. The cost does not grow with the number of servers. *Fix if needed:* reconcile at 10-minute boundaries only, at the price of a vanished server being marked down up to ~10 minutes late. Not built.
- One `AgentHub` error in the sample, of type "Client disconnected".

## 9. Reuse

- Starter: accounts, admin area, settings and secret settings, backup.
- Spike (`src/features/agents/`): CBOR codec, signing, protocol decoding. The one-object-per-server relay and the spike route are replaced; the spike tables are dropped by a new migration, and the hub key is made anew.
- `usecase/server-manager`: the `alerts` plugin (Telegram), down detection, list cards and usage bars.
- New: line chart in SVG, without a new dependency.

## 10. Decisions (2027-01-01)

1. **The hub serves the unmodified Beszel agent** (user).
2. **The app is named Pantaw and lives on `usecase/pantaw`** (user).
3. **One Durable Object for all agents, history per 10 minutes** (user).
4. **v1 is: server list, status, CPU/memory/disk/network charts, Docker containers, Telegram alerts** (user). SMART, ZFS, Proxmox, and network monitors come later.
5. **Only admins use Pantaw** (user).
6. **One token per server, shown once** (user).
7. **Global CPU, memory, and disk thresholds in v1, off by default** (user).
8. **History is kept 30 days and left out of backups; servers and the hub key are in backups** (user). A restored backup needs the same `SETTINGS_KEY`, or a new key and a new `KEY` on every server.

## 11. Acceptance

Each check is a Vitest test through `call()` or `Db` / hub RPC, unless marked as a browser check.

| Id | Check |
|---|---|
| TC-01 | A member and an anonymous caller get no Pantaw page or API. |
| TC-02 | Adding a server returns the token once; only its hash is stored; the name rules and the 100-server limit answer with their messages. |
| TC-03 | The stored hub private key is not readable without `SETTINGS_KEY`; no response contains it; without the key, adding a server is refused. |
| TC-04 | A missing or unknown token, a bad version, and a non-upgrade request are refused; a silent agent is closed after 30 seconds. |
| TC-05 | A valid agent becomes **Aktif** with its system facts; a changed fingerprint is refused until it is reset. |
| TC-06 | Several agents are all polled by the one alarm; a poll writes nothing to `Db`. |
| TC-07 | At a bucket boundary, one call writes one row per reporting server with the averages; rows older than 30 days are deleted. |
| TC-08 | The newest values and running sums survive hibernation. |
| TC-09 | A new token disconnects the old agent and refuses the old token; deleting a server removes its history and alert state. |
| TC-10 | Down is announced once after 3 minutes without a report and recovery once; a never-connected server raises none. |
| TC-11 | A threshold alert starts and ends at its two levels, once each; 0 turns it off; a failed send is logged and collection goes on. |
| TC-12 | Containers come from the agent on request; disconnected and silent agents answer with their messages. |
| TC-13 | A backup holds servers and the hub key, and no history rows. |
| TC-14 | Browser check: the official agent, installed with the shown instructions, appears, survives a deploy, and its charts fill. |

Plus: `bun run check` and `bun run test` pass, and each page works at desktop width and at 360 px.
