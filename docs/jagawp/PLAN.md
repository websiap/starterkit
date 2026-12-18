# Jagawp: build plan

Status: phase 2 released as 0.2.0 (2026-12-18); its exit check waits for the user's Worker. Phase 3 started: connector self-update done. Phase 1's trial runs alongside. Requirements: [`SPEC.md`](SPEC.md); screens: [`prototypes/`](prototypes/index.html). Where the work stands: [`HANDOFF.md`](HANDOFF.md).

Every phase ends with a version that can be deployed and used. Phase 1 alone replaces the daily round of logging in to each site to update it. Later phases can stop or change order, except where "Needs" says otherwise.

| Phase | Release | The user can | Needs |
|---|---|---|---|
| 0 | none | See one real site answer a signed command | SPEC approved |
| 1 | 0.1 | Connect sites, log in with one click, update everything from one place | 0 |
| 2 | 0.2 | Hear about a site that is down or vulnerable | 1 |
| 3 | 0.3 | Manage plugins, users, and schedules without opening WordPress | 1 |
| 4 | 0.4 | Send clients a report | 1, 2 |
| 5 | 0.5 | Back up and restore | 1 |

## Execution rules

- Work in the worktree `../websiap-starterkit-jagawp` on `usecase/jagawp`; take starter changes with `bun run sync-main`.
- Plugins: `sites` (RPC `sites…`, tables `sit_`), `monitor` (`mon_`), `reports` (`rep_`), `sitebackup` (`bak_`). Migrations start with the plugin's name.
- Only `sites` has the `alarm` hook. Its queue runs the other plugins' work too, and delivers due mail. Order per alarm: prune, `runMonitor` (monitor: syncs, checks, vulnerability lookups), `deliverAlerts` (alerts, which also runs the mail outbox), then the queue with the requests left.
- Every `Db` method that writes is wrapped in `write(...)`, one that only reads in `read(...)`, and one that calls the network between writes in `steps(...)`.
- Other branches are copied from, with their tests, never imported.
- The connector lives in `wordpress/jagawp-connector/` with its own version, tests, and a script that builds the zip into `public/connector/`. Worker tests use a fake site, never a real one.
- Until phase 1 exits, the only real site used is zaduna.my.id, for read-only commands; updates are tried on a local WordPress first.
- Each step ends with `bun run check`, `bun run test`, and a browser check at desktop width and at 360 px. Do not reset local data.
- Rewrite `HANDOFF.md` at the end of every session.

## Phases

### 0. Project setup and proof

- [x] Branch `usecase/jagawp` and its worktree, from `main` at 87f68511c3.
- [x] SPEC approved by the user (2026-12-17).
- [x] `bun run init-project` with the worker name `jagawp`; `--check` passes.
- [x] `src/project/config.ts`: name Jagawp, `areas: 'combined'`, `notes` and `mcp` disabled. `home` stays on until phase 1's `sites` plugin serves `/`, `/app`, and `/admin` (README: disabling it first leaves them 404).
- [x] Local WordPress in Docker for connector tests: `bun run wp:up`, `wp:reset`, `wp:down` (`wordpress/dev/`).
- [x] Proof: a throwaway connector (`wordpress/proof/`) verifies an Ed25519 command signed with WebCrypto, on the local WordPress and on zaduna.my.id (ask the user before installing it there). Check that Cloudflare does not block the Worker's call and that ACF PRO's update is visible through `admin-ajax.php`.
  - [x] Local WordPress 7.2, PHP 8.3: ping and state answer; wrong signature, other site, expired, repeated id, and unknown action get 403. Also verified with WordPress's bundled `sodium_compat` alone (hosts without the sodium extension).
  - [x] zaduna.my.id, called from this computer (not yet from a Worker): the same seven cases pass, about 0.7 s a call. The host has no sodium extension: `sodium_compat` verifies. `state` with a refresh (3.8 s) lists the plugins, ACF PRO included.
  - [x] ACF PRO's update through `admin-ajax.php`: not observable yet, since every plugin on zaduna.my.id is current. Moved to phase 1's trial (user, 2026-12-17).
  - [x] The call from a deployed Worker through Cloudflare (`wordpress/proof/worker/`, deployed for the test and deleted): ping 200 in 1.1 s, refreshed `state` 200 in 4.6 s, a wrong signature 403. Colo SIN; no `cf-mitigated` header, so Cloudflare did not challenge the Worker's call.
- [x] Screens of phase 1 reviewed as prototypes (site list, site page, updates, batch progress, activity): approved by the user (2026-12-17).

Exit: the proof works on zaduna.my.id, or SPEC section 4 is changed to what does work. Tests: none; TC-06 starts from its test vectors.

### 1. Connect and update (0.1)

- [x] `sites` plugin: tables of SPEC section 3, key pair made and encrypted (`src/features/settings/crypto.ts`), address check (copy flowkit's `apps/ssrf.ts`).
- [x] Connector: settings page, enrolment, command check with used-id store, `ping`, `forget`. Zip build (the download link comes with step 3's connect dialog).
- [x] Enrolment API under `serverApi` prefix `/api/connector` (token hashing as in server-manager's `secrets.ts`), connect dialog, reconnect, remove. The ping after enrolment runs directly (user, 2026-12-17) until the job queue exists.
- [x] Job queue in the alarm (copy flowkit's `engine.ts` and job claims), with one job per site and the `unknown` rule. The `unknown` path for a change is proven by TC-10 with the updates (no job changes a site yet).
- [x] Sync: connector `state` action, snapshots, the first sync after a successful enrolment ping, site list with search, filters, tags, pause; site page. The site page's WP Admin button and login user come with step 6, its "Pilih dan perbarui" with step 8.
- [x] One-click login.
- [x] Connector updates: plugin, theme, translation, core; a message for each known refusal.
- [x] **Pembaruan** page, batches, home page check, batch progress.
- [x] **Aktivitas** page, and deletion of old jobs and entries.
- [ ] Trial: deploy when the user asks, connect zaduna.my.id, then the other sites in small groups. Check that ACF PRO's update shows and installs through `admin-ajax.php` (left over from phase 0's proof) once ACF PRO has a release; then ask the user to delete the proof plugin from zaduna.my.id.

Exit: the user's sites are connected, and a week's updates were done from Jagawp without opening ManageWP. Tests: TC-01 to TC-19, TC-40.

### 2. Monitoring (0.2)

- [x] Check WPVulnerability's terms and request limits.
- [x] `monitor` plugin: daily sync, uptime checks, incidents, daily totals, site page panel.
- [x] Alerts: Telegram (copy server-manager's `alerts`) and email (the starter's `enqueueMail`), with a switch per kind.
- [x] Vulnerability cache, version comparison, **Kerentanan** page with **Perbarui**.
- [x] Budget test for 50 sites.

Exit: a site taken down on purpose gives one Telegram message, and one when it is back. Tests: TC-20 to TC-25.

### 3. Manage (0.3)

Each step is useful alone, so the order may follow need.

- [x] Connector self-update, first: every later step changes the connector. Design (user, 2026-12-18):
  - One more update kind, `connector`, in the Pembaruan flow: same queue, home page checks, stop rule, `unknown` settled by the next sync, log entry "Perbarui connector". No separate button or page.
  - `build.ts` writes the zip and `src/features/sites/connector.json` (`{version, sha256}`, gitignored), refusing a header `Version` that differs from `JAGAWP_VERSION`. The Worker imports that file (`CONNECTOR` in `contract.ts`); the zip stays a static asset.
  - Offered when the site's connector is older than the dashboard's and its `state` says `self_update: true` (0.2.0 and later). An older connector gets "perbarui manual" with the zip's link on the site page: the sites on 0.1.0 are updated by hand once.
  - Signed `update` `{kind: 'connector', version, sha256}`, no address: the connector downloads `<its dashboard>/connector/jagawp-connector.zip` without redirects, refuses another SHA-256 (`checksum`, nothing touched: TC-32), a version not newer (`no_update`), or a plugin folder not named `jagawp-connector` (`connector_folder`), then installs over itself with `Plugin_Upgrader` and answers the version in the new file's header. `Update URI: false` keeps wordpress.org from offering a plugin of the same slug.
  - The local WordPress gets a writable copy of the connector (`wp.sh sync`, run by the connector tests) instead of the read-only mount, so the test can install over it.
- [ ] Plugins and themes: activate, deactivate, install, delete, previous version, ignored updates. Design (user, 2026-12-18), in three commits, each usable alone: (a) list, activate/deactivate, delete, protections; (b) install from search; (c) previous version and ignored updates.
  - Per site only: a tab **Plugin & tema** on the site page (name, version, status, origin; a menu per row with Aktifkan/Nonaktifkan, Versi sebelumnya, Abaikan pembaruan, Hapus, inapplicable actions hidden; **Pasang plugin** and **Pasang tema** open a search dialog). Acting on many sites at once is left for later. No prototype: the screen follows the existing tables and dialogs.
  - Each action is one new `manage` job in the existing queue (busy state, polling, `unknown` settled by the next sync, Aktivitas entry, sync after). `POST /api/sites/:id/components` checks the action in `server.ts` before queueing. Commands carry an op and a plugin file or slug, never an address or code.
  - Connector 0.3.0, action `manage` `{op, kind: plugin|theme, file|slug, activate?}`: `activate` (`activate_plugin`, `switch_theme`; WordPress's fatal-error message passed on), `deactivate` (plugins only), `install` (wordpress.org slugs only: the connector takes `download_link` from `plugins_api`/`themes_api` itself, then the upgrader's `install`, optionally activating), `delete` (inactive plugins; not the active theme nor the active child theme's parent), `rollback` (below). The connector refuses on its own side, not only in the UI (TC-26): deactivating or deleting itself ("Connector Jagawp tidak bisa dinonaktifkan dari dashboard."), deleting the active theme ("Tema aktif tidak bisa dihapus.").
  - `state` adds per component `origin: 'wporg' | null` (from WordPress's own update cache, `id` `w.org/plugins/<slug>` or `w.org/themes/<slug>`, safer than matching slugs, which premium plugins may share) and `parent` for themes. A site whose connector is older than `MANAGE_MIN` (0.3.0) sees "Perbarui connector dulu" with a link to Pembaruan.
  - The home page is checked before and after `activate`, `install` with activation, and `rollback`; broken after is reported as in Pembaruan, with no automatic undo.
  - Search: the Worker calls `api.wordpress.org` (one request per search, a short in-isolate cache), never the site and never SQLite. Route `GET /api/wporg/search?kind=&q=`.
  - Previous version (TC-27): when a snapshot is stored, each component whose version went up gets its old version recorded in a new column `sit_snapshots.previous` (JSON, migration `sites_0003_previous`), in the same write, so updates made outside Jagawp count too. `rollback` reinstalls `downloads.wordpress.org/<plugin|theme>/<slug>.<version>.zip` with `overwrite_package`, after checking that `plugins_api`/`themes_api` lists that version for the slug. Not from wordpress.org: "Versi lama hanya tersedia untuk plugin dan tema dari wordpress.org." The confirmation says the database is not rolled back.
  - Ignored updates: table `sit_ignored` (`site_id`, null for every site; `kind`, `file`, `version`, `created_at`). An ignore holds for that version only: a newer one shows again. `updatesOf` leaves ignored updates out in Pembaruan, in the site list's counts, and later in schedules (TC-28). Pembaruan gets "Tampilkan yang diabaikan" with **Batal abaikan**.
  - Tests: Worker side (each `manage` op and the dashboard's own refusals, `previous` recorded only when a version goes up, ignores per site and everywhere, the gate for older connectors, search with a mocked wordpress.org); connector side on the local WordPress in `connector:test-updates` (it downloads from wordpress.org): install, activate, deactivate, delete `hello-dolly` and the protections (TC-26), `classic-editor` 1.7.0 back to 1.6.5 and the refusal for a component outside wordpress.org (TC-27).
- [ ] Scheduled updates with a result alert (needs phase 2's alerts; without them the result is only in the log).
- [ ] Maintenance mode and cleanup.
- [ ] WordPress users.

Exit: routine work on a site needs no WordPress login. Tests: TC-26 to TC-32.

### 4. Clients and reports (0.4)

- [ ] Clients, and a site's client as a filter.
- [ ] Performance check with PageSpeed.
- [ ] `reports` plugin: report page, print layout, secret link, email.

Exit: a client receives a monthly report. Tests: TC-33 to TC-35.

### 5. Backup and restore (0.5)

- [ ] Design `phases/F5-backup.md`: how files are packed and deduplicated, R2 operations and storage per site. Measure on the local WordPress and on two real sites, one small and one large. The user approves it.
- [ ] `sitebackup` plugin and private R2 bucket (created by `bun run deploy`; see absensi); upload route that streams to R2.
- [ ] Connector: database dump and files in short steps.
- [ ] Backups page, schedule, retention, storage limit.
- [ ] Restore, tested on the local WordPress, then on a staging copy, before any live site.
- [ ] "Backup dulu" in the update confirmation.

Exit: a staging site is destroyed and restored from its backup. Tests: TC-36 to TC-39.

### Last. Release

- [ ] Tag `jagawp/v0.<phase>.0` after each phase, only when the user asks (`websiap-release` skill).

## Later

- Screenshots before and after an update, with Cloudflare Browser Rendering.
- File check against wordpress.org checksums for core and plugins.
- MCP tools, so an AI app can read site status.
- Team members with access per site (server-manager's `access.ts`).
- Link monitor, template builder, clone, Google Analytics.

## Progress log

- 2026-12-17: ManageWP and its Worker plugin reviewed; branch made; SPEC and PLAN drafted.
- 2026-12-17: SPEC approved: one user, backup last, no old WordPress versions (user). Team access moved to Later.
- 2026-12-17: Phase 0 started (user). Minimum PHP raised to 8.3, the oldest branch php.net still supports, and WordPress to 6.4 (user). Project named, config set, local WordPress and proof plugin built; proof passes locally.
- 2026-12-17: Proof on zaduna.my.id from this computer passes (user installed the proof plugin, delivered through a private claude.ai artifact). ACF PRO had no update to see; the Worker-to-site call is still open.
- 2026-12-17: A temporary Worker (user's yes) called zaduna.my.id through Cloudflare: not blocked. Deleted after the test. Only ACF PRO's update visibility is left of the proof.
- 2026-12-17: Phase 1 prototypes built (Situs, halaman situs, Pembaruan, progres tugas, Aktivitas) and checked in a browser at 1280 and 360 px: no console errors, no overflow; the add-site refusals, the update order, the stop rule, and the licence and DISALLOW_FILE_MODS messages behave as SPEC says.
- 2026-12-17: Prototypes approved and phase 0 closed (user). ACF PRO's update check moved to phase 1's trial, since ACF PRO has no release to observe yet. Phase 1 started.
- 2026-12-17: Phase 1 step 1: `sites` plugin with SPEC section 3's tables, Ed25519 key pair per site (private key encrypted with SETTINGS_KEY, bound to its public key), admin-only access, and the HTTPS/public address check. A site's address is unique once set (at enrolment). No screen yet.
- 2026-12-17: Phase 1 step 2: connector 0.1.0 in `wordpress/jagawp-connector/` (Pengaturan > Jagawp, enrolment, signed commands with an atomic used-id table, `ping`, `forget`), the dashboard's protocol code (`src/features/sites/protocol.ts`), shared test vectors, and a zip built before `dev` and `build`. `bun run connector:test` passes on the local WordPress (TC-05, TC-06, connector side of TC-07).
- 2026-12-17: Phase 1 step 3: `POST /api/connector/enroll`, the Situs page (`/app/situs`, now the app's home; `home` disabled) with Tambah situs and its code dialog, Hubungkan ulang, Coba lagi, and Hapus situs. The signed ping runs 3 s after enrolment from the Worker's `waitUntil` (user chose a direct ping until step 4). A reconnection's new key waits in `sit_enrollments` (migration `sites_0002_enrollment_keys`). TC-01 to TC-04, TC-07, TC-08, and TC-19 pass against a fake site; browser checked at 1280 and 360 px.
- 2026-12-18: Phase 1 step 4: job queue in the `Db` alarm (`src/features/sites/jobs.ts`): four slots, one job per site, 40 requests per alarm reserved at claim, no automatic retry, stale claims (15 min) end as timeouts (`unknown` for a change), queued jobs of a paused site fail with "Situs sedang dijeda.". The enrolment ping (3 s later) and Coba lagi are `ping` jobs; a site shows `busy` while it has one. Removing a site still calls the connector directly, so the answer says at once whether the key was forgotten. TC-09 passes; browser checked at 1280 and 360 px.
- 2026-12-18: Phase 1 step 5: connector `state` action (versions, plugins, themes, core and translation updates, administrators, file changes; `refresh` asks WordPress to look for updates again), `sync` jobs that keep one snapshot per site (a failed sync keeps the last one), a sync after every successful enrolment ping, `POST /api/sites/sync` for one, some, or all sites, Jeda/Lanjutkan, tags and notes. The Situs page follows the prototype (table on wide screens, cards on narrow, search, status, tag, and "Ada pembaruan" filters, bulk Sinkronkan); the site page has Ringkasan, Pembaruan, and Aktivitas. Coba lagi is a sync now; the separate ping route is gone. TC-11 and TC-12 pass; the local WordPress's real `state` answer passes the dashboard's check; browser checked at 1280 and 360 px.
- 2026-12-18: Phase 1 step 6: one-click login. The connector's signed `login` action gives a one-time token (kept as a hash in a transient, 60 seconds) for an administrator, or fails with 422 `not_admin` (a new answer kind, `jagawp_fail`, mapped to a message by `callSite`; the updates of step 7 can use it). The browser opens `admin-ajax.php?action=jagawp_login&token=…`; the token is claimed once in the used-id table, the user is checked again, signed in, and sent to the clean wp-admin address. WP Admin is not a job: like a removal, the person waits for the link (`steps`, 20 s). Only a connected site with a login user gets one; the link is never stored, and the log gets the user only. The login user is chosen on the site page from the last snapshot's administrators (`PATCH /api/sites/:id`, `login_user`). TC-13 passes in `connector:test`; the dashboard side in `login.test.ts`; browser checked at 1280 and 360 px with mocked answers for a connected site.
- 2026-12-18: Phase 1 step 7: the connector's `update` action (`includes/update.php`) runs WordPress's own upgraders: `bulk_upgrade` for a plugin or theme (it does not deactivate the plugin, as Dasbor > Pembaruan's AJAX), all translations, or core (only an offer newer than the installed version; a cached one can outlive its update). Known refusals answer 422 with a code (`file_mods`, `no_package`, `no_update`, `credentials`); other failures carry WordPress's message. `jagawp_fail` now throws, and an action's stray output is discarded. Dashboard: `POST /api/batches` (`{items: [{site, kind, file}]}`) queues one `update` job per item that the snapshot still offers on a connected site, per site in install order, logs "Mulai pembaruan", and syncs each site after its last item. A call that may still have reached the site (timeout, dropped connection, 5xx, an answer that is not the connector's) leaves the job `unknown` (logged "tidak diketahui"); the next successful sync decides `done` or `failed` by whether the installed version moved. TC-10 passes in `updates.test.ts`; TC-17 in `bun run connector:test-updates` (slow: it downgrades the local WordPress to 7.1.5 first). Learned: WordPress updates all pending translations by itself after any other update, and the WordPress image's opcache sees a changed `wp-config.php` only after about 2 seconds. No screen yet: step 8 adds the Pembaruan page that calls `POST /api/batches`.
- 2026-12-18: Phase 1 step 8: the Pembaruan page (`/app/pembaruan`, `GET /api/updates`) lists the connected sites' updates by component or by site, `?sites=` narrowing it (the site page's "Pilih dan perbarui", the site list's "Lihat pembaruannya"); an item a batch already has queued or running is shown "Sedang diperbarui" and skipped if chosen again (409 when nothing is left). The confirmation states the counts and that there is no backup yet. The batch page (`/app/pembaruan/:id`, `GET /api/batches/:id`) shows progress per site and item and polls every 3 s while a site of the batch has a job waiting; the Pembaruan page lists the 10 latest batches (`GET /api/batches`). The home page check runs inside each `update` job (3 requests: before on the site's first item of the batch, the update, after): broken is 5xx, unreachable, or WordPress's `wp-die-message` page. When the page was fine before and broken after, the site's other queued updates end `failed` with `cancelled: true` and "Dihentikan: beranda bermasalah setelah memperbarui {name}." (TC-15); broken from the start stops nothing (TC-16). Checked in a browser at 1280 and 360 px with mocked API answers.
- 2026-12-18: Phase 1 step 9: the Aktivitas page (`/app/aktivitas`, `GET /api/activity`) lists every entry newest first, 100 a page ("Muat lagi", cursor `before`), filtered on the server by site, action, and a local day (sent as a UTC `from`/`to` range), so a visit never reads the whole log; entries of removed sites show "(dihapus)" (TC-18). The actions are `ACTIVITY_ACTIONS` in `contract.ts`, and `logActivity` takes only those, so the filter cannot miss one; the core update's action is now "Perbarui WordPress". Each alarm first deletes finished jobs older than 30 days and entries older than 365 days (`pruneOld`, both on an index). Pembaruan and Aktivitas are hidden from the sidebar for members. Checked in a browser at 1280 and 360 px against the dev server's own data.
- 2026-12-18: Released `jagawp/v0.1.0` at 82f320dbab (user's request, before the trial so the app can be installed): `src/project/installer.json` gives the catalog title and description; the package built locally (283 KiB Worker, connector zip included) and its `release.json` carries both. No GitHub Release, no deploy. The trial (step 10) is still open: 0.1.0 has not yet connected a real site end to end.
- 2026-12-18: Released `jagawp/v0.1.1` at bc5ca6408f (user's request). 0.1.0's package had no connector zip, so `/connector/jagawp-connector.zip` answered 404 on an installed Worker: the starter's `scripts/release.ts` runs `vite build` itself, without the `prebuild` that built the zip, in a clean checkout. The zip is now also built by `postinstall`, which the Release workflow's `bun install` runs; checked in a clean clone and in the workflow's log. The local 0.1.0 package had looked right only because of an old zip left in `public/connector/`.
- 2026-12-18: Trial: on the user's install of 0.1.1, the site Dakwah ID updated ACF PRO 6.8.12 → 6.8.13.1 from a batch (home page checked before and after, item done). This is the ACF PRO check left over from phase 0: a premium plugin's update shows in the snapshot and installs through `admin-ajax.php`. The proof plugin's check is no longer needed.
- 2026-12-18: Phase 2 started (user) while phase 1's trial goes on. Step 1: WPVulnerability checked (license, FAQ, and live answers for a plugin, a premium plugin, a theme, core, and an unknown slug); the facts are in SPEC section 9, and the open question is closed. ACF PRO is known to the database.
- 2026-12-18: Phase 2 step 2: `monitor` plugin (migration `monitor_0001_uptime`: `mon_checks`, `mon_daily`, `mon_incidents`). It has no alarm of its own: the sites plugin's `runAlarm` runs `runMonitor` (due daily syncs queued as `sync` jobs, then up to 20 uptime checks, six at a time) before the queue, which gets the rest of the alarm's 40 requests; `scheduleAlarm` also looks at `monitorDueAt`. A site gets its row when it has an address: checks every 5 minutes, daily sync a day later spread by id, both skipped while paused. Checks fall on whole minutes so sites share alarms. A failure is checked again a minute later; the second opens an incident, a success closes it, turning checks off ends it. `checkHome` now times the answer, takes a keyword (case ignored, first 1 MiB), and names a timeout. Site page: tab Pemantauan (`GET`/`PUT /api/sites/:id/monitor`) with uptime 7 and 30 days, average response, incidents, interval and keyword; the tab row scrolls on narrow screens. TC-20 to TC-22 pass (alerts come with step 3); checked in a browser at 1280 and 360 px, a populated panel with a mocked answer.
- 2026-12-18: Phase 2 step 3: `alerts` plugin (migration `alerts_0001_log`, table `alr_log`, 200 entries kept). An event is recorded in the write that found it: `recordCheck` raises "down" when an incident opens and "up" (with how long it lasted) when it closes; `recordAnswer` raises "lost" when a connected site fails a ping or sync, once until it answers again. A kind switched off records nothing. Telegram (`telegram.ts`, from server-manager) is sent by the alarm, five per alarm, never retried; email goes to the starter's outbox (`enqueueMail`, ref `alerts:<id>`), which the alarm now delivers too (`deliverDue`). Delivery never throws, so monitoring goes on. Settings: section Peringatan (three switches, bot token as a secret, chat id, email address). Page Peringatan (`/app/peringatan`, `GET /api/alerts`, `POST /api/alerts/test`): channels, switched-off kinds, and the log with each channel's result. TC-20's alerts and TC-25 pass; checked in a browser at 1280 and 360 px, a populated log with a mocked answer. The "new vulnerability" kind comes with step 4.
- 2026-12-18: Phase 2 step 4: vulnerabilities (`src/features/monitor/vulns.ts`, migration `monitor_0002_vulns`: `mon_components` per site, rewritten from each stored snapshot; `mon_vulns` one WPVulnerability answer per plugin or theme slug or core version, asked again after 24 hours, an hour after a failure, the last answer kept; `mon_findings` per site). The alarm looks up at most 8 components (4 at a time) after the uptime checks; a component no site has any more is dropped when due. Versions are compared like PHP's `version_compare` with a missing part as zero (`compareVersions`, `affects`); a core answer is already for its version. "Tidak ada data" for a component the database does not know. A refreshed answer that adds a finding raises one "Kerentanan baru" alert per site (switch `alerts.vuln`); a first lookup or a new snapshot changes findings quietly. Page Kerentanan (`/app/kerentanan`, `GET /api/vulns`): components by severity with their vulnerabilities (fixed-in version, CVE, link) and sites, Perbarui starting a batch on the sites that have an update, then Tidak ada data. TC-23 passes; checked in a browser at 1280 and 360 px with a mocked answer (Perbarui's request checked, its answer mocked).
- 2026-12-18: Phase 2 step 5: TC-24 (`monitor/budget.test.ts`) connects 50 fake sites and runs a day of alarms at the times the Db sets them, counting rows through the `sql.exec` cursors: 914 alarms, 14,400 checks, 50 syncs, about 30,500 rows written and 423,000 read, at most 24 requests in an alarm. The first run wrote 45,000 rows: the index on `mon_checks.next_at` cost a row per check, so migration `monitor_0003_drop_next_index` drops it (the table has one row per site). The test stubs `AbortSignal.timeout`: a simulated day leaves workerd's 10,000 active timers full. Phase 2's exit (a real site down and back up, one Telegram message each) needs release 0.2.0 on the user's Worker.
- 2026-12-18: Released `jagawp/v0.2.0` (user) on 48c6a9260d; the installer description now names monitoring, vulnerabilities, and alerts. The package carries the connector zip; the Release workflow passed.
- 2026-12-18: Phase 3 started (user). Step 1: connector 0.2.0 updates itself. Pembaruan offers `kind: 'connector'` (last in install order) to a site whose `state` says `self_update: true` and whose connector is older than the dashboard's `CONNECTOR` (`compareVersions`, moved from `monitor` to `sites/contract.ts`); the job signs `{kind, version, sha256}`. The connector downloads `<its dashboard>/connector/jagawp-connector.zip` without redirects, refuses another hash (`checksum`), a version not newer (`no_update`), or another folder (`connector_folder`), and installs over itself with `Plugin_Upgrader::install(..., overwrite_package)`, staying active. A site on 0.1.0 shows a one-time manual update notice with the zip's link. The local WordPress now gets a writable copy of the connector (`wp.sh sync`, run by `connector:test`) instead of a read-only mount. TC-32 passes in `connector:test` (wrong hash, older version, redirect, then the real install and a ping answered by the new version); the dashboard side in `updates.test.ts`; site page checked in a browser at 1280 and 360 px with mocked answers.
- 2026-12-18: Released `jagawp/v0.2.1` (user) on 5d90a2b8fc: connector 0.2.0 with self-update. Package built from a clean clone: its connector zip has the SHA-256 the Worker carries (`connector.json` made by `postinstall`); the Release workflow passed.
