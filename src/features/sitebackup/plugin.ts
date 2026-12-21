import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor, UpdateItem } from '@/features/sites/contract'
import * as backup from './server'
import * as jobs from './jobs'
import * as prune from './prune'
import * as schedule from './schedule'
import * as restore from './restore'
import * as updates from './updates'

// Backups of WordPress sites to the admin's S3-compatible bucket (SPEC section 12; design in
// docs/jagawp/phases/F5-backup.md). The connector uploads straight to the bucket with presigned URLs the Worker signs;
// file lists live in the bucket, so these tables hold one row per backup and one per site.
const plugin = definePlugin({
  name: 'sitebackup',
  after: ['sites'],
  migrations: [
    {
      name: 'sitebackup_0001_tables',
      sql: `CREATE TABLE bak_sites (
    site_id INTEGER PRIMARY KEY REFERENCES sit_sites(id) ON DELETE CASCADE,
    schedule TEXT NOT NULL DEFAULT 'off' CHECK(schedule IN ('off', 'daily', 'weekly')),
    weekday INTEGER CHECK(weekday IS NULL OR weekday BETWEEN 0 AND 6),
    hour INTEGER CHECK(hour IS NULL OR hour BETWEEN 0 AND 23),
    time_zone TEXT,
    next_at TEXT,
    used_bytes INTEGER NOT NULL DEFAULT 0,
    last_done_at TEXT
  );
  CREATE INDEX bak_sites_next ON bak_sites(next_at) WHERE next_at IS NOT NULL;

  -- id is a UUID: it names the backup's folder in the bucket, which outlives this database.
  CREATE TABLE bak_backups (
    id TEXT PRIMARY KEY,
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('manual', 'scheduled', 'update', 'restore')),
    status TEXT NOT NULL CHECK(status IN ('running', 'done', 'failed')),
    step TEXT NOT NULL DEFAULT 'scan',
    started_at TEXT NOT NULL,
    finished_at TEXT,
    files INTEGER NOT NULL DEFAULT 0,
    bytes INTEGER NOT NULL DEFAULT 0,
    db_bytes INTEGER NOT NULL DEFAULT 0,
    new_bytes INTEGER NOT NULL DEFAULT 0,
    error TEXT
  );
  CREATE INDEX bak_backups_site ON bak_backups(site_id, started_at);
  CREATE INDEX bak_backups_running ON bak_backups(status) WHERE status = 'running';`,
    },
    {
      name: 'sitebackup_0002_restores',
      sql: `-- backup_id has no foreign key: retention may delete the backup's row once the restore is over.
  CREATE TABLE bak_restores (
    id TEXT PRIMARY KEY,
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    backup_id TEXT NOT NULL,
    backup_at TEXT NOT NULL,
    before_id TEXT,
    scope TEXT NOT NULL CHECK(scope IN ('both', 'db', 'files')),
    status TEXT NOT NULL CHECK(status IN ('waiting', 'running', 'done', 'failed')),
    step TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    actor TEXT NOT NULL,
    error TEXT
  );
  CREATE INDEX bak_restores_site ON bak_restores(site_id, started_at);
  CREATE INDEX bak_restores_before ON bak_restores(before_id) WHERE status = 'waiting';`,
    },
  ],
  rpc: {
    sitebackupOverview: read(({ sql }: RpcContext, actor: Actor) => backup.isAdmin(actor) ? backup.overview(sql) : null),
    sitebackupTest: steps((ctx: RpcContext, actor: Actor) => backup.runTest(ctx, actor)),
    sitebackupSite: read(({ sql }: RpcContext, actor: Actor, siteId: number) => jobs.siteBackups(sql, actor, siteId)),
    sitebackupSchedule: write(({ sql, storage }: RpcContext, actor: Actor, siteId: number, body: unknown) => schedule.setSchedule(sql, storage, actor, siteId, body)),
    sitebackupDelete: write(({ sql, storage }: RpcContext, actor: Actor, id: string) => prune.deleteBackup(sql, storage, actor, id)),
    sitebackupRestore: write(({ sql, storage }: RpcContext, actor: Actor, siteId: number, body: unknown) => restore.startRestore(sql, storage, actor, siteId, body)),
    sitebackupStartUpdates: write(({ sql, storage }: RpcContext, actor: Actor, items: UpdateItem[]) => updates.startUpdatesWithBackup(sql, storage, actor, items)),
    sitebackupStart: write(({ sql, storage }: RpcContext, actor: Actor, siteId: number) => jobs.startBackup(sql, storage, actor, siteId, 'manual')),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
