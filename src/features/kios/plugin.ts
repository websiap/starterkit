import { definePlugin, read, type RpcContext, type RpcOf } from '@/server/plugin'
import { migrations } from './migrations'
import * as kios from './server'

// Kioslink: the creator's storefront (`/`), its pages and blocks, digital products, checkout, orders, and Area Pembeli.
// It replaces the starter's `home` plugin, so it serves `/`, `/app` (sends admins to /admin), and `/admin`.
const plugin = definePlugin({
  name: 'kios',
  after: ['auth', 'settings'],
  migrations,
  rpc: {
    kiosGetProfile: read(({ sql }: RpcContext) => kios.getProfile(sql)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
