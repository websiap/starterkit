import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as alerts from './server'

// Down and recovery alerts to Telegram (docs/server-manager/SPEC.md "Status and alerts"). The servers relay decides
// when a server is down or back and calls `notifyServer` (telegram.ts); this plugin sends and logs. The bot token and
// chat id are the starter's settings (section "Peringatan Telegram"), the token encrypted.
const plugin = definePlugin({
  name: 'alerts',
  after: ['servers'],
  migrations: [
    {
      name: 'alerts_0001_log',
      sql: `
        CREATE TABLE alr_log (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          created_at TEXT NOT NULL,
          kind TEXT NOT NULL CHECK (kind IN ('down', 'up', 'test')),
          server_id INTEGER,
          server_name TEXT,
          status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'off')),
          error TEXT
        );
      `,
    },
  ],
  rpc: {
    alertsPrepare: read(({ storage, env }: RpcContext, serverId: number | null, force: boolean) => alerts.prepare(storage, env, serverId, force)),
    alertsRecord: write(({ sql }: RpcContext, entry: alerts.AlertRecord) => alerts.record(sql, entry)),
    alertsOverview: read(({ storage, env }: RpcContext) => alerts.overview(storage, env)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
