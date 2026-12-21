# Jagawp: requirements and design

Status: approved by the user on 2026-12-17.

Jagawp manages many WordPress sites from one dashboard, self-hosted on Cloudflare Workers. It is for one owner who maintains sites for themselves and their clients. The reference product is ManageWP (Orion): behaviour only, never its code, text, or images. Its Worker plugin (GPL) was read to learn the problems, not to be copied.

Build order: [`PLAN.md`](PLAN.md). Each feature below names the release that brings it; 0.1 is already usable daily.

## 1. Scope

The app has two parts:

- **Dashboard**: this Worker, with its `Db` Durable Object.
- **Connector**: our own WordPress plugin, `wordpress/jagawp-connector/` in this branch. ManageWP's plugin obeys only keys built into it, so it cannot be reused.

| Release | Brings |
|---|---|
| 0.1 | Connect sites, site list, sync, one-click login, updates (one site and bulk), activity log |
| 0.2 | Automatic sync, uptime, vulnerabilities, Telegram and email alerts |
| 0.3 | Manage plugins, themes, and users; previous version; scheduled updates; maintenance mode; cleanup; connector self-update |
| 0.4 | Clients, performance check, client report |
| 0.5 | Backup to S3-compatible storage and restore |

UI text is Indonesian (`id-ID`). The connector's own admin page is Indonesian too.

Out of scope unless the user asks:

- Team members with access per site.
- Public sign-up, billing, and several separate customers in one installation.
- Running PHP from the dashboard (code snippets) and editing site files: a stolen session would own every site.
- SEO ranking (needs a paid data source), SMS, clone and migration, template builder, local sync, link monitor, malware signature scan, Google Analytics, comment moderation.
- WordPress multisite networks. The connector refuses to connect one.

### Where we deliberately differ from the reference

- Each site has its own key pair. The site stores only the public key, so a leaked site database cannot be used to command that site or any other.
- An update is checked by opening the home page before and after, without screenshots.
- The dashboard never stores WordPress passwords.

## 2. Roles and access

| Role | Sees | Changes |
|---|---|---|
| Admin | Every site | Everything |
| Member | No site | Nothing |

- The owner is the only account, an admin. The member role comes from the starter and has no use here.
- Access is decided in the Durable Object. A site the user may not see, or that does not exist, answers 404: "Situs tidak ditemukan."

## 3. Data model

Dates are ISO strings. Tables of 0.1:

### `sit_sites`

`id`, `name`, `url` (home URL, `https://`), `ajax_url`, `status` (`pending`, `connected`, `error`, `paused`), `error`, `public_key`, `private_key_enc` (AES-GCM with `SETTINGS_KEY`), `login_user` (WordPress username for one-click login), `notes`, `last_sync_at`, `created_at`. `url` is unique among connected sites.

### `sit_enrollments`

`site_id`, `token_hash` (SHA-256), `expires_at`. Short-lived, left out of backups.

### `sit_snapshots`

One row per site: `site_id`, `data` (JSON), `synced_at`. `data` holds the versions of WordPress, PHP, database, and connector; plugins and themes (slug, name, version, active, available version); core and translation updates; administrator usernames; whether the site allows file changes; and whether maintenance mode is on, with its title and message. One row instead of one per plugin keeps a sync at a single write.

### `sit_tags`, `sit_site_tags`

Free tags on sites, used for filters and bulk selection.

### `sit_jobs`

`id`, `site_id`, `batch_id`, `kind`, `payload`, `status` (`queued`, `running`, `done`, `failed`, `unknown`), `result`, `created_by`, `run_at`, `claimed_at`, `finished_at`. Finished jobs are deleted after 30 days.

### `sit_activity`

`id`, `at`, `actor_name`, `site_id`, `site_name`, `action`, `target`, `result`, `detail`. Append only; kept 365 days, and kept when its site is removed.

### Later tables

- 0.2: `mon_checks` (per site: interval, keyword, last check, failures in a row, open incident, next check and daily sync), `mon_daily` (one row per site per day: checks, failures, total response time), `mon_incidents`, `mon_components` (what each site has installed, from its last snapshot), `mon_vulns` (cached answer per component), `mon_findings` (each site's current vulnerabilities, to tell a new one), `alr_log` (alerts and how each was delivered).
- 0.3: `sit_ignored` (the version an update goes to, set aside for one site or for every site), `sit_schedules` (one row per scheduled update: its name, one site or one tag, weekday, hour and time zone, what it updates, the next and last run, and the batch whose result is still to be reported).
- 0.4: `sit_clients` (name, email, notes) with `sit_sites.client_id`, `mon_performance` (each PageSpeed run per strategy), `mon_fixed` (a vulnerability that stopped applying to a site, for the reports; recorded from the upgrade to 0.4 on), `rep_reports`.
- 0.5: `bak_backups` (one row per backup: site, status, kind, sizes, counts, error) and `bak_sites` (per site: schedule, storage used); the file lists and contents are in the S3 bucket, never in SQLite rows (a daily list of 50,000 files would pass the 100,000 rows written a day).

## 4. Connection and commands (0.1)

### Connecting a site

1. An admin presses **Tambah situs** and enters a name. The dashboard makes an Ed25519 key pair and shows a connection code, once, valid 30 minutes. The code carries the dashboard address, site id, public key, and one-time token.
2. The admin installs the connector zip, downloaded from the dashboard, and pastes the code in **Pengaturan > Jagawp**.
3. The connector calls `POST /api/connector/enroll` with the token and its own addresses. It stores the public key and the administrator who pasted the code.
4. The dashboard sends a signed `ping`, then the first sync. Only a successful ping makes the site `connected`.

Rules:

- Wrong, used, or expired token: "Kode koneksi tidak berlaku. Buat kode baru di dashboard."
- The address must be public and `https://`: "Alamat situs harus HTTPS dan bisa dibuka dari internet."
- An address that is already connected: "Situs ini sudah terhubung."
- The ping fails: status `error`, with the reason in words (blocked by firewall, timeout, plugin not active, signature refused) and a **Coba lagi** button.
- **Hubungkan ulang** makes a new key pair and code for the same site; its history stays. The old key stops working once the new one is accepted by the connector.
- Removing a site tells the connector to forget its key when it can be reached. It is removed from the dashboard either way, and the message says which happened.

### Commands

- The dashboard calls the site's `admin-ajax.php`. WordPress then loads as in its admin, which many premium plugins need before they report an update.
- The body holds an exact payload string and its signature. The payload has the protocol version, site id, action, arguments, random id, and expiry (5 minutes). The connector checks the signature, site id, expiry, and that the id was never used. Anything else answers 403 and changes nothing.
- The connector accepts a fixed list of actions. There is no action that runs code or writes an arbitrary file.
- The Worker does not follow redirects and refuses private addresses.

### Job queue

- Anything that contacts a site is a job, run by the `Db` alarm, except a call the person waits for: the ping when a site connects, the one-click login link, and, from 0.3, the commands of section 10 that act at once (maintenance mode, cleanup, WordPress users). Those run inside the request with their own timeout (20 to 60 seconds) and are logged; one that changes a site is never repeated, and one that gets no answer is logged "tidak diketahui" and the next sync shows what happened. At most one job per site runs at a time, at most four sites in parallel, and at most 40 outgoing requests per alarm (Free plan: 50).
- A site call times out after 120 seconds. A job that changes a site is never repeated automatically: after a timeout it becomes `unknown`, a sync follows, and the versions found decide `done` or `failed`.
- A job claimed by an alarm that died is treated like a timeout.

## 5. Sites and sync (0.1)

- **Situs** is the home page: name, address, status, WordPress and PHP versions, number of updates, tags, last sync. Search by name or address; filter by status, tag, and "ada pembaruan".
- **Sinkronkan** works on one site, the selected sites, or all. Opening the list shows stored data and never contacts a site.
- A failed sync keeps the last snapshot, shows its age, and sets `error` with the reason.
- The site page shows Ringkasan (with notes and tags), Pembaruan, Plugin & tema, Pengguna WP, Perawatan, Pemantauan, and Aktivitas. A paused site gets no jobs: "Situs sedang dijeda."

## 6. One-click login (0.1)

- **WP Admin** opens the site, signed in as `login_user`. The admin chooses that user from the site's administrators; the default is the one who connected it.
- The link is signed, valid 60 seconds, and works once. The connector signs the user in and redirects to a clean address.
- The connector refuses a user who is no longer an administrator: "Pengguna login bukan administrator di situs ini. Pilih pengguna lain."
- Each link is written to the activity log.

## 7. Updates (0.1)

- **Pembaruan** lists every available update across sites, grouped by component ("Yoast SEO: 6 situs") or by site. The user selects items and presses **Perbarui**.
- Before running, a confirmation states the number of updates and sites, and reminds that the dashboard has no backup yet (until 0.5).
- Each item is its own job, per site in this order: plugins, themes, translations, core.
- Before the first item of a site the dashboard opens the home page. After each item it opens it again. If the page was fine before and now answers 5xx, cannot be reached, or shows WordPress's critical error, the rest of that site's items are cancelled: "Dihentikan: beranda bermasalah setelah memperbarui {name}."
- A batch page shows progress per site and item. It can be closed; the work continues. A failed item shows the site's own message.
- A site that forbids file changes: "Situs ini melarang perubahan file (DISALLOW_FILE_MODS)."
- A premium plugin with an update but no download: "Lisensi plugin ini tidak aktif atau pembaruannya harus dilakukan manual."

## 8. Activity log (0.1)

**Aktivitas** lists who did what, on which site, with the result. Filter by site, action, and date. Keys, tokens, and login links never appear in it.

## 9. Monitoring and alerts (0.2)

- **Automatic sync** once a day per site, spread over the day.
- **Uptime**: opens the home page every 5 minutes (choices per site: 5, 15, 30, 60 minutes, off). An optional keyword must appear in the page. Two failures in a row, the second about a minute later, open an incident; one success closes it. A paused site is not checked.
- The site page shows uptime for 7 and 30 days, average response time, and incidents. Checks run from Cloudflare only, so they say "up or down", not from which country.
- **Vulnerabilities**: installed versions are compared with the free WPVulnerability database (`wpvulnerability.net`), one request per component, cached 24 hours. Only the component's slug is sent. The page **Kerentanan** shows component, sites, severity, and the version that fixes it, with **Perbarui** and, for a plugin, **Nonaktifkan** (one deactivate job per site where it is active, the same action as on the site's Plugin tab). A component the database does not know is shown as "Tidak ada data", never as safe.
- WPVulnerability (checked 2026-12-18): data under CC0 1.0, commercial use allowed, no key for the per-component endpoints, attribution voluntary ("Vulnerability data from WPVulnerability." in the page's footer). No hard rate limit; the FAQ asks for local caching and calls more than 5,000 calls a day heavy. Jagawp asks once per distinct component and version a day, so 50 sites stay far below that. Endpoints: `https://www.wpvulnerability.net/plugin/<slug>/`, `/theme/<slug>/`, `/core/<version>/`. A plugin or theme answer lists every known vulnerability with `operator` (`min_version`, `min_operator`, `max_version`, `max_operator` among `lt`, `le`, `ge`, `gt`, and `unfixed`) and `impact.cvss3.severity`; Jagawp compares the installed version itself. The core answer already lists only the vulnerabilities of that version, without `operator`. An unknown slug answers 200 with `name: null` ("Tidak ada data"); a known component without vulnerabilities has a `name` and `vulnerability: null`.
- **Alerts** by Telegram and email: site down and back up, connection lost, new vulnerability, and the result of a scheduled update (section 10). Each kind can be turned off. One alert per event, no repeats. A "new vulnerability" is one a refreshed answer adds for an installed version; what a site has when it is first looked up, or after it installs something, shows on Kerentanan without an alert.

## 10. Managing a site (0.3)

- **Plugins and themes**: activate, deactivate, install from wordpress.org by search, delete. The connector cannot be deactivated from here: "Connector Jagawp tidak bisa dinonaktifkan dari dashboard." The active theme cannot be deleted: "Tema aktif tidak bisa dihapus."
- **Previous version**: reinstalls the version before the last update, for components from wordpress.org. The dashboard notes it at each sync, as the version a component had before its version went up (so an update made in WP Admin counts too). Others: "Versi lama hanya tersedia untuk plugin dan tema dari wordpress.org." Files only: the database is not rolled back, and the confirmation says so.
- **Ignored updates**: hide an update, per site or everywhere. An ignore holds for the version the update goes to, so a newer version shows again; it can be undone from the same lists. Ignored updates are left out of the Pembaruan page (unless asked for), the site list's count, and the schedules; starting an update by hand is not stopped by it.
- **Scheduled updates**: per site or tag, weekly day and hour, for plugins, themes, and minor core versions. The stop rule of section 7 applies, and the result is sent as an alert. Each schedule has one target (a site, or a tag, which covers the sites that carry it when it runs), a weekday and an hour on the clock of its own time zone (an IANA name, the browser's when it is made), and a choice of plugins, themes, and WordPress. Minor core means the offered version stays on the installed `x.y` branch. Translations and the connector's own update are never scheduled. A run queues the `update` jobs of the Pembaruan page as one batch, so the home page checks and the stop rule apply, and it takes only what the sites' last snapshots offer, leaving out ignored updates and anything already queued or running. It runs once: nothing is retried, and a run that is more than 2 hours late (the alarm did not come) is skipped and reported instead of made at an hour nobody chose. When the run's jobs are all over, one alert says how many updates went well, failed, were cancelled by the stop rule, or are not known yet, and lists up to five problems; a run with nothing to update sends none. A schedule can be paused, changed, and deleted (what it already queued goes on), and each of those is in the activity log.
- **WordPress users** (the tab Pengguna WP): list, add, change role, delete with posts moved to another user. The list is read from the site while the tab is open and is not kept in the dashboard; it can be searched by login, name, or email, narrowed by role, and is paged by 20. The last administrator can be neither deleted nor given another role: "Minimal harus ada satu administrator." The connector decides this, not the dashboard, which would be going by a snapshot that may be hours old; the delete dialog offers only other administrators to take the posts, and cannot be sent when there is none. A new user gets a random password that nobody sees, and WordPress's own email with a link to choose one; the person is told when that email could not be sent. A role change replaces every role the user had. Add, change role, and delete are in the activity log; listing is not.
- **Maintenance mode** (the tab Perawatan): on or off, with a title (up to 100 characters) and a message (up to 500), plain text. A visitor gets that page with status 503, `Retry-After`, and `noindex`; an administrator who is signed in still sees the site, and the login page, WP Admin, the REST API, and the dashboard's own commands work as before. The words are kept while it is off. The uptime check treats the maintenance page as up (the connector marks it with a header), so switching it on opens no incident. The site's own settings page (Pengaturan > Jagawp) can switch it off when the dashboard cannot reach the site, and forgetting the site switches it off. A cache plugin or CDN may keep serving old pages: the page says so. The site page shows a notice while it is on.
- **Cleanup** (the tab Perawatan): deletes post revisions beyond a chosen number (the newest of each post stay), expired transients, and spam comments, with their custom fields. Counts are shown first: **Hitung** asks the site and deletes and logs nothing, and **Bersihkan** is available only for a count of something taken for the same options, and asks first. A run deletes by the same rules as the count and says what it deleted; one that reaches the connector's time budget (3 to 20 seconds) says it is not complete, and running it again goes on. It is never repeated by itself and is in the activity log.
- **Connector update**: installs the dashboard's own connector version. The signed command carries the zip's SHA-256, and a different file is refused.

## 11. Clients and reports (0.4)

- **Clients**: name, email, notes. A site has at most one client.
- **Performance**: Google PageSpeed score and main metrics for mobile and desktop, on demand or weekly. It needs the admin's own API key, stored encrypted: "Isi API key PageSpeed di Pengaturan." The weekly check is a switch per site, off by default; it is never retried, and results are kept 400 days.
- **Client report**: a period and a client give a page with updates done, uptime, vulnerabilities closed, performance, backups, and a free note, with the installation's logo and colours. It prints to PDF from the browser and can be emailed. Its link is secret, expires after 90 days, and can be revoked. A finished report does not change afterwards. The period is a calendar month on the browser's clock (a running month up to the moment it is made); uptime counts the month's UTC days; vulnerabilities closed are those recorded from 0.4 on; backups join in 0.5. The report covers the sites the client has when it is made, copies the client's name, and stays when the client is changed or deleted. Its link's secret is stored, so an admin can copy it again (user, 2026-12-21); revoking is final. Email goes to the client's current address through the SMTP outbox.

## 12. Backup and restore (0.5)

This section sets the rules. How files are packed is designed and measured on the local WordPress before the build (PLAN, phase 5, `phases/F5-backup.md`).

- Storage is any S3-compatible bucket (R2, B2, Wasabi, AWS, MinIO), set by the admin in Pengaturan: endpoint, region, bucket, access key, and secret key (stored encrypted, never shown again). "Uji koneksi" writes, reads, and deletes a test object.
- The connector uploads straight to the bucket; a backup's content never passes through the Worker. The connector never holds the bucket's keys: for each object the dashboard signs a short-lived presigned URL (SigV4) and sends it in a signed command. Presigned URLs are never stored or logged.
- A backup holds the database and `wp-content`, without caches and other backup plugins' files. WordPress core and `wp-config.php` are not included.
- The connector works in short steps of at most 20 seconds. Unchanged files are not sent again: file contents are stored once per site by their SHA-256.
- Manual or scheduled (daily, weekly), keeping the last N. Files no remaining backup needs are deleted.
- A backup is `done` only when every part arrived and its checksum matches. Otherwise it is `failed` and cannot be restored.
- Storage used is shown, and no new backup starts above the admin's limit (default 9 GB; R2's free amount is 10 GB): "Penyimpanan backup penuh."
- The connector signs each backup's file list with an HMAC whose key exists only on the site and is never sent. A restore accepts only a list with that signature, and checks the SHA-256 of every file and database part before it writes anything. A dashboard taken over can therefore only bring back what the site itself backed up.
- **Restore** covers database, files, or both, to the same site address. The admin types the site's address to confirm, and a fresh backup is made first. If that backup fails, the restore does not start. The connector keeps its own connection while restoring.
- **Restore from zero**: a site reinstalled from nothing, with the connector installed and connected again, has no HMAC key. Its restore starts only after a WordPress administrator turns on "Izinkan pemulihan" on the connector's page (valid for one hour); the SHA-256 checks still apply.
- From 0.5, the update confirmation offers "Backup dulu": the site's updates run only after its backup is `done`.

## 13. Platform budget

Target: 50 sites on the Free plan. Durable Object limits are 100,000 requests and 100,000 rows written a day, and 5 million rows read.

- Uptime for 50 sites every 5 minutes is 14,400 checks a day. Each updates two rows (state and today's totals): about 29,000 rows written, plus at most 1,440 alarms.
- Measured by TC-24 (`src/features/monitor/budget.test.ts`, 2026-12-18): a day of checks, daily syncs, and vulnerability lookups for 50 sites took 914 alarms, about 30,500 rows written, about 423,000 rows read, and at most 24 requests in one alarm. The index on `mon_checks.next_at` was dropped for it: each check moved the row in the index too, a third row written per check.
- Progress pages poll every 3 seconds, and only while a job is running and the tab is visible.
- The Worker stays under 3 MB compressed. The connector zip is a static asset, outside the Worker.

## Decisions (2026-12-17)

1. **The name is Jagawp.** (user)
2. **Built on branch `usecase/jagawp` in its own worktree.** (user)
3. **Usable from the first phase; features are added in stages.** (user)
4. **The only user is the owner.** No team access and no customer accounts. (user)
5. **Backup comes last (0.5); the site's existing backup plugin stays in use until then.** (user)
6. **Vulnerability data comes from WPVulnerability; no paid source, and no SEO ranking.** Approved with the SPEC.
7. **The connector needs PHP 8.3 or newer, the oldest PHP branch still supported by php.net (8.2 ends 2026-12-31), and WordPress 6.4 or newer, the first to support PHP 8.3.** Older sites are not supported. (user, 2026-12-17; was PHP 7.4 and WordPress 5.6)
8. **Ed25519 key pair per site**, instead of a shared secret: the site holds nothing that can sign. Approved with the SPEC.
9. **Backups go to an S3-compatible bucket the admin chooses, uploaded by the connector with presigned URLs; restore is guarded by a site-held HMAC, and covers a site reinstalled from zero after a WordPress administrator allows it.** Replaces "the dashboard streams parts to a private R2 bucket". (user, 2026-12-21)

## Open questions

- None.

## Acceptance

Each check is a Vitest test through `call()` or `Db` RPC against a fake site, unless marked. "WP" means a PHPUnit test of the connector or a run against a local WordPress. "Browser" means a browser check.

| Id | Release | Check |
|---|---|---|
| TC-01 | 0.1 | A connection code works once; a wrong, used, or expired one is refused with its message |
| TC-02 | 0.1 | A site becomes `connected` only after a successful signed ping; each failure shows its reason |
| TC-03 | 0.1 | An address that is not HTTPS, is private, or is already connected is refused |
| TC-04 | 0.1 | No API answer, activity entry, or log holds a private key, token, or login link, except the one answer that creates it |
| TC-05 | 0.1 | WP: the connector refuses a wrong signature, another site's id, an expired command, a repeated id, and an unknown action, and changes nothing |
| TC-06 | 0.1 | WP: a command signed by the dashboard's WebCrypto code verifies in PHP (shared test vectors) |
| TC-07 | 0.1 | Reconnecting keeps the site's history, and the old key no longer works |
| TC-08 | 0.1 | Removing a site works when it is unreachable, and says so |
| TC-09 | 0.1 | Two jobs of one site never overlap; one alarm makes at most 40 outgoing requests |
| TC-10 | 0.1 | A change that timed out is not sent again; the next sync decides `done` or `failed` |
| TC-11 | 0.1 | The list reads stored data without contacting sites; a failed sync keeps the old snapshot |
| TC-12 | 0.1 | Search, the filters, and tags return the right sites; a paused site gets no jobs |
| TC-13 | 0.1 | WP: a login link works once, within 60 seconds, for an administrator only, and lands on a clean address |
| TC-14 | 0.1 | A bulk update makes one job per item, in the stated order per site |
| TC-15 | 0.1 | A home page that breaks after an item cancels the rest of that site only |
| TC-16 | 0.1 | A page that was already broken before the update does not cancel the items |
| TC-17 | 0.1 | WP: plugin, theme, translation, and core updates really change the installed version; forbidden file changes give the message |
| TC-18 | 0.1 | Every action is logged with actor, site, and result; the log survives the site's removal |
| TC-19 | 0.1 | A member gets 404 for every site and cannot start any job |
| TC-20 | 0.2 | One failure opens no incident; two do, and one success closes it; one alert each way |
| TC-21 | 0.2 | A missing keyword counts as down; a paused site is not checked |
| TC-22 | 0.2 | Uptime percentages match the recorded checks |
| TC-23 | 0.2 | Affected and fixed versions are compared correctly; an unknown component shows "Tidak ada data" |
| TC-24 | 0.2 | A day of checks for 50 sites stays within the budget of section 13 |
| TC-25 | 0.2 | A kind of alert that is off is not sent; a failed delivery does not stop monitoring |
| TC-26 | 0.3 | WP: install, activate, deactivate, and delete work; the connector and active theme are protected |
| TC-27 | 0.3 | WP: the previous version is reinstalled; a component outside wordpress.org gives the message |
| TC-28 | 0.3 | A schedule runs once at its time, skips ignored updates, and follows the stop rule |
| TC-29 | 0.3 | WP: the last administrator cannot be deleted or demoted |
| TC-30 | 0.3 | WP: maintenance mode shows the message to visitors and the site to administrators |
| TC-31 | 0.3 | WP: cleanup deletes exactly what it counted |
| TC-32 | 0.3 | WP: a connector zip with another checksum is refused |
| TC-33 | 0.4 | A site has at most one client, and deleting a client keeps its sites |
| TC-34 | 0.4 | A report's numbers match the data of its period and do not change later; an expired or revoked link answers 404 |
| TC-35 | 0.4 | Performance without an API key gives the message; the key is never returned |
| TC-36 | 0.5 | A backup with a missing or altered part is `failed` and cannot be restored |
| TC-37 | 0.5 | WP: after a backup, changes, and a restore, database and files equal the backup |
| TC-38 | 0.5 | Retention deletes only files no remaining backup uses; the storage limit stops new backups |
| TC-39 | 0.5 | A restore needs the typed address and does not start when the fresh backup failed |
| TC-40 | all | Browser: each page works at desktop width and at 360 px |

Plus: `bun run check` and `bun run test` pass.
