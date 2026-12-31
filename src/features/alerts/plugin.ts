import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as alerts from './server'

// Telegram alert log and settings (docs/pantaw/SPEC.md sections 3 & 7).
// AgentHub decides when down, recovery, and threshold alerts trigger and calls `notifyEvents`
// outside the Db write lock; this plugin sends and logs.
const plugin = definePlugin({
  name: 'alerts',
  after: ['agents', 'settings'],
  migrations: [
    {
      name: 'alerts_0001_log',
      sql: `CREATE TABLE alerts_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('down', 'up', 'cpu_high', 'cpu_ok', 'mem_high', 'mem_ok', 'disk_high', 'disk_ok', 'test')),
    server_id INTEGER,
    server_name TEXT,
    status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'off')),
    error TEXT
  );`,
    },
  ],
  rpc: {
    alertsPrepare: read(({ storage, env }: RpcContext, serverId: number | null, force: boolean) =>
      alerts.prepare(storage, env, serverId, force)),
    alertsRecord: write(({ sql }: RpcContext, entry: alerts.AlertRecord) =>
      alerts.record(sql, entry)),
    alertsOverview: read(({ storage, env }: RpcContext) =>
      alerts.overview(storage, env)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
