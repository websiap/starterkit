import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as care from './care'
import * as clients from './clients'
import type { ActivityFilter, Actor, ClientInput, CleanupInput, EnrollInput, IgnoreItem, Maintenance, ManageItem, NewUser, ScheduleInput, UpdateItem, UsersQuery } from './contract'
import * as schedules from './schedules'
import * as sites from './server'
import * as wpusers from './wpusers'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

const plugin = definePlugin({
  name: 'sites',
  after: ['auth'],
  migrations: [
    {
      // SPEC section 3, the tables of 0.1.
      name: 'sites_0001_tables',
      sql: `CREATE TABLE sit_sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    url TEXT CHECK(url IS NULL OR (url LIKE 'https://%' AND length(url) <= 2000)),
    ajax_url TEXT CHECK(ajax_url IS NULL OR (ajax_url LIKE 'https://%' AND length(ajax_url) <= 2000)),
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'connected', 'error', 'paused')),
    error TEXT,
    public_key TEXT NOT NULL,
    private_key_enc TEXT NOT NULL,
    login_user TEXT,
    notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 5000),
    last_sync_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  -- An address is set when a connector enrols, so one WordPress site belongs to one entry.
  CREATE UNIQUE INDEX sit_sites_url ON sit_sites(url) WHERE url IS NOT NULL;

  CREATE TABLE sit_enrollments (
    site_id INTEGER PRIMARY KEY REFERENCES sit_sites(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE sit_snapshots (
    site_id INTEGER PRIMARY KEY REFERENCES sit_sites(id) ON DELETE CASCADE,
    data TEXT NOT NULL CHECK(json_valid(data)),
    synced_at TEXT NOT NULL
  );

  CREATE TABLE sit_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE CHECK(length(name) BETWEEN 1 AND 40)
  );
  CREATE TABLE sit_site_tags (
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES sit_tags(id) ON DELETE CASCADE,
    PRIMARY KEY (site_id, tag_id)
  );
  CREATE INDEX sit_site_tags_tag ON sit_site_tags(tag_id);

  -- kind is not constrained: later releases add kinds without rebuilding the table.
  CREATE TABLE sit_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    batch_id TEXT,
    kind TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload)),
    status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued', 'running', 'done', 'failed', 'unknown')),
    result TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    run_at TEXT NOT NULL DEFAULT ${NOW},
    claimed_at TEXT,
    finished_at TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX sit_jobs_due ON sit_jobs(status, run_at);
  CREATE INDEX sit_jobs_site ON sit_jobs(site_id, status);
  CREATE INDEX sit_jobs_batch ON sit_jobs(batch_id) WHERE batch_id IS NOT NULL;
  CREATE INDEX sit_jobs_finished ON sit_jobs(finished_at) WHERE finished_at IS NOT NULL;

  -- Append only, and kept when its site is removed: no foreign key, the name is copied.
  CREATE TABLE sit_activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL DEFAULT ${NOW},
    actor_name TEXT NOT NULL,
    site_id INTEGER,
    site_name TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    result TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX sit_activity_at ON sit_activity(at);
  CREATE INDEX sit_activity_site ON sit_activity(site_id, at);`,
    },
    {
      // Hubungkan ulang: the new key pair waits with its code until the connector enrols, so the site keeps working
      // with its current key until then. Null for a new site, whose key is already in sit_sites.
      name: 'sites_0002_enrollment_keys',
      sql: `ALTER TABLE sit_enrollments ADD COLUMN public_key TEXT;
  ALTER TABLE sit_enrollments ADD COLUMN private_key_enc TEXT;`,
    },
    {
      // Abaikan pembaruan (SPEC section 10): the version an update goes to, set aside for one site, or for every site
      // (no site). Ending with the site; the key treats "every site" as site 0 so it cannot be there twice.
      name: 'sites_0003_ignored',
      sql: `CREATE TABLE sit_ignored (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER REFERENCES sit_sites(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('plugin', 'theme', 'core')),
    file TEXT NOT NULL CHECK(length(file) BETWEEN 1 AND 300),
    version TEXT NOT NULL CHECK(length(version) BETWEEN 1 AND 60),
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE UNIQUE INDEX sit_ignored_key ON sit_ignored(coalesce(site_id, 0), kind, file, version);`,
    },
    {
      // Pembaruan terjadwal (SPEC section 10): one site or every site with a tag (the tag's name, so a schedule outlives
      // a tag nobody carries for a while), a weekday and an hour on the clock of its own time zone. `next_run_at` is the
      // next time it runs; `awaiting` is the batch of its last run whose result has not been reported yet.
      name: 'sites_0004_schedules',
      sql: `CREATE TABLE sit_schedules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    site_id INTEGER REFERENCES sit_sites(id) ON DELETE CASCADE,
    tag TEXT COLLATE NOCASE CHECK(tag IS NULL OR length(tag) BETWEEN 1 AND 40),
    weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
    hour INTEGER NOT NULL CHECK(hour BETWEEN 0 AND 23),
    time_zone TEXT NOT NULL CHECK(length(time_zone) BETWEEN 1 AND 60),
    plugins INTEGER NOT NULL CHECK(plugins IN (0, 1)),
    themes INTEGER NOT NULL CHECK(themes IN (0, 1)),
    core INTEGER NOT NULL CHECK(core IN (0, 1)),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1)),
    next_run_at TEXT NOT NULL,
    last_run_at TEXT,
    last_batch TEXT,
    last_note TEXT NOT NULL DEFAULT '',
    awaiting TEXT,
    created_at TEXT NOT NULL DEFAULT ${NOW},
    CHECK((site_id IS NULL) != (tag IS NULL))
  );`,
    },
    {
      // SPEC section 11, the clients of 0.4. A site has at most one client; deleting a client keeps its sites (TC-33).
      name: 'sites_0005_clients',
      sql: `CREATE TABLE sit_clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    email TEXT NOT NULL DEFAULT '' CHECK(length(email) <= 254),
    notes TEXT NOT NULL DEFAULT '' CHECK(length(notes) <= 5000),
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  ALTER TABLE sit_sites ADD COLUMN client_id INTEGER REFERENCES sit_clients(id) ON DELETE SET NULL;
  CREATE INDEX sit_sites_client ON sit_sites(client_id) WHERE client_id IS NOT NULL;`,
    },
    {
      // A queued job that waits for something else (a backup before an update): not claimed, and no alarm for it, until `hold` is cleared.
      name: 'sites_0006_job_hold',
      sql: 'ALTER TABLE sit_jobs ADD COLUMN hold TEXT;',
    },
  ],
  // Connectors call `/api/connector/enroll` without a session; the route checks the one-time code.
  serverApi: { prefix: '/api/connector' },
  // Connection codes live 30 minutes; a restored backup must not bring one back.
  rowlessTables: ['sit_enrollments'],
  // The job queue (jobs.ts): every call to a site runs here (pings, syncs, updates, manage actions), except removal, WP Admin,
  // maintenance mode, the cleanup, and WordPress users, whose answer the person waits for (live.ts).
  alarm: sites.runAlarm,
  rpc: {
    sitesList: read(({ sql }: RpcContext, actor: Actor) => sites.listSites(sql, actor)),
    sitesGet: read(({ sql }: RpcContext, actor: Actor, id: number) => sites.getSite(sql, actor, id)),
    sitesCreate: write(({ sql, env }: RpcContext, actor: Actor, name: string, tokenHash: string, expiresAt: string) => sites.createSite(sql, env.SETTINGS_KEY, actor, name, tokenHash, expiresAt)),
    sitesNewCode: write(({ sql, env }: RpcContext, actor: Actor, id: number, tokenHash: string, expiresAt: string) => sites.newCode(sql, env.SETTINGS_KEY, actor, id, tokenHash, expiresAt)),
    sitesEnroll: write(({ sql, storage }: RpcContext, tokenHash: string, input: EnrollInput) => sites.enrollSite(sql, storage, tokenHash, input)),
    sitesSnapshot: read(({ sql }: RpcContext, actor: Actor, id: number) => sites.getSnapshotView(sql, actor, id)),
    sitesActivity: read(({ sql }: RpcContext, actor: Actor, id: number) => sites.listSiteActivity(sql, actor, id)),
    sitesSync: write(({ sql, storage }: RpcContext, actor: Actor, ids: number[] | null) => sites.syncSites(sql, storage, actor, ids)),
    sitesPause: write(({ sql, storage }: RpcContext, actor: Actor, id: number, paused: boolean) => sites.pauseSite(sql, storage, actor, id, paused)),
    sitesUpdate: write(({ sql }: RpcContext, actor: Actor, id: number, input: sites.SiteChanges) => sites.updateSite(sql, actor, id, input)),
    sitesAllActivity: read(({ sql }: RpcContext, actor: Actor, filter: ActivityFilter) => sites.listActivity(sql, actor, filter)),
    sitesUpdates: read(({ sql }: RpcContext, actor: Actor) => sites.listUpdates(sql, actor)),
    sitesBatches: read(({ sql }: RpcContext, actor: Actor) => sites.listBatches(sql, actor)),
    sitesBatch: read(({ sql }: RpcContext, actor: Actor, id: string) => sites.getBatch(sql, actor, id)),
    sitesStartUpdates: write(({ sql, storage }: RpcContext, actor: Actor, items: UpdateItem[]) => sites.startUpdates(sql, storage, actor, items)),
    sitesIgnore: write(({ sql }: RpcContext, actor: Actor, items: IgnoreItem[], everywhere: boolean) => sites.ignoreUpdates(sql, actor, items, everywhere)),
    sitesUnignore: write(({ sql }: RpcContext, actor: Actor, items: IgnoreItem[]) => sites.unignoreUpdates(sql, actor, items)),
    sitesSchedules: read(({ sql }: RpcContext, actor: Actor) => schedules.listSchedules(sql, actor)),
    sitesScheduleCreate: write(({ sql, storage }: RpcContext, actor: Actor, input: ScheduleInput) => schedules.createSchedule(sql, storage, actor, input)),
    sitesScheduleChange: write(({ sql, storage }: RpcContext, actor: Actor, id: number, input: ScheduleInput) => schedules.changeSchedule(sql, storage, actor, id, input)),
    sitesScheduleRemove: write(({ sql, storage }: RpcContext, actor: Actor, id: number) => schedules.removeSchedule(sql, storage, actor, id)),
    sitesClients: read(({ sql }: RpcContext, actor: Actor) => clients.listClients(sql, actor)),
    sitesClientCreate: write(({ sql }: RpcContext, actor: Actor, input: ClientInput) => clients.createClient(sql, actor, input)),
    sitesClientChange: write(({ sql }: RpcContext, actor: Actor, id: number, input: ClientInput) => clients.changeClient(sql, actor, id, input)),
    sitesClientRemove: write(({ sql }: RpcContext, actor: Actor, id: number) => clients.removeClient(sql, actor, id)),
    sitesManage: write(({ sql, storage }: RpcContext, actor: Actor, id: number, item: ManageItem) => sites.startManage(sql, storage, actor, id, item)),
    sitesLogin: steps((ctx: RpcContext, actor: Actor, id: number, post: number | null) => sites.loginSite(ctx, actor, id, post)),
    sitesMaintenance: steps((ctx: RpcContext, actor: Actor, id: number, input: Maintenance) => care.setMaintenance(ctx, actor, id, input)),
    sitesCleanup: steps((ctx: RpcContext, actor: Actor, id: number, input: CleanupInput, run: boolean) => care.cleanSite(ctx, actor, id, input, run)),
    sitesWpUsers: steps((ctx: RpcContext, actor: Actor, id: number, query: UsersQuery) => wpusers.listWpUsers(ctx, actor, id, query)),
    sitesWpUserAdd: steps((ctx: RpcContext, actor: Actor, id: number, input: NewUser) => wpusers.addWpUser(ctx, actor, id, input)),
    sitesWpUserRole: steps((ctx: RpcContext, actor: Actor, id: number, userId: number, role: string) => wpusers.setWpUserRole(ctx, actor, id, userId, role)),
    sitesWpUserDelete: steps((ctx: RpcContext, actor: Actor, id: number, userId: number, reassign: number) => wpusers.deleteWpUser(ctx, actor, id, userId, reassign)),
    sitesRemove: steps((ctx: RpcContext, actor: Actor, id: number) => sites.removeSite(ctx, actor, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
