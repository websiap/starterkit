# Pantaw: build plan

Status: Phase 6, step 2 (2027-01-02). Requirements: [`SPEC.md`](SPEC.md). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

## Execution rules

- In the project's own repository, work on a branch and merge to `main` through a pull request; on a `usecase/*` branch of the starter, commit to that branch and never merge it into the starter's `main`. Take starter changes with `bun run sync-upstream`.
- One plugin per area of the app; `Db` methods, migrations, and tables start with its name. Access is resolved in the Durable Object.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px (local account `admin` / `Password123!@#`). Do not reset local data.
- A step that needs a starter change (a filter, a slot) is marked "needs main first": it is made in the starter, then synced.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

### 0. Project setup

- [x] Project created with `bun run new-project`; names checked by `bun run init-project --check`.
- [x] SPEC approved by the user (2027-01-01). No prototypes: the screens are few and simple.
- [x] Spike: the official agent connects (`SPIKE.md`).
- [x] Disable `notes` in `src/project/config.ts`.

Exit: the app starts without the notes pages.

### 1. Hub and agent connection (`src/features/agents/`)

- [x] New migration: drop the spike tables, create `agents_hub_keys` (encrypted private key) and `agents_systems`. Encrypt with `encryptSecret` from `src/features/settings/crypto.ts`.
- [x] Replace `AgentRelay` with `AgentHub` (one object, all sockets, one alarm): binding, export, and the `v2` class migration (never deployed, so edited in place). Keep the CBOR, signing, and decoding code; remove the spike route.
- [x] Handshake, fingerprint pinning, replaced connection, 30 s timeout; status and system facts written to `Db` by RPC.
- [x] 60 s poll of all agents; newest summary and bucket sums in each socket attachment, under 2 KiB.

Exit: several agents stay connected and show as up in `Db`; a poll writes nothing. Tests: TC-03, TC-04, TC-05, TC-06, TC-08.

### 2. Server list and management (`agents`)

- [x] Admin APIs: add, rename, new token, reset fingerprint, delete; name rules and the 100-server limit; delete and new token disconnect the agent in `AgentHub`.
- [x] Down/up status detection (moved from Phase 5): `AgentHub` alarm marks an `up` server `down` (with `down_since`) after 3 minutes without a report and `up` again when it reports; alarm stays alive while any `up` server is pending down. No alerts yet (Phase 5).
- [x] Check the install script and compose flags against Beszel before writing the instructions dialog.
- [x] Page `/admin/servers`: cards with status and usage bars (approach of `usecase/server-manager`), 30 s refresh while visible; sidebar entry.

Exit: an admin adds a server, copies the instructions, and sees it become active. Tests: TC-01, TC-02, plus down/up detection.

### 3. History and server page (`agents`)

- [x] `agents_history` (`WITHOUT ROWID`, in `rowlessTables`); one RPC per bucket boundary; 30-day purge once a day in that call.
- [x] Page `/admin/servers/:id`: system facts, current values, SVG line chart with ranges 24 jam, 7 hari, 30 hari.

Exit: charts fill and keep their gaps. Tests: TC-07, TC-13.

### 4. Containers (`agents`)

- [x] Hub method that asks one agent and waits up to 10 s; API and the **Container** section with **Muat ulang**.

Exit: the server page lists the running containers. Tests: TC-12.

### 5. Alerts (`src/features/alerts/`, `agents`)

- [x] Copy the `alerts` plugin of `usecase/server-manager` (settings, `telegram.ts`, log, test page) and its tests; add the three thresholds.
- [x] `agents_alert_state`; Telegram down/recovery alerts using the status transitions from Phase 2; thresholds at each bucket boundary; sending never blocks collection.
- [x] Deleting a server and replacing its token clean up as the SPEC says.

Exit: Telegram receives down, recovery, and threshold messages. Tests: TC-09, TC-10, TC-11.

### 6. Proof on real servers

- [x] Run the official agent through the shown instructions, locally and then on a deploy (the deploy waits for the user's word).
- [ ] Measure requests, rows written, and `AgentHub` duration for a day; correct SPEC section 8. (A 5-hour, one-server sample is in SPEC section 8.)
- [x] README: how to install and connect an agent.

Exit: the measured cost fits the Free Plan. Tests: TC-14.

### Last. Release

- [ ] Tag a release only when the user asks (`websiap-release` skill).

## Later

- SMART, ZFS, Proxmox, network monitors, GPU and temperature, systemd services, container logs.
- Member access, per-server thresholds, other alert channels, universal tokens.

## Progress log

- 2026-12-31: project created; spike passed (`baeb9f522`).
- 2027-01-01: SPEC approved (user, `024aa2ec8`); plan written.
- 2027-01-01: Phase 0 complete (`notes` disabled) and Phase 1 complete (`agents_0002_systems`, encrypted hub key with `SETTINGS_KEY`, single `AgentHub` DO with hibernation attachments + bucket sums + one 60 s alarm, spike route removed, TC-03/04/05/06/08 tested, real `beszel-agent` v0.22.0 smoke test passed on port 5190; `256baf8aa`).
- 2027-01-01: Phase 2 complete (admin server APIs, Beszel install script/compose flags verified against `henrygd/beszel`, `/admin/servers` cards/dialogs/sidebar, 3-minute down/up status detection moved from Phase 5 into `AgentHub`, TC-01/TC-02 + down/up tests; `82f5dd0a6`).
- 2027-01-01: Fixed Phase 2 down-detection bugs: reconcile orphaned `up` servers in `Db` after socket loss without close handshake (`agentsListUpSystems` once per DO wake-up, read-only, 3-min grace window), and update `last_seen_at` from the last report time when marking a server `down` (`2c1512106`).
- 2027-01-01: Phase 3 complete (`agents_0003_history` `WITHOUT ROWID` in `rowlessTables`, durable `pendingBuckets` staging on close/replace/rollover with retry on failed flush, single `agentsFlushHistory` RPC per boundary refreshing `last_seen_at` and purging >30d daily, `GET /api/admin/servers/:id?range=24h|7d|30d`, dependency-free SVG `LineChart` preserving gaps, `/admin/servers/:id` page, TC-07 & TC-13 tests; `fbf2d13f4`).
- 2027-01-01: Phase 4 complete (`AgentHub.fetchContainers` with 10 s timeout and transient per-request waiters, `GET /api/admin/servers/:id/containers`, **Container** section with **Muat ulang** on `/admin/servers/:id`, TC-12 test; `079507da2`).
- 2027-01-01: Fixed `/admin/servers/:id` UI defects (HTML axis labels at crisp 11 px on 360 px, full `[now - range, now]` X-axis domain with time/date ticks, wrapping long values without ellipsis, tighter chart card spacing); verified in headless Chromium at 1280 and 360 px (`1c3b18640`).
- 2027-01-01: Phase 5 complete (`src/features/alerts/` with `alerts_log`, Telegram settings & 0–100 thresholds, `/admin/alerts`, `agents_0004_alert_state`, once-only down/recovery alerts including orphan socket loss, 5-point hysteresis on 10-min averages inside flush transaction, non-blocking `waitUntil` delivery with token redaction, TC-09/TC-10/TC-11 tests; Chromium checked at 1280 and 360 px; `e52aa925f`).
- 2027-01-01: Phase 6 local docs complete (`README.md` Pantaw setup/agent/alerts/limits section; `SPEC.md` section 8 recounted from code including indexes, `AgentHub` storage ops, and `GB-s/day` estimate against Cloudflare's Free Plan limits). Deploy & 24 h measurement still pending user's go-ahead.
- 2027-01-01: Released `0.1.1` (`pantaw/v0.1.1`, `cc04659cb`): grouped sidebar and agent uninstall guide.
- 2027-01-02: `0.1.1` running at `https://pantaw.websiap-dev.workers.dev` with an agent connected (step 1); a 5-hour cost sample recorded in SPEC section 8, all figures under 3% of the Free Plan limits.
