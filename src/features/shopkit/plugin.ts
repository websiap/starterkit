import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as general from './general'

const plugin = definePlugin({
  name: 'shopkit',
  after: ['auth', 'settings'],
  migrations: [
    {
      name: 'shopkit_0001_counters',
      sql: `CREATE TABLE shopkit_counters (
    key TEXT PRIMARY KEY,
    last INTEGER NOT NULL CHECK(last >= 0)
  ) WITHOUT ROWID;`,
    },
  ],
  rpc: {
    shopkitGeneral: read(({ sql }: RpcContext) => general.general(sql)),
    shopkitSaveGeneral: write(({ storage }: RpcContext, actorId: number, input: unknown) => general.saveGeneral(storage, actorId, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
