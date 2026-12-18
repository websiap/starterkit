import { definePlugin, read, steps, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import * as alerts from './server'

// Alerts (SPEC section 9) by Telegram and email. Events are raised by monitoring (down, back up) and by the sites
// plugin (connection lost) in the write that found them; the sites plugin's alarm delivers them (`deliverAlerts`).
// Settings: section "Peringatan" (switches per kind, bot token encrypted, chat id, email address).
const plugin = definePlugin({
  name: 'alerts',
  after: ['sites', 'mail'],
  migrations: [
    {
      name: 'alerts_0001_log',
      sql: `CREATE TABLE alr_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    kind TEXT NOT NULL,
    site_id INTEGER,
    site_name TEXT NOT NULL DEFAULT '',
    text TEXT NOT NULL,
    telegram TEXT NOT NULL CHECK(telegram IN ('pending', 'sending', 'sent', 'failed', 'off')),
    telegram_error TEXT,
    claimed_at TEXT,
    email TEXT NOT NULL CHECK(email IN ('queued', 'failed', 'off')),
    email_error TEXT
  );
  CREATE INDEX alr_log_telegram ON alr_log(telegram) WHERE telegram IN ('pending', 'sending');`,
    },
  ],
  rpc: {
    alertsOverview: read(({ sql }: RpcContext, actor: Actor) => actor?.role === 'admin' ? alerts.overview(sql) : null),
    alertsTest: steps(async (ctx: RpcContext, actor: Actor) => {
      // The lock first, as every steps method does, before the arguments are looked at.
      if (!await ctx.write(() => actor?.role === 'admin')) return null
      return alerts.sendTest(ctx)
    }),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
