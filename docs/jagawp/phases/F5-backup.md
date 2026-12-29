# F5: Backup and restore, design

Phase 5 of [`PLAN.md`](../PLAN.md); rules in [`SPEC.md`](../SPEC.md) section 12. Status: **approved by the user** (2026-12-21).

## Measurements (local WordPress, 2026-12-21)

Fixture from `wordpress/dev/measure/fixture.sh`: 20,555 files, 1,319 MB under `wp-content` (18,000 code files of 1 to 40 KB, 1,800 images of 50 to 400 KB, 40 videos of 5 to 20 MB), and 20,000 posts of about 10 KB (214 MB of SQL). Scripts: `measure/measure.php`, `measure/upload.php`, `measure/presign.ts` (it uses `src/features/sitebackup/s3.ts`). The files were in the page cache, and the S3 server was on the same computer, so time spent on disk and on the network is much lower than on a shared host. The counts and the memory use carry over to real sites.

| What | Result |
|---|---|
| Walk `wp-content` (path, size, mtime) | 0.12 s; 42 MB of PHP memory when the list is held in an array |
| SHA-256 of every file / MD5 of every file | 13.9 s / 3.2 s (about 95 MB/s and 410 MB/s) |
| File list as JSON / gzipped | 2.7 MB / 0.2 MB (fixture names repeat; expect about 1 MB on a real site) |
| Files under 64 KB / 256 KB / 1 MB | 18,684 (368 MB) / 19,750 (531 MB) / 20,515 (779 MB) |
| PUTs for a first backup: one object per file / files under 256 KB in 16 MiB packs | 20,555 / 839 (34 packs + 805 single objects) |
| Build one 16 MiB pack (268 files) | 0.02 s |
| Dump every table in chunks of 500 rows by primary key, gzipped | 6.9 s, 20,333 rows, 214 MB raw, 80 MB peak PHP memory (gzip ratio unrealistic on the fixture's text) |
| Upload through presigned URLs, small files (1 to 40 KB) | 141 files/s one at a time, 293 files/s with 8 in parallel |
| Upload, large files (5 to 20 MB) | 119 MB/s one at a time, 224 MB/s with 4 in parallel |
| Signed checksum, RustFS and SeaweedFS | Both reject a wrong `x-amz-checksum-sha256` and a wrong `Content-MD5` with 400 `BadDigest`. A presigned URL used without its signed checksum header, or with a different body and that body's own MD5, gets 403. |

MinIO no longer publishes Docker images, so the local S3 server is RustFS (`wordpress/dev/compose.yaml`, service `s3`, `http://localhost:9010`, bucket `jagawp`). It shares the WordPress container's network, so the dev server and WordPress both reach it under the same host name, which a presigned URL signs. SeaweedFS was tried once as a second implementation. R2 was not tested: it needs the user's account, and its documentation lists both checksums.

What follows from this:
- Packing small files makes a first backup 25 times fewer requests. Over a real connection, at 50 to 100 ms per request, that is 1 to 2 minutes of uploads instead of 20 to 35.
- Hashing is the slow part of reading, so the connector keeps a cache of (path, size, mtime) → hashes and hashes only what changed. A daily backup of an unchanged site reads no file.
- The file list must be streamed to a file, not held in an array: 42 MB for 20,000 files would be over 200 MB for 100,000.
- **Checksum: `Content-MD5`**, signed into every presigned PUT. Every S3-compatible service supports it, and it is four times cheaper to compute than SHA-256. SHA-256 is still computed for each file, because it is the content's address and what the HMAC covers.

## Storage layout

One bucket per JagaWP installation. Under it, per site:

| Key | What |
|---|---|
| `sites/<site>/blobs/<sha256>` | One file of 256 KB or more, stored once whatever its name. |
| `sites/<site>/packs/<uuid>` | Small files (under 256 KB) put end to end, up to 16 MiB. A pack holds only files that no kept object already holds. |
| `sites/<site>/backups/<backup>/manifest.json.gz` | The signed list: backup id, site, time, every file's path, size, mtime, and SHA-256, the database parts' names and SHA-256, and the HMAC. Written by the connector. |
| `sites/<site>/backups/<backup>/db-NNNN.sql.gz` | The dump, in parts of at most 16 MiB raw, one statement per line. The manifest records the table prefix, so a site reinstalled with another prefix can be restored (restore renames the tables and the prefixed keys in options and user meta). |
| `sites/<site>/backups/<backup>/index.json.gz` | Where each content lives: SHA-256 → blob, or pack, offset, and size. The connector writes it: the previous backup's index plus what this backup added. The latest `done` backup's index is the current one; retention writes a new one when it deletes content. |

The SQLite database holds no file list (a daily list of 20,000 files would be 20% of the 100,000 rows the Free Plan writes a day). `bak_backups` has one row per backup (site, status, kind manual, scheduled, before update or before restore, sizes, new bytes, counts, the step reached, the error). `bak_sites` has one row per site (schedule, next run, storage used, last done).

The HMAC covers only what the site had (paths, sizes, SHA-256s, database parts). Locations are not covered: they come from the index, and a wrong location gives content whose SHA-256 does not match, which the connector refuses.

## A backup, step by step

The connector has one action, `backup_step` (args: `backup`, the UUID; `index`, a presigned GET of the latest index or null; `urls`, presigned PUTs for what it asked for last time; `completed`, the multipart uploads the Worker finished). Each call works at most 20 seconds and keeps where it is in `state.json` in its work folder, so a repeated call goes on from there. Each call is one job on the existing queue (`KINDS.backup` in `src/features/sites/server.ts`, run by `src/features/sitebackup/jobs.ts`). A call with no answer is tried again after 30 seconds, up to 3 times; then the backup is `failed`. Calls only read the site and write the work folder, so trying again is safe.

The connector's phases, in order, each resumed where the last call stopped:

1. **list**: walk `wp-content` without following links into `list.tsv` (path, size, mtime). Leave out the work folder, `cache`, `upgrade`, `et-cache`, `litespeed`, and the folders of known backup plugins (UpdraftPlus, All-in-One WP Migration, Duplicator, BackWPup, WPvivid, BackupBuddy, Jetpack's backups). A path with a tab or newline, or an unreadable file, is skipped and counted.
2. **hash**: SHA-256 and MD5 of each file into `scan.tsv`, taken from the hash cache when size and mtime are unchanged. The cache is rewritten at the end.
3. **diff**: download the latest index (through the presigned GET). What it does not hold goes to `blobs.tsv` (256 KB or more) or `small.tsv`.
4. **pack**: each new large file becomes an upload item (over 64 MiB: parts of 16 MiB with their MD5s, for a multipart upload); small files are copied into packs of 16 MiB and hashed again as read (a file that changed meanwhile is recorded with what was read).
5. **db**: dump the tables of the site's prefix, 500 rows at a time by primary key, into parts of 16 MiB of SQL. The connector's own options and transients are left out.
6. **manifest**: once every large file is uploaded, write the manifest, sign it with HMAC-SHA256 and the site's key (option `jagawp_backup_key`, made on first use, never sent, not in the dump), and write the new index.
7. **upload**: the calls go on until every item is uploaded; then the answer is `done` with the list of objects this backup wrote.

At most 64 MiB wait in the work folder at once. Each call first uploads the items that have URLs (4 at a time, streamed from disk with cURL), then makes more items, and answers with `need`: items that want a URL (key, size, MD5, and part). The Worker turns `need` into presigned PUTs just before the next call; URLs are never stored, only what was asked for. Keys are checked: shared content goes under `sites/<site>/` (`blobs/<sha256>`, `packs/<id>`) and the backup's own files (`@db/…`, `@backup/…`) under its folder; anything else ends the backup (`bucketKey` in `src/features/sitebackup/run.ts`). For a multipart file the Worker creates the upload when its first part is asked for and completes it when the connector reports every part's ETag (at most 2 of each per call).

If S3 refuses a large file with `BadDigest`, the file changed after it was hashed: the connector hashes it again and asks for its new key, twice at most. Any other refusal of the same item 3 times fails the backup with S3's code.

When the connector is done, the Worker checks (TC-36): it reads the manifest and the index, works out every object the manifest needs (each file's blob or pack, by the index, with the least size it must have; each database part), and lists the site's folder (ListObjectsV2, 10 pages per job, more jobs if needed). Anything missing or too small: `failed`, never restorable. Otherwise `done`, and the listing's total is the site's storage used.

The work folder is `wp-content/jagawp-work-<32 random hex>/`, with `index.php`, `.htaccess`, and `web.config` denying access, and random file names (nginx ignores `.htaccess`). A finished backup leaves only its `state.json`; a new backup removes the folders of earlier ones. Uninstalling the connector removes the folder and both options.

Measured on the fixture (20,557 files, 1.4 GB, connector and RustFS on one computer): a first backup takes 25 calls and writes 856 objects; a second one, with nothing changed, takes 2 calls and writes 16 objects (the manifest, the index, and 14 database parts).

## Retention and storage

- Keep the last N `done` backups per site (setting, default 7). A `failed` backup is removed after 7 days.
- Deleting backups: the Worker reads the kept manifests and the index, deletes blobs no kept backup uses, and deletes packs none of whose files are used (DeleteObjects, 1,000 keys per request), together with the deleted backups' manifests and database parts (TC-38). A pack with a few live files stays whole. This waste is bounded by the size of the site's small files (531 MB on the fixture). Rewriting packs is left for later.
- Storage used: the sum, per site, of its objects' sizes, kept up to date at each finish and deletion. No backup starts when the total for all sites is over the limit (setting, default 9 GB): "Penyimpanan backup penuh."

## Restore

1. **Start** (`POST /api/sites/:id/restores`, `restore.ts`): the admin picks a finished backup, database, files, or both, and types the site's address (with or without `https://` and the trailing slash). The Worker starts a backup of kind `restore` and records the restore as `waiting` in `bak_restores`. When that backup is `done` (`backupEnded`, called from the backup's last job), the restore becomes `running` and its first job is queued; when it fails, the restore fails with "Backup sebelum pemulihan gagal" and the site is never called (TC-39). While a restore is waiting or running, the site takes no other backup, a second restore is refused, the backup being restored cannot be deleted, and retention keeps it even past "keep N".
2. **Steps**: jobs of kind `restore` call the connector's `restore_step`, one call each, with presigned GETs (900 s) of the backup's manifest and index and of the objects the connector asked for in its last answer (at most 100; keys checked with `bucketKey`, so only the site's contents and that backup's own files). URLs are made just before each call and never stored. A call with no answer, or answered with HTTP 5xx, is sent again up to 5 times, after 30 s, 1, 2, 4, and 4 minutes: the connector continues from what it saved, and a call that arrives while the previous one still runs waits for it (a lock in the work folder). Together the waits are longer than the 10 minutes of WordPress's maintenance page, so connectors before 0.6.1, which answer 503 to their own next step until then, finish too. The job kind is a change (`changes: true`): one that times out fails the restore with "Pemulihan berhenti tanpa jawaban dari situs".
3. **check** (connector, `includes/restore.php`): downloads the manifest and checks its HMAC with `jagawp_backup_key`. Without a match, it goes on only while "Izinkan pemulihan" is on (`jagawp_restore_allowed_until`, set for one hour by a WordPress administrator on Pengaturan > JagaWP); otherwise it fails `restore_not_allowed`, and the dashboard says to turn the switch on. The manifest must name this backup and this site's home address (`restore_address`), and every path must be relative, without `.`, `..`, or backslashes (`restore_manifest`).
4. **plan**: a file whose current content already has the listed SHA-256 is left as it is (the hash cache of the backup made just before spares hashing it). The rest, and the database parts, become the objects to download.
5. **fetch**: downloads 4 at a time into `jagawp-work-…/restore_<id>/`. A blob is hashed from disk; a pack is cut into its listed contents, each hashed; a database part is hashed whole. Any mismatch fails the restore (`restore_checksum`) before anything is written.
6. **db**: imports the parts into tables with a temporary prefix (`jgr<6 hex>_`), one statement per line, resuming at the saved part and byte (gzseek), with `sql_mode = NO_AUTO_VALUE_ON_ZERO` and foreign key checks off. Only `DROP TABLE IF EXISTS`, `CREATE TABLE`, and `INSERT INTO` of the backup's own prefix are accepted (`restore_db`). The connector's table of used command ids (`jagawp_seen`) is left out: the site keeps its own.
7. **swap**: WordPress's own `.maintenance` file goes up (removed again if the restore stops). WordPress reads it before the database and the plugins and answers 503 to every request, so since 0.6.1 the file itself lets the next step through: it holds the site's public key and calls `jagawp_restore_gate` (`includes/gate.php`), which passes only a `restore_step` to `admin-ajax.php` with a valid signature (the same `jagawp_check_command`; the command is checked again afterwards, its id included). Such a request loads the connector alone, not the other plugins or the theme, whose files may be half restored. Each step from here to the end writes the file again with the current time; WordPress ignores it once it is 10 minutes old, so an interrupted restore never leaves the site in maintenance for good. In the new tables: the connector's `jagawp_%` options are copied from the running site (connection, keys, work folder, switch), the connector is kept in `active_plugins`, and when the site now runs under another table prefix (restored from zero), `<old>user_roles` and user meta keys starting with the old prefix are renamed. Then one `RENAME TABLE` moves the old tables aside (`jgo<6 hex>_`) and the new ones in, and the old ones are dropped. Tables the backup does not have stay as they are. Repeated after a lost answer, the step finds no temporary tables left and only finishes. A restore that stops before this point leaves the site unchanged.
8. **files** and **clean**: each changed file is written through a temporary file and a rename in its folder, with its mtime, after checking that its folder resolves inside wp-content. Then files under wp-content that the manifest does not have are deleted. Neither touches the excluded folders, any `jagawp-work-*` folder, or the connector's own folder (the running connector stays as it is).
9. **finish**: maintenance off, the work files removed (the state stays, so a repeated call answers done), "Izinkan pemulihan" turned off. The Worker marks the restore `done`, logs **Pulihkan situs**, and queues a sync.

Measured on the local fixture (TC-37, `tests/restore.ts`): after changes to two files, a post, and an option, a restore of database and files took 2 calls and 6 to 19 seconds: 15 objects downloaded (the database parts and the pack holding the two changed files), 12 tables, 2 files written, 1 deleted; database and files then equal the state at the backup. The same backup restored into a WordPress installed again under the prefix `jg_` compares equal too.

## Backup dulu

The update confirmation can ask for a backup first (`POST /api/backup/updates`, `sitebackup/updates.ts`). The update jobs are queued at once with `sit_jobs.hold = 'backup:<id>'`: a held job is not claimed and wakes no alarm. Per site, the backup already running is waited for (it began before any of these updates), unless a restore is active; otherwise a backup of kind `update` starts. A site whose backup cannot start (connector before 0.4.0, storage full, a prune or restore active, bucket not set up) gets no updates and is listed in `refused`. `backupEnded` runs under the same write that ends the backup: done releases the held jobs, failed ends them with "Backup sebelum pembaruan gagal, jadi pembaruan situs ini tidak dijalankan." and logs it. A paused site's held jobs end like its other queued jobs. Scheduled updates do not take a backup first.

## Protocol

Connector 0.4.0 adds `backup_step` (above) and says so in `state` (`backup: 1`); the dashboard offers backups only to connectors of 0.4.0 or later (`BACKUP_MIN`). Its failures are 422 answers with codes `backup_s3`, `backup_space`, `backup_read`, `backup_db`, `backup_state`, and `backup_changing`, shown as "Backup gagal: " and the connector's words. Restore adds `restore_step` (above), in the same 0.4.0, with the failure codes `restore_not_allowed`, `restore_address`, `restore_manifest`, `restore_checksum`, `restore_s3`, `restore_space`, `restore_db`, and `restore_state`, shown as "Pemulihan gagal: " and the connector's words (`restore_not_allowed` as what to do). The manifest's format and its HMAC are in `wordpress/jagawp-connector/tests/vectors.json`, checked by both sides.

## Not in 0.5

Compacting packs; restoring to another address (clone); restoring single files; encrypting on the site before upload (the bucket is private, and its provider encrypts at rest); multisite networks (backed up like a single site, but restore is tested only on single sites); removing a deleted site's folder from the bucket (its `bak_` rows go with the site, its objects stay until the admin deletes them with the provider's tools).
