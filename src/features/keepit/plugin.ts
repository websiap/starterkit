import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as keys from './keys'
import { MIGRATIONS } from './schema'

// A bookmark keeper the Karakeep mobile app uses as its server (docs/keepit/SPEC.md).
const plugin = definePlugin({
  name: 'keepit',
  after: ['auth'],
  // The app calls /api/trpc and /api/assets; the starter serves them from routes/api/keepit-app/api/... Those routes
  // check the API key themselves. Our web UI's own routes go under /api/keepit, where the starter checks the session.
  serverApi: { prefix: '/api/keepit-app', rootPaths: ['api/trpc', 'api/assets'], error: c => c.json({ error: 'Internal server error' }, 500) },
  migrations: MIGRATIONS,
  rpc: {
    keepitCreateApiKey: write(({ sql, env }: RpcContext, userId: number, name: string) => keys.createApiKey(sql, env.AUTH_PEPPER, userId, name)),
    keepitKeyUser: read(({ sql, env }: RpcContext, key: string) => keys.keyUser(sql, env.AUTH_PEPPER, key)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
