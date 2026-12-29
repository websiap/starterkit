import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ActivityKind } from './contract'
import * as cf from './server'
import { alarm, bookAlarm, requestSync, storeToken, swapToken } from './sync'
import type { Checked } from './tokens'

// The Cloudflare core (docs/cf-manager/SPEC.md): tokens, accounts, zones, the sync queue and its alarm, the activity
// log. Product plugins (cfdns, cftunnel, cfworkers) build on it.
const plugin = definePlugin({
  name: 'cf',
  after: ['settings'],
  migrations: [{ name: 'cf_0001_core', sql: cf.MIGRATION }, { name: 'cf_0002_sync_progress', sql: cf.MIGRATION_PROGRESS }],
  rpc: {
    cfListTokens: read(({ sql }: RpcContext) => cf.listTokens(sql)),
    cfAddToken: write((ctx: RpcContext, label: string, checked: Checked, legacy = false) => storeToken(ctx, label, checked, legacy)),
    cfReplaceToken: write((ctx: RpcContext, id: number, checked: Checked) => swapToken(ctx, id, checked)),
    cfDeleteToken: write(({ sql }: RpcContext, id: number) => cf.deleteToken(sql, id)),
    cfExportTokens: write(({ storage, env }: RpcContext, token: string | null, password: unknown, passphrase: string) => cf.exportTokens(storage, env, token, password, passphrase)),
    cfSync: write((ctx: RpcContext, accountId: string | null) => requestSync(ctx, accountId)),
    cfOverview: read(async ({ sql, storage }: RpcContext) => cf.overview(sql, await storage.getAlarm())),
    cfListActivity: read(({ sql }: RpcContext, filter: { kind?: ActivityKind; account?: string; q?: string; before?: number }) => cf.listActivity(sql, filter)),
  },
  // One admin runs the app; the overview is the admin area's home.
  filters: { 'auth.homeAfterLogin': (path, user) => (user.role === 'admin' ? '/admin' : path) },
  init: bookAlarm,
  alarm,
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
