import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import type { MonitorInput } from './contract'
import * as monitor from './server'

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
  ],
  rpc: {
    monitorPanel: read(({ sql }: RpcContext, actor: Actor, siteId: number) => monitor.getPanel(sql, actor, siteId)),
    monitorSet: write(({ sql, storage }: RpcContext, actor: Actor, siteId: number, input: MonitorInput) => monitor.setMonitor(sql, storage, actor, siteId, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
