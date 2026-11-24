// The bimbel plugin (docs/bimbel): its migrations and its Durable Object RPC methods. Logic lives in the files
// imported below; each entry only delegates. Writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, type RpcContext, type RpcOf } from '@/server/plugin'
import { meOf } from './access'
import { migrations } from './migrations'

const plugin = definePlugin({
  name: 'bimbel',
  after: ['auth'],
  migrations,
  rpc: {
    bimbelMe: read(({ sql }: RpcContext, userId: number) => meOf(sql, userId)),
  },
  // Pending kiosk pairing requests live for minutes; after a restore a screen simply asks for a new code.
  rowlessTables: ['bimbel_kiosk_pairings'],
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
