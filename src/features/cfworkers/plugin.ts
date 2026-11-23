import { definePlugin, read, type RpcContext, type RpcOf } from '@/server/plugin'
import { QUEUE_ALL, registerProductSync } from '@/features/cf/sync'
import * as workers from './server'
import { workersSync } from './sync'

// Workers of every account, read-only (docs/cf-manager/SPEC.md "Workers"): scripts, custom domains, routes.
registerProductSync(workersSync)

const plugin = definePlugin({
  name: 'cfworkers',
  after: ['cf'],
  migrations: [{ name: 'cfworkers_0001_workers', sql: workers.MIGRATION + '\n' + QUEUE_ALL }],
  rpc: {
    cfworkersList: read(({ sql }: RpcContext) => workers.workers(sql)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
