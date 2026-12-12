import { definePlugin, type RpcOf } from '@/server/plugin'

// Mizwala, the mosque TV display (docs/mizwala/SPEC.md). Phase 1 serves the offline TV page only; tables and RPC
// methods (prefixed `mizwala`) come with the later phases.
const plugin = definePlugin({
  name: 'mizwala',
  after: ['auth'],
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
