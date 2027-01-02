# Ruang CMS: backup and recovery

Ruang stores CMS data in two places, and they are backed up separately:

| Data | Where | Backup |
|---|---|---|
| Content types, schema revisions, entries, entry revisions, media metadata (`cms_*` tables) | SQLite in the `Db` Durable Object | `/admin/backup` (full `.sql` file), and Durable Object point-in-time recovery (30 days) |
| Media bytes | R2 bucket `ruang-cms-media` (binding `MEDIA`), keys `media/<uuid>` | Copy of the bucket (below). R2 has no point-in-time recovery |

A media record names its object in `cms_media.object_key`. An entry revision names a media record by its ID in the revision data. Restoring one store without the other leaves records without bytes (the public and admin file routes then answer 404) or bytes without records (orphans that nothing serves).

## Back up

1. Download a full backup at `/admin/backup`. It includes every `cms_*` table and every revision.
2. Copy the bucket at the same time, for example with the R2 S3 API and `rclone`:

   ```sh
   rclone copy r2:ruang-cms-media ./media-backup-$(date +%Y%m%d)
   ```

   Without rclone, `bunx wrangler r2 object get ruang-cms-media/<key> --file <path> --remote` copies one object. `SELECT object_key FROM cms_media` in the `.sql` file lists the keys.

Uploads write the object before the record, and deletes remove the record before the object. A failure between the two steps leaves an orphan object, never a record without bytes. Take the bucket copy after the SQL backup, so that every record in the backup has its object in the copy.

## Recover

**SQL data lost or damaged.** Use Durable Object point-in-time recovery to a time before the damage (Cloudflare dashboard, or the Durable Objects PITR API). The `.sql` file is for inspection and for loading into a separate copy with `sqlite3`. The starter does not load it into a live Durable Object.

**Media bytes lost or damaged.** Copy the objects back under the same keys:

```sh
rclone copy ./media-backup-20261129 r2:ruang-cms-media
```

**Both.** Restore SQL first, then the bucket copy taken after that SQL backup.

## Verify

Open `GET /api/admin/media/check` as an administrator. It reads the records and the bucket and changes nothing.

```json
{ "records": 12, "objects": 13, "missing": [], "orphans": ["media/6f1c..."] }
```

- `missing`: records whose object is not in the bucket. Restore those keys from a bucket copy. If no copy has them, upload the images again, choose them in the affected entries, and then delete the empty records in the media library. A record still in use cannot be deleted until no draft or published revision uses it. Restoring an old entry revision that names a deleted image reports a field error and creates no draft.
- `orphans`: objects without a record, for example from an interrupted upload or from a bucket copy that is newer than the SQL backup. They are never served. Delete them with `bunx wrangler r2 object delete ruang-cms-media/<key> --remote` once you are sure no older SQL backup needs them.

`src/features/cms/media.test.ts` ("recovery") runs this check after an object is lost and after an orphan appears.

`src/features/cms/backup-restore.test.ts` loads a full backup into an empty database and compares every `cms_` row, its triggers, and the public pages.
