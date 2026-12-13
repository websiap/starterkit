import { definePlugin, read, steps, type RpcContext, type RpcOf } from '@/server/plugin'
import { QUEUE_ALL, registerProductSync } from '@/features/cf/sync'
import { refreshUsage } from './live'
import * as analytics from './server'
import { analyticsSync } from './sync'

// Account usage & Free-plan quota analytics across all Cloudflare accounts (Workers, DO, R2, AI, Vectorize).
registerProductSync(analyticsSync)

const plugin = definePlugin({
  name: 'cfanalytics',
  after: ['cf'],
  migrations: [{ name: 'cfanalytics_0001_usage', sql: analytics.MIGRATION + '\n' + QUEUE_ALL }],
  rpc: {
    cfanalyticsList: read(({ sql }: RpcContext) => analytics.listAnalytics(sql)),
    cfanalyticsRefresh: steps((ctx: RpcContext, accountId: string) => refreshUsage(ctx, accountId)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
