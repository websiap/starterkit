// The schoolpay plugin (docs/school-payment): its migrations and its Durable Object RPC methods. Logic lives in the
// files imported below; each entry only delegates. Writes run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, type RpcContext, type RpcOf } from '@/server/plugin'
import { meOf } from './access'
import { migrations } from './migrations'

const plugin = definePlugin({
  name: 'schoolpay',
  after: ['auth'],
  migrations,
  rpc: {
    schoolpayMe: read(({ sql }: RpcContext, userId: number) => meOf(sql, userId)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
