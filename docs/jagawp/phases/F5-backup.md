# F5: Backup and restore, design

Phase 5 of [`PLAN.md`](../PLAN.md); rules in [`SPEC.md`](../SPEC.md) section 12. Status: **proposed, waiting for the user's approval** (2026-12-21).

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

One bucket per Jagawp installation. Under it, per site:

| Key | What |
|---|---|
| `sites/<site>/blobs/<sha256>` | One file of 256 KB or more, stored once whatever its name. |
| `sites/<site>/packs/<uuid>` | Small files (under 256 KB) put end to end, up to 16 MiB. A pack holds only files that no kept object already holds. |
| `sites/<site>/backups/<backup>/manifest.json.gz` | The signed list: backup id, site, time, every file's path, size, mtime, and SHA-256, the database parts' names and SHA-256, and the HMAC. Written by the connector. |
| `sites/<site>/backups/<backup>/db-NNNN.sql.gz` | The dump, in parts of at most 16 MiB raw. The table prefix is replaced by a placeholder, so a site reinstalled with another prefix can be restored. |
| `sites/<site>/index.json.gz` | Where each content lives: SHA-256 → blob, or pack, offset, and size. Written by the Worker after each backup and each deletion. |

The SQLite database holds no file list (a daily list of 20,000 files would be 20% of the 100,000 rows the Free Plan writes a day). `bak_backups` has one row per backup (site, status, kind manual, scheduled, before update or before restore, sizes, new bytes, counts, the step reached, the error). `bak_sites` has one row per site (schedule, next run, storage used, last done).

The HMAC covers only what the site had (paths, sizes, SHA-256s, database parts). Locations are not covered: they come from the Worker's index, and a wrong location gives content whose SHA-256 does not match, which the connector refuses.

## A backup, step by step

Each step is one signed call that does at most 20 seconds of work on the site, one job on the existing queue (`KINDS` in `src/features/sites/server.ts`). A step that ends with work left queues the next one. A step with no answer is tried again up to 3 times, then the backup is `failed`. Steps only read the site and write the connector's work folder, so trying again is safe.

1. **scan**: walk `wp-content` from a saved position. Leave out the work folder, `cache`, `upgrade`, and the folders of known backup plugins (UpdraftPlus, All-in-One WP Migration, Duplicator, BackWPup, WPvivid, BackupBuddy, Jetpack's backups). Write lines of path, size, mtime, SHA-256, and MD5 to `scan.tsv`, hashing only what the cache does not know.
2. **diff**: the connector sends the gzipped list of its SHA-256s. The Worker compares it with `index.json.gz` and keeps the missing ones in the job's payload.
3. **prepare**: for the missing contents, the connector builds packs and, for each file over 64 MiB, the MD5 of each 16 MiB part. It answers with the items to upload (id, size, MD5).
4. **upload**: the Worker presigns PUTs (15 minutes) for as many items as one step can take. A file over 64 MiB is a multipart upload: create, a presigned PUT per part, then complete. The connector streams each file with cURL (`CURLOPT_INFILE`), 4 at a time, and reports which items got 200.
5. **db**: dump the tables in chunks of 500 rows by primary key, from a saved table and key, leaving out the connector's own options (`jagawp_%`). Each finished part becomes an item for **upload**.
6. **finish**: the connector writes the manifest, signs it with HMAC-SHA256 and its key (option `jagawp_backup_key`, made on first use, never sent and never in a dump), and uploads it through one more presigned PUT. The Worker lists the site's keys (ListObjectsV2) to check that every item it presigned is there with its size, writes the new index, and marks the backup `done`. Any missing or wrong item: `failed`, with the reason, and never restorable (TC-36).

The work folder is `wp-content/jagawp-work-<32 random hex>/`, with `index.php`, `.htaccess`, and `web.config` denying access, and random file names (nginx ignores `.htaccess`). It is emptied after each backup and each restore.

Estimate for the fixture over a real connection: a first backup takes 10 to 30 steps (hashing about 1 minute on a shared host, 839 PUTs, 1.3 GB at 10 to 50 MB/s). A daily backup of an unchanged site takes 4 steps. Each step is one request from the Durable Object; the finish step adds 1 to 5 list requests.

## Retention and storage

- Keep the last N `done` backups per site (setting, default 7). A `failed` backup is removed after 7 days.
- Deleting backups: the Worker reads the kept manifests and the index, deletes blobs no kept backup uses, and deletes packs none of whose files are used (DeleteObjects, 1,000 keys per request), together with the deleted backups' manifests and database parts (TC-38). A pack with a few live files stays whole. This waste is bounded by the size of the site's small files (531 MB on the fixture). Rewriting packs is left for later.
- Storage used: the sum, per site, of its objects' sizes, kept up to date at each finish and deletion. No backup starts when the total for all sites is over the limit (setting, default 9 GB): "Penyimpanan backup penuh."

## Restore

1. The admin chooses database, files, or both, and types the site's address. The Worker queues a backup (kind before restore). The restore starts only when that backup is `done` (TC-39).
2. **check**: the connector downloads the manifest through a presigned GET. It checks the HMAC with its key. A site without a key (restored from zero) is accepted only while "Izinkan pemulihan" is on: a switch on the connector's page, one hour, set by a WordPress administrator. Otherwise it refuses (`restore_not_allowed`), and the Worker shows what to do.
3. **fetch**: presigned GETs for the blobs and packs that hold the manifest's files and database parts. The connector writes them into the work folder and checks each file's SHA-256 against the manifest before keeping it.
4. **database**: import the parts into tables named with a temporary prefix, statement by statement, from a saved position. Then one `RENAME TABLE` swaps all of them at once, copies the connector's `jagawp_%` options into the new tables, and drops the old ones. Until the swap, the site runs on its old database. If the restore stops before the swap, the site is unchanged.
5. **files**: move the checked files into place, then delete files under `wp-content` that the manifest does not have, leaving out the excluded folders and the connector's own folder (the running connector stays as it is).
6. The Worker queues a sync and logs the result. Maintenance mode is on from the start of the swap until the end.

## Protocol

New connector actions (connector 0.4.0; `backupSupported(snapshot)` hides the buttons for older ones): `backup_scan`, `backup_diff`, `backup_prepare`, `backup_upload`, `backup_db`, `backup_finish`, `restore_check`, `restore_fetch`, `restore_db`, `restore_files`, `backup_clean`. Presigned URLs travel only inside signed commands, and are never stored or logged on either side. The manifest's format and the HMAC go into `wordpress/jagawp-connector/tests/vectors.json`, checked by both sides.

## Not in 0.5

Compacting packs; restoring to another address (clone); restoring single files; encrypting on the site before upload (the bucket is private, and its provider encrypts at rest); multisite networks (backed up like a single site, but restore is tested only on single sites).
