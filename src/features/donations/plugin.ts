import { definePlugin, type RpcOf } from '@/server/plugin'

// Fundraising (docs/donations/SPEC.md, DESIGN.md): campaigns, donations, payments, fundraisers and payouts. Serves
// `/` (the public campaign listing), `/app` and `/admin` in place of the disabled `home` plugin. Migrations are named
// `donations_*`, RPC methods start with `donations`, tables with `donations_`.
const plugin = definePlugin({
  name: 'donations',
  after: ['auth', 'settings'],
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
