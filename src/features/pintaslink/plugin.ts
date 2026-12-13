import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { LinkInput, LinkPatch } from './contract'
import * as links from './links'
import * as stats from './stats'
import type { Visit } from './visit'
import * as visits from './visits'

// Short links, their QR codes, and visit statistics (docs/pintaslink/SPEC.md).
const plugin = definePlugin({
  name: 'pintaslink',
  migrations: [
    {
      name: 'pintaslink_0001_links',
      sql: `CREATE TABLE pintaslink_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE CHECK(length(code) BETWEEN 3 AND 50),
    destination TEXT NOT NULL,
    title TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active', 'archived', 'off')),
    qr_style TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE TABLE pintaslink_tags (
    link_id INTEGER NOT NULL REFERENCES pintaslink_links(id) ON DELETE CASCADE,
    tag TEXT NOT NULL CHECK(length(tag) BETWEEN 1 AND 30),
    PRIMARY KEY (link_id, tag)
  ) WITHOUT ROWID;`,
    },
    {
      // No index or AUTOINCREMENT on pintaslink_visits: each costs another written row per visit (SPEC 9).
      name: 'pintaslink_0002_visits',
      sql: `CREATE TABLE pintaslink_visits (
    id INTEGER PRIMARY KEY,
    link_id INTEGER NOT NULL,
    at INTEGER NOT NULL,
    day TEXT NOT NULL,
    qr INTEGER NOT NULL CHECK(qr IN (0, 1)),
    visitor TEXT NOT NULL,
    country TEXT NOT NULL,
    city TEXT NOT NULL,
    device TEXT NOT NULL,
    browser TEXT NOT NULL,
    referrer TEXT NOT NULL
  );
  CREATE TABLE pintaslink_daily (
    link_id INTEGER NOT NULL,
    day TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    scans INTEGER NOT NULL DEFAULT 0,
    visitors INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (link_id, day)
  ) WITHOUT ROWID;
  CREATE TABLE pintaslink_breakdown (
    link_id INTEGER NOT NULL,
    day TEXT NOT NULL,
    dimension TEXT NOT NULL,
    value TEXT NOT NULL,
    visits INTEGER NOT NULL,
    PRIMARY KEY (link_id, day, dimension, value)
  ) WITHOUT ROWID;
  CREATE TABLE pintaslink_rollup (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    last_day TEXT NOT NULL,
    last_id INTEGER NOT NULL
  );
  INSERT INTO pintaslink_rollup (id, last_day, last_id) VALUES (1, '', 0);`,
    },
  ],
  rpc: {
    pintaslinkList: read(({ sql }: RpcContext, search: string) => links.listLinks(sql, search)),
    pintaslinkBase: read(({ sql }: RpcContext) => links.shortBase(sql)),
    pintaslinkTags: read(({ sql }: RpcContext) => links.listTags(sql)),
    pintaslinkGet: read(({ sql }: RpcContext, id: number) => links.getLink(sql, id)),
    pintaslinkResolve: read(({ sql }: RpcContext, code: string) => links.resolve(sql, code)),
    pintaslinkCreate: write(({ storage }: RpcContext, input: LinkInput, host: string) => links.createLink(storage, input, host)),
    pintaslinkUpdate: write(({ storage }: RpcContext, id: number, patch: LinkPatch, host: string) => links.updateLink(storage, id, patch, host)),
    pintaslinkDelete: write(({ storage }: RpcContext, id: number) => links.deleteLink(storage, id)),
    pintaslinkStats: read(({ sql }: RpcContext, linkId: number | null, from: string | null, to: string | null) => stats.readStats(sql, linkId, from, to, Date.now())),
    pintaslinkRecordVisit: write(async ({ storage }: RpcContext, linkId: number, visit: Visit) => {
      const now = Date.now()
      visits.recordVisit(storage, linkId, visit, now)
      await visits.scheduleRollup(storage, now)
    }),
  },
  alarm: ctx => visits.runAlarm(ctx),
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
