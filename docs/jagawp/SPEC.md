# JagaWP: requirements and design

Status: approved by the user on 2026-12-17. Section 14 (posts and pages: manage), with decision 14 and TC-41 to TC-56: approved by the user on 2026-12-23. Section 15 (write and send), with decisions 15 and 16 and TC-57 to TC-70: approved by the user on 2026-12-24, with the review of its prototype (decision 22). Decisions 19 to 22: user, 2026-12-23.

JagaWP manages many WordPress sites from one dashboard, self-hosted on Cloudflare Workers. It is for one owner who maintains sites for themselves and their clients. The reference product is ManageWP (Orion): behaviour only, never its code, text, or images. Its Worker plugin (GPL) was read to learn the problems, not to be copied.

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
| 0.6 | Manage a site's posts and pages |
| 0.7 | Write a post and send it to one site or several |

UI text is Indonesian (`id-ID`). The connector's own admin page is Indonesian too.

Out of scope unless the user asks:

- Team members with access per site.
- Public sign-up, billing, and several separate customers in one installation.
- Running PHP from the dashboard (code snippets) and editing site files: a stolen session would own every site.
- SEO ranking (needs a paid data source), SMS, clone and migration, template builder, local sync, link monitor, malware signature scan, Google Analytics, comment moderation.
- WordPress multisite networks. The connector refuses to connect one.
- Post types other than posts and pages (WooCommerce products and the like): later. Editing the content of an existing post: always in WordPress.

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
- 0.6: none. Posts and pages are read from the site.
- 0.7: `pst_articles` (an article written here: title, document, excerpt, tags, the image's description, size, and SHA-256, a version number, dates), `pst_images` (one JPEG per article; its rows are left out of the dashboard's own backup), `pst_publications` (one article on one site: the key, author, categories, status and time asked for, the result, the post's id and link, the image token's hash).

## 4. Connection and commands (0.1)

### Connecting a site

1. An admin presses **Tambah situs** and enters a name. The dashboard makes an Ed25519 key pair and shows a connection code, once, valid 30 minutes. The code carries the dashboard address, site id, public key, and one-time token.
2. The admin installs the connector zip, downloaded from the dashboard, and pastes the code in **Pengaturan > JagaWP**.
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
- WPVulnerability (checked 2026-12-18): data under CC0 1.0, commercial use allowed, no key for the per-component endpoints, attribution voluntary ("Vulnerability data from WPVulnerability." in the page's footer). No hard rate limit; the FAQ asks for local caching and calls more than 5,000 calls a day heavy. JagaWP asks once per distinct component and version a day, so 50 sites stay far below that. Endpoints: `https://www.wpvulnerability.net/plugin/<slug>/`, `/theme/<slug>/`, `/core/<version>/`. A plugin or theme answer lists every known vulnerability with `operator` (`min_version`, `min_operator`, `max_version`, `max_operator` among `lt`, `le`, `ge`, `gt`, and `unfixed`) and `impact.cvss3.severity`; JagaWP compares the installed version itself. The core answer already lists only the vulnerabilities of that version, without `operator`. An unknown slug answers 200 with `name: null` ("Tidak ada data"); a known component without vulnerabilities has a `name` and `vulnerability: null`.
- **Alerts** by Telegram and email: site down and back up, connection lost, new vulnerability, and the result of a scheduled update (section 10). Each kind can be turned off. One alert per event, no repeats. A "new vulnerability" is one a refreshed answer adds for an installed version; what a site has when it is first looked up, or after it installs something, shows on Kerentanan without an alert.

## 10. Managing a site (0.3)

- **Plugins and themes**: activate, deactivate, install from wordpress.org by search, delete. The connector cannot be deactivated from here: "Connector JagaWP tidak bisa dinonaktifkan dari dashboard." The active theme cannot be deleted: "Tema aktif tidak bisa dihapus."
- **Previous version**: reinstalls the version before the last update, for components from wordpress.org. The dashboard notes it at each sync, as the version a component had before its version went up (so an update made in WP Admin counts too). Others: "Versi lama hanya tersedia untuk plugin dan tema dari wordpress.org." Files only: the database is not rolled back, and the confirmation says so.
- **Ignored updates**: hide an update, per site or everywhere. An ignore holds for the version the update goes to, so a newer version shows again; it can be undone from the same lists. Ignored updates are left out of the Pembaruan page (unless asked for), the site list's count, and the schedules; starting an update by hand is not stopped by it.
- **Scheduled updates**: per site or tag, weekly day and hour, for plugins, themes, and minor core versions. The stop rule of section 7 applies, and the result is sent as an alert. Each schedule has one target (a site, or a tag, which covers the sites that carry it when it runs), a weekday and an hour on the clock of its own time zone (an IANA name, the browser's when it is made), and a choice of plugins, themes, and WordPress. Minor core means the offered version stays on the installed `x.y` branch. Translations and the connector's own update are never scheduled. A run queues the `update` jobs of the Pembaruan page as one batch, so the home page checks and the stop rule apply, and it takes only what the sites' last snapshots offer, leaving out ignored updates and anything already queued or running. It runs once: nothing is retried, and a run that is more than 2 hours late (the alarm did not come) is skipped and reported instead of made at an hour nobody chose. When the run's jobs are all over, one alert says how many updates went well, failed, were cancelled by the stop rule, or are not known yet, and lists up to five problems; a run with nothing to update sends none. A schedule can be paused, changed, and deleted (what it already queued goes on), and each of those is in the activity log.
- **WordPress users** (the tab Pengguna WP): list, add, change role, delete with posts moved to another user. The list is read from the site while the tab is open and is not kept in the dashboard; it can be searched by login, name, or email, narrowed by role, and is paged by 20. The last administrator can be neither deleted nor given another role: "Minimal harus ada satu administrator." The connector decides this, not the dashboard, which would be going by a snapshot that may be hours old; the delete dialog offers only other administrators to take the posts, and cannot be sent when there is none. A new user gets a random password that nobody sees, and WordPress's own email with a link to choose one; the person is told when that email could not be sent. A role change replaces every role the user had. Add, change role, and delete are in the activity log; listing is not.
- **Maintenance mode** (the tab Perawatan): on or off, with a title (up to 100 characters) and a message (up to 500), plain text. A visitor gets that page with status 503, `Retry-After`, and `noindex`; an administrator who is signed in still sees the site, and the login page, WP Admin, the REST API, and the dashboard's own commands work as before. The words are kept while it is off. The uptime check treats the maintenance page as up (the connector marks it with a header), so switching it on opens no incident. The site's own settings page (Pengaturan > JagaWP) can switch it off when the dashboard cannot reach the site, and forgetting the site switches it off. A cache plugin or CDN may keep serving old pages: the page says so. The site page shows a notice while it is on.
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

## 14. Posts and pages: manage (0.6)

The site page gets the tab **Pos & halaman**: the site's posts and pages, read from the site while the tab is open and not kept in the dashboard (as Pengguna WP, section 10). Each action is a signed command the person waits for, never repeated by itself. Other post types come later.

### The list

- 20 rows a page, newest date first: title, type (Pos, Halaman), status, date on the site's clock, author, categories, tags, and the badges **Kata sandi**, **Disematkan**, **Sedang diedit {name}**, **Jadwal terlewat**. Published rows link to the page on the site.
- Filters: type, status (Terbit, Terjadwal, Draf, Menunggu tinjauan, Privat, Sampah), category, and a search in the title. "Semua" leaves the trash out. Statuses added by plugins are not listed. A multilingual plugin does not hide the other languages.
- A sticky post stands at its date, once. The content and a post's password never leave the site: the answer only says that there is a password.
- **Large sites**: the search looks in titles only, because a search in the content reads every post. The connector asks the database for one row more than a page and answers whether there is a next page, instead of counting every match; the numbers per status come from WordPress's own count. Pages go up to 1,000: "Terlalu banyak hasil. Persempit pencarian."
- A site with a connector older than 0.5.0 shows the notice of the other tabs ("belum bisa mengelola pos dan halaman", with the link to Pembaruan); nothing is sent to it. A paused or unconnected site shows the sentence of Pengguna WP.

### Who makes a change

- Every change is made as the site's `login_user`, the administrator WP Admin signs in as. The connector sets that user for the command only: no session, no cookie, no password. Without one: "Pilih pengguna untuk WP Admin dulu." No longer an administrator: the sentence of section 6.
- WordPress's update functions check no permission themselves, so the connector asks WordPress first, per post: may this user edit it, publish, delete it, assign categories. A role plugin that says no is obeyed: "Pengguna login tidak boleh melakukan ini di WordPress."
- The post's author does not change. WordPress's "last edited by" and its revisions name the login user.
- Changes go through WordPress's own functions, so its hooks run as after a save in WP Admin. Plugins may then email subscribers or post to social media: publishing asks first and says so.
- **The content of an existing post never changes here.** WordPress saves the whole post again when only its title changes, and filters the content on the way: without a user that may write unfiltered HTML, embeds and scripts would be stripped. The connector therefore puts the stored content and excerpt back into every save it makes, and leaves the page template and the comment setting as they are.

### Being edited, or changed since it was read

- A post open in the WordPress editor is refused: "Sedang diedit oleh {name} di WordPress. Coba lagi setelah editornya ditutup." The connector reads WordPress's lock itself, because WordPress ignores a lock of the same user, and here that is usually the owner's own open editor. There is no take over; a lock ends about 150 seconds after the editor closes or loses its connection.
- Each row carries a fingerprint of the post (its fields, terms, content, and time of change), which goes back with a change. When it no longer matches: "Pos ini sudah berubah di WordPress. Daftar dimuat ulang." So a click repeated after a lost answer cannot apply a change twice.
- No answer: logged "tidak diketahui", and the list is read again.

### What can be changed

- **Title**: plain text, 1 to 300 characters: "Isi judul, maksimal 300 karakter."
- **Slug**: up to 200 characters, cleaned by WordPress. WordPress makes a taken slug unique with a number; the answer carries the slug it kept: "Slug itu sudah dipakai, jadi WordPress memakai {slug}." A draft's slug is only settled when it is published. Changing the slug of something published asks first: WordPress redirects the old address of a post, but not of a page ("Alamat lama halaman ini tidak dialihkan.").
- **Categories** (posts only): chosen from the site's own, searched on the site, at least one: "Pilih minimal satu kategori." None is created here; one that is gone meanwhile: "Kategori ini sudah tidak ada di situs." **Tags** are shown, not changed.
- **Status**: Draf, Menunggu tinjauan, Terbit, Privat. "Terbit" means visible now: a future date becomes the current time.
- **Password, private, sticky**: a password and the sticky mark stay through every change and are set in WordPress only. One exception is WordPress's own: making a protected post private removes its password, and the confirmation says so.
- The site's front page, posts page, and privacy page cannot be trashed or made non-public here: "Halaman ini dipakai situs sebagai {role}. Ubah dulu di WordPress."

### Scheduling

- For a draft, a post waiting for review, or a scheduled one. The time is typed on the site's clock (its WordPress time zone, a named zone or an offset), which the dialog shows with the site's current time. The connector converts it.
- WordPress publishes at once when a scheduled time has passed, so the connector refuses a time less than a minute ahead: "Waktu itu sudah lewat di situs ini. Pilih waktu lain, atau terbitkan sekarang."
- WordPress publishes scheduled posts with WP-Cron, which runs on visits or a server job. A scheduled post more than 5 minutes late gets **Jadwal terlewat** with **Terbitkan sekarang**, which keeps the planned time. When the site has a WP-Cron task more than 15 minutes late, the dialog warns: "WP-Cron situs ini tampaknya tidak berjalan, jadi pos terjadwal bisa terlambat terbit." The dashboard never publishes a late post by itself.

### Trash and deleting

- **Pindahkan ke sampah** and **Kembalikan**, as in WordPress: a restored post comes back as a draft with its slug and comments, whatever it was before, and the message says so.
- On a site with the trash turned off (`EMPTY_TRASH_DAYS` 0), WordPress deletes at once instead. The connector refuses: "Situs ini tidak memakai tempat sampah, jadi pos akan terhapus permanen. Hapus dari WordPress."
- **Hapus permanen** works only on chosen posts that are already in the trash, and asks first. There is no "Kosongkan sampah": it would delete posts nobody looked at, and WordPress empties its trash itself after the number of days the Sampah filter shows. (Decision 17.)

### Several at once

- Up to 20 posts, the page on screen: Terbitkan, Jadikan draf, Tambah kategori, Pindahkan ke sampah, Kembalikan, Hapus permanen. More: "Pilih maksimal 20 pos." Title, slug, and schedule are per post.
- It is one command. Each post is checked and changed on its own, so one that is refused does not stop the others. The connector starts no new post after its time budget (3 to 20 seconds, as cleanup): "Belum dikerjakan: waktu habis." The result lists each post with its reason, and those not done stay selected.

### Editing in WordPress

- **Edit di WordPress** uses the one-click login of section 6 and lands on the editor of that post. The signed `login` command carries the post's id, never an address. The connector checks that it is a post or page of this site, outside the trash, that the user may edit, keeps the id with the one-time token, and builds the editor's address itself. The link holds only the token; anything added to it is ignored.
- A post that is gone: "Pos ini sudah tidak ada di situs. Muat ulang daftar."

### Log, cache, and other work on the site

- Aktivitas gets one entry per post: Ubah pos, Jadwalkan pos, Pindahkan pos ke sampah, Kembalikan pos, Hapus pos permanen, with the title and what changed ("Status: Draf menjadi Terbit"). Reading the list is not logged. The editor link is logged as Login WP Admin with the title.
- WordPress clears its own cache for a changed post, and cache plugins clear theirs through its hooks. JagaWP calls no cache plugin and no CDN, and the page says: "Cache situs atau CDN bisa menampilkan versi lama beberapa saat."
- While a restore of the site waits or runs, changes are refused: "Situs sedang dipulihkan dari backup. Coba lagi setelah selesai."

## 15. Posts: write and send (0.7)

The page **Tulisan** (`/app/articles`, admin only, in the sidebar group Situs & klien): write an article once, give it a featured image, and send it to one site or several as a new post. Pages are not made here.

### The article and its format

- An article has a title (1 to 300 characters), text, an optional excerpt (up to 500), up to 20 tags, and an optional image with its description. It is a draft in the dashboard until it is sent.
- The editor offers paragraphs, headings 2 to 4, bold, italic, strikethrough, code, links (`https`, `http`, `mailto`), lists, quotes, code blocks, and a line. No images in the text, tables, embeds, colours, or raw HTML.
- Stored in the dashboard as the editor's document (JSON), checked and rebuilt by the Worker against that list; never as HTML from the browser.
- **Stored in WordPress as blocks** (paragraph, heading, list, quote, code, separator), which the block editor opens as normal blocks. A site with the classic editor shows the same post, since the blocks hold plain HTML.
- Allowed HTML: `p`, `br`, `h2` to `h4`, `strong`, `em`, `s`, `code`, `pre`, `a` with `href`, `ul`, `ol` with `start`, `li`, `blockquote`, `hr`, and the classes WordPress's own blocks need. The connector checks this again, whatever its user may write in WordPress, and refuses content with anything else in it. Text in square brackets is stored so that it shows as text: an article cannot run a shortcode. This holds until someone saves the post in WordPress: its editors write the brackets back as plain ones, and WordPress then treats them like anything else typed there.
- At most 40,000 bytes of blocks, about 6,000 words, so a signed command stays under the connector's 64 KB limit: "Tulisan terlalu panjang untuk dikirim (maksimal 40.000 byte)." The content travels base64-encoded, so a site's firewall does not take its HTML for an attack.
- A draft is saved with **Simpan**, and by itself when **Kirim** is pressed; not on every key. Leaving the page with unsaved text asks first. Saving a draft that another tab changed meanwhile: "Tulisan ini sudah diubah di tab lain. Muat ulang dulu."

### The image

- JPEG, PNG, or WebP is chosen; the browser turns it into a JPEG of at most 2,000 px and 1.5 MB. The Worker accepts only that, by its first bytes and size: "Gambar harus JPG, PNG, atau WebP dan tidak lebih dari 1,5 MB setelah diperkecil."
- It is stored at once when it is chosen, not with **Simpan**; its description belongs to the draft. It goes through the Worker, far below its body limit, into one row of the dashboard's database. It does not use the backup bucket: a browser upload with a presigned URL would need CORS rules on the bucket, which the backup never needed because servers upload there. **So a user without S3 storage gets exactly the same.**
- The connector fetches it from its own dashboard with a random token for this send (sent in the header `X-Jagawp-Token`, so it stays out of logs of addresses; stored as a hash, 15 minutes, 404 afterwards), without redirects, as it does its own update. The command carries the size and SHA-256. The connector refuses anything that differs or is not a JPEG, names the file itself, and gives it to WordPress's media library.
- All images together may take 200 MB: "Ruang gambar penuh. Hapus tulisan lama." They are left out of the dashboard's own backup file, where they would take twice their size and hold up writes; a dashboard loaded from that file asks for the image again.

### Sending

- **Kirim** chooses up to 20 connected sites with connector 0.6.0 or newer; others are shown with the reason. For each site: **categories** from that site (at least one), the **author**, and what it becomes: Terbit, Draf, or Terjadwal. The choices start from what the last article sent to that site used, else the site's default category and its login user. Sites are chosen first; the categories and authors are read from the chosen sites after that, and a site that does not answer is shown with the reason and can be left out. When a site publishes at once, the dialog says that visitors see it immediately and that plugins may send email.
- The author must be a user of that site who may write posts: "Penulis ini tidak boleh menulis pos di situs itu." The post is made as `login_user` (section 14), with the author set.
- Categories are never created. Tags that a site does not have are created there, as WordPress does.
- One moment for all sites when scheduled, typed on the browser's clock; the dialog shows each site's own time next to it. The rules of section 14 for a past time, WP-Cron, and a site being restored apply.
- With more than one site, the dialog notes: "Artikel yang sama di beberapa situs: mesin pencari biasanya hanya menampilkan salah satunya. Ubah tulisannya per situs kalau semuanya perlu ditemukan." Nothing is blocked and no canonical address is set.

### Results

- Each site is its own job on the queue and has its own result (Menunggu, Berjalan, Terkirim, Gagal, Belum pasti), so one failure stops nothing. The article's page shows them, with the post's link and **Edit di WordPress**. **Kirim ulang** covers the sites that failed; it opens the dialog with their earlier choices, which can be changed (another author, a new time).
- **No double post.** Each article and site pair has one random key, which stays the same for every try. The connector keeps it with the post and looks for it first: found means it answers with that post. It takes a database lock on the key, so two tries at the same time make one post.
- The connector makes the post as a draft, adds image, categories, and tags, and gives it its final status last. A send that stops halfway leaves an unpublished draft, which the next try finishes. An image that cannot be fetched fails the send; nothing is published without it.
- A lost answer gives "Belum pasti". The send is not repeated by itself: a minute later the dashboard asks the site, by the key, whether the post exists (reading only, three times at most), and that decides Terkirim or Gagal. Otherwise **Periksa lagi**.
- A post found in the site's trash counts as Terkirim, with a note that says where it is, and is not made again. One deleted for good is made again only by **Kirim ulang**.

### After sending

- From the first send the article is locked. It can go to more sites with the same text. When every send has failed, it can be edited again.
- A sent post belongs to its site: it is changed there, or under Pos & halaman. The dashboard never overwrites it, because the site's copy may have been edited since. **Duplikat** makes a new draft from the article.
- Deleting an article deletes its text, image, and results here, never the posts on the sites. Not while a send is running: "Tulisan ini sedang dikirim." A removed site's result stays, with the site's name.
- Aktivitas: Kirim tulisan per site with its result, and Hapus tulisan.

### For both stages

- Commands are signed, expire, and work once, as in section 4; the protocol version stays. No WordPress password is asked for or stored, and no image token appears in a log or an answer to the browser (TC-04).
- Free plan: opening the list costs one request to the Worker and one to the site and writes no row; nothing polls. A bulk action writes one log row per post. A send is one site call per job and 21 rows written per site, 15 of them the queue's and the log's (TC-70 measures it); the article's page polls every 3 seconds only while a send is open.

## Decisions (2026-12-17)

1. **The name is JagaWP.** (user; spelled "Jagawp" until 2026-12-30.) Only what a person reads has this spelling. Identifiers keep the old one, because installed apps and connected sites depend on them: `jagawp` in names of the Worker, branch, tags, files, slugs, options, and PHP functions, `JagawpDb`, `Jagawp_Failure`, the headers `X-Jagawp-*`, the user agents `Jagawp/…` and `JagawpConnector/…`, and the code prefix `jagawp1.`.
2. **Built on branch `usecase/jagawp` in its own worktree.** (user)
3. **Usable from the first phase; features are added in stages.** (user)
4. **The only user is the owner.** No team access and no customer accounts. (user)
5. **Backup comes last (0.5); the site's existing backup plugin stays in use until then.** (user)
6. **Vulnerability data comes from WPVulnerability; no paid source, and no SEO ranking.** Approved with the SPEC.
7. **The connector needs PHP 8.3 or newer, the oldest PHP branch still supported by php.net (8.2 ends 2026-12-31), and WordPress 6.4 or newer, the first to support PHP 8.3.** Older sites are not supported. (user, 2026-12-17; was PHP 7.4 and WordPress 5.6)
8. **Ed25519 key pair per site**, instead of a shared secret: the site holds nothing that can sign. Approved with the SPEC.
9. **Backups go to an S3-compatible bucket the admin chooses, uploaded by the connector with presigned URLs; restore is guarded by a site-held HMAC, and covers a site reinstalled from zero after a WordPress administrator allows it.** Replaces "the dashboard streams parts to a private R2 bucket". (user, 2026-12-21)

10. **Posts come in two stages: manage (0.6: list, search, filters; title, slug, categories, status, schedule, trash, restore), then write (0.7: a new post with a featured image, sent to one site or several).** (user, 2026-12-23)
11. **Posts and pages only; other post types later.** (user, 2026-12-23)
12. **The content of an existing post is edited in WordPress, through the one-click login that lands on its editor.** A simple editor here would break Gutenberg or Elementor layouts. (user, 2026-12-23)
13. **Posts are read from the site while the page is open and not kept in the dashboard**, as WordPress users are. No need to store them was found. (user, 2026-12-23)
14. **Changes are made as the site's login user, with WordPress's own permission checks asked first, and the stored content is put back into every save.** (approved with section 14, user, 2026-12-23)
15. **A new post is stored in WordPress as a small set of core blocks, and its image travels through the dashboard, not through S3.** (approved with section 15, user, 2026-12-24)
16. **A sent post belongs to its site: the dashboard never overwrites it.** (approved with section 15, user, 2026-12-24)
17. **Deleting for good works only on chosen posts already in the trash, up to 20 at once; there is no "Kosongkan sampah".** (user, 2026-12-23)
18. **0.6 is built without a prototype**; its screen follows Pengguna WP and Plugin & tema. (user, 2026-12-23)
19. **0.7 sends the featured image only.** Images inside the text come later; until then they are added through Edit di WordPress. (user, 2026-12-23)
20. **No SEO plugin fields in 0.7** (Yoast's or Rank Math's title, description, focus keyword); they are filled in through Edit di WordPress. (user, 2026-12-23)
21. **The same article on several sites gets a note only**: nothing is blocked, and no main site or canonical address is set. (user, 2026-12-23)
22. **The editor and the send dialog get a prototype, reviewed by the user before phase 7 is built.** (user, 2026-12-23)

## Open questions

None.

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
| TC-41 | 0.6 | WP: the list, its filters, and the title search return the right posts and pages; the trash only when asked; a sticky post once, at its date; no content and no post password in the answer |
| TC-42 | 0.6 | Reading the list stores and logs nothing; a member gets 404; a paused or unconnected site, or one being restored, gets its sentence and no command |
| TC-43 | 0.6 | WP: on a site with 20,000 posts, the first page, page 1,000, and a title search each answer within 2 seconds on the local WordPress, with whether there is a next page |
| TC-44 | 0.6 | WP: a change is made as the login user (last editor, revision), keeps the author, and runs WordPress's save hooks; a user who is no administrator or lacks the permission is refused |
| TC-45 | 0.6 | WP: after every action, content with blocks, an iframe, and a script, the excerpt, the page template, and the comment setting are byte for byte the same, also where the login user may not write unfiltered HTML |
| TC-46 | 0.6 | WP: a post locked by any user, the login user too, or changed since it was read is refused and unchanged; a change sent again after a lost answer is not applied twice |
| TC-47 | 0.6 | WP: a taken slug gets WordPress's number and the answer says so; a published post's old address redirects; the dialog says that a page's does not |
| TC-48 | 0.6 | WP: a time is read on the site's clock (a named zone and an offset); a past one is refused and publishes nothing; a late post is marked and Terbitkan sekarang keeps its time |
| TC-49 | 0.6 | WP: categories change, tags stay; an empty choice and a category that is gone are refused |
| TC-50 | 0.6 | WP: a password and the sticky mark survive title, slug, and status changes; the front, posts, and privacy pages cannot be trashed or hidden |
| TC-51 | 0.6 | WP: a trashed post comes back as a draft with its slug and comments; with the trash turned off nothing is deleted; Hapus permanen refuses a post outside the trash |
| TC-52 | 0.6 | WP: of several posts, a refused one does not stop the others; past the time budget the rest is reported as not done; 21 posts are refused |
| TC-53 | 0.6 | Each changed post has one entry in Aktivitas with title, change, and result; a call without an answer is "tidak diketahui" and not repeated |
| TC-54 | 0.6 | A connector older than 0.5.0 shows the notice, and the routes refuse without calling the site |
| TC-55 | 0.6 | WP: Edit di WordPress lands on that post's editor; a missing or trashed post or another type gives no link; an address or id added to the link changes nothing |
| TC-56 | 0.6 | WP: a change fires WordPress's cache-clearing hook for that post; the page shows the note about caches |
| TC-57 | 0.7 | Unknown nodes, marks, attributes, and link schemes never reach the stored document; the blocks made from it match the shared vectors |
| TC-58 | 0.7 | Browser: a sent post opens in the block editor without "unexpected content", on WordPress 6.4 and the newest, and reads right with the classic editor |
| TC-59 | 0.7 | WP: the connector refuses a signed command whose content has a script, another block, or an attribute outside the list; a shortcode in the text shows as text |
| TC-60 | 0.7 | A draft saved from an old version is refused; the limits on title, text, excerpt, and tags give their messages |
| TC-61 | 0.7 | The image works without S3 settings; another type or size is refused; its address works for one send only and expires |
| TC-62 | 0.7 | WP: the image becomes the featured image with its description; one with another SHA-256 or that is not a JPEG is refused |
| TC-63 | 0.7 | WP: author, categories, and status are set per site; an author who may not write posts and a missing category are refused; missing tags are created |
| TC-64 | 0.7 | One of three sites fails: the other two stay sent, and Kirim ulang calls only the failed one |
| TC-65 | 0.7 | WP: the same key sent twice, also at the same time, gives one post |
| TC-66 | 0.7 | A lost answer is "Belum pasti", is not sent again by itself, and is settled by the reading check |
| TC-67 | 0.7 | WP: a send stopped halfway or without its image leaves nothing public; the next try finishes the same post |
| TC-68 | 0.7 | One scheduled moment is right on sites in different time zones; a past one is refused |
| TC-69 | 0.7 | A sent article is locked, its copy is not; deleting it leaves the sites' posts; no route changes a sent post's content |
| TC-70 | 0.7 | Sending to 20 sites stays within 40 requests per alarm and 450 rows written; the dialog shows the note on duplicate content from two sites on |

Plus: `bun run check` and `bun run test` pass.
