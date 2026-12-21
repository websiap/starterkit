import { definePlugin, read, steps, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import type { MonitorInput } from './contract'
import * as pagespeed from './pagespeed'
import * as monitor from './server'
import * as vulns from './vulns'

const NOW_MS = `(unixepoch('now', 'subsec') * 1000)`
const isoOf = (ms: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', (${ms}) / 1000.0, 'unixepoch')`

// Monitoring (SPEC section 9). It has no alarm of its own: the Db has one, owned by the sites plugin, whose
// `runAlarm` runs `monitor.runMonitor` first.
const plugin = definePlugin({
  name: 'monitor',
  after: ['sites'],
  migrations: [
    {
      // SPEC section 3, the tables of 0.2 (vulnerabilities come with their own migration). Sites that already have an
      // address are checked from 5 minutes after the upgrade, and synced daily from a day after it, spread by id.
      name: 'monitor_0001_uptime',
      sql: `CREATE TABLE mon_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    problem TEXT NOT NULL
  );
  CREATE INDEX mon_incidents_site ON mon_incidents(site_id, started_at);
  CREATE INDEX mon_incidents_ended ON mon_incidents(ended_at) WHERE ended_at IS NOT NULL;

  -- One row per site: its settings, the last check, and when the next check and daily sync are due.
  CREATE TABLE mon_checks (
    site_id INTEGER PRIMARY KEY REFERENCES sit_sites(id) ON DELETE CASCADE,
    interval INTEGER NOT NULL DEFAULT 5 CHECK(interval IN (0, 5, 15, 30, 60)),
    keyword TEXT NOT NULL DEFAULT '' CHECK(length(keyword) <= 100),
    next_at TEXT NOT NULL,
    sync_at TEXT NOT NULL,
    last_at TEXT,
    last_ok INTEGER,
    last_ms INTEGER,
    problem TEXT,
    fails INTEGER NOT NULL DEFAULT 0,
    incident_id INTEGER REFERENCES mon_incidents(id) ON DELETE SET NULL
  );
  CREATE INDEX mon_checks_next ON mon_checks(next_at);
  CREATE INDEX mon_checks_sync ON mon_checks(sync_at);

  -- One row per site per UTC day; total_ms sums the response times of the checks that passed.
  CREATE TABLE mon_daily (
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    checks INTEGER NOT NULL DEFAULT 0,
    failures INTEGER NOT NULL DEFAULT 0,
    total_ms INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (site_id, day)
  ) WITHOUT ROWID;
  CREATE INDEX mon_daily_day ON mon_daily(day);

  INSERT INTO mon_checks (site_id, next_at, sync_at)
    SELECT id, ${isoOf(`${NOW_MS} + 300000`)}, ${isoOf(`${NOW_MS} + 86400000 + ((id * 97) % 1440) * 60000`)}
    FROM sit_sites WHERE url IS NOT NULL;`,
    },
    {
      // Vulnerabilities (vulns.ts). Sites already synced get their components from the stored snapshot, and every
      // component is looked up at the next alarm.
      name: 'monitor_0002_vulns',
      sql: `CREATE TABLE mon_components (
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('plugin', 'theme', 'core')),
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    version TEXT NOT NULL,
    update_to TEXT,
    file TEXT NOT NULL,
    PRIMARY KEY (site_id, kind, slug)
  ) WITHOUT ROWID;
  CREATE INDEX mon_components_slug ON mon_components(kind, slug);

  -- One answer per component (a core version for core); known is null until the first answer.
  CREATE TABLE mon_vulns (
    kind TEXT NOT NULL,
    slug TEXT NOT NULL,
    known INTEGER,
    data TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(data)),
    fetched_at TEXT,
    next_at TEXT NOT NULL,
    error TEXT,
    PRIMARY KEY (kind, slug)
  ) WITHOUT ROWID;
  CREATE INDEX mon_vulns_next ON mon_vulns(next_at);

  CREATE TABLE mon_findings (
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    slug TEXT NOT NULL,
    vuln_id TEXT NOT NULL,
    found_at TEXT NOT NULL,
    PRIMARY KEY (site_id, kind, slug, vuln_id)
  ) WITHOUT ROWID;

  INSERT OR IGNORE INTO mon_components (site_id, kind, slug, name, version, update_to, file)
    SELECT sn.site_id, 'plugin', json_extract(p.value, '$.slug'), json_extract(p.value, '$.name'), json_extract(p.value, '$.version'),
      json_extract(p.value, '$.update'), json_extract(p.value, '$.file')
    FROM sit_snapshots sn, json_each(sn.data, '$.plugins') p WHERE json_extract(p.value, '$.slug') != '';
  INSERT OR IGNORE INTO mon_components (site_id, kind, slug, name, version, update_to, file)
    SELECT sn.site_id, 'theme', json_extract(t.value, '$.slug'), json_extract(t.value, '$.name'), json_extract(t.value, '$.version'),
      json_extract(t.value, '$.update'), json_extract(t.value, '$.file')
    FROM sit_snapshots sn, json_each(sn.data, '$.themes') t WHERE json_extract(t.value, '$.slug') != '';
  INSERT OR IGNORE INTO mon_components (site_id, kind, slug, name, version, update_to, file)
    SELECT site_id, 'core', json_extract(data, '$.wp'), 'WordPress', json_extract(data, '$.wp'), json_extract(data, '$.core'), 'wordpress' FROM sit_snapshots;
  INSERT OR IGNORE INTO mon_vulns (kind, slug, next_at)
    SELECT DISTINCT kind, slug, ${isoOf(NOW_MS)} FROM mon_components;`,
    },
    {
      // Every check moves next_at, so the index cost a second row written per check (14,400 a day for 50 sites,
      // TC-24). The table has one row per site: reading it whole each alarm costs less than keeping the index.
      name: 'monitor_0003_drop_next_index',
      sql: 'DROP INDEX mon_checks_next;',
    },
    {
      // SPEC section 11, 0.4: PageSpeed runs (kept 400 days, for client reports), the weekly switch per site, and the
      // vulnerabilities that stopped applying to a site (fixed), which reports count. The partial index is written only
      // when the weekly time moves, not at every uptime check.
      name: 'monitor_0004_performance',
      sql: `CREATE TABLE mon_performance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    strategy TEXT NOT NULL CHECK(strategy IN ('mobile', 'desktop')),
    at TEXT NOT NULL,
    score INTEGER CHECK(score IS NULL OR score BETWEEN 0 AND 100),
    fcp_ms INTEGER,
    lcp_ms INTEGER,
    tbt_ms INTEGER,
    cls REAL,
    si_ms INTEGER,
    error TEXT
  );
  CREATE INDEX mon_performance_site ON mon_performance(site_id, strategy, at);
  CREATE INDEX mon_performance_at ON mon_performance(at);
  ALTER TABLE mon_checks ADD COLUMN perf_weekly INTEGER NOT NULL DEFAULT 0 CHECK(perf_weekly IN (0, 1));
  ALTER TABLE mon_checks ADD COLUMN perf_at TEXT;
  CREATE INDEX mon_checks_perf ON mon_checks(perf_at) WHERE perf_weekly = 1;

  CREATE TABLE mon_fixed (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    site_id INTEGER NOT NULL REFERENCES sit_sites(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    vuln_id TEXT NOT NULL,
    title TEXT NOT NULL,
    found_at TEXT NOT NULL,
    fixed_at TEXT NOT NULL
  );
  CREATE INDEX mon_fixed_site ON mon_fixed(site_id, fixed_at);
  CREATE INDEX mon_fixed_at ON mon_fixed(fixed_at);`,
    },
    {
      // Whether the plugin or theme is active on the site, so the Kerentanan page can offer Nonaktifkan only where it applies.
      name: 'monitor_0005_component_active',
      sql: `ALTER TABLE mon_components ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1));
  UPDATE mon_components SET active = 0 WHERE kind = 'plugin' AND EXISTS (
    SELECT 1 FROM sit_snapshots sn, json_each(sn.data, '$.plugins') p
    WHERE sn.site_id = mon_components.site_id AND json_extract(p.value, '$.slug') = mon_components.slug AND json_extract(p.value, '$.active') = 0);
  UPDATE mon_components SET active = 0 WHERE kind = 'theme' AND EXISTS (
    SELECT 1 FROM sit_snapshots sn, json_each(sn.data, '$.themes') t
    WHERE sn.site_id = mon_components.site_id AND json_extract(t.value, '$.slug') = mon_components.slug AND json_extract(t.value, '$.active') = 0);`,
    },
  ],
  rpc: {
    monitorPanel: read(({ sql }: RpcContext, actor: Actor, siteId: number) => monitor.getPanel(sql, actor, siteId)),
    monitorVulns: read(({ sql }: RpcContext, actor: Actor) => vulns.vulnOverview(sql, actor)),
    monitorPerformanceRun: steps((ctx: RpcContext, actor: Actor, siteId: number) => pagespeed.runPerformanceNow(ctx, actor, siteId)),
    monitorPerformanceWeekly: write(({ sql, storage }: RpcContext, actor: Actor, siteId: number, weekly: boolean) => pagespeed.setWeekly(sql, storage, actor, siteId, weekly)),
    monitorSet: write(({ sql, storage }: RpcContext, actor: Actor, siteId: number, input: MonitorInput) => monitor.setMonitor(sql, storage, actor, siteId, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
