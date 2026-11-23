import { definePlugin, read, steps, type RpcContext, type RpcOf } from '@/server/plugin'
import { QUEUE_ALL, registerProductSync } from '@/features/cf/sync'
import type { SaveInput } from './contract'
import { getConfig, preview, save } from './live'
import * as tunnels from './server'
import { tunnelSync } from './sync'

// Cloudflare Tunnel of every account (docs/cf-manager/SPEC.md "Tunnel"): a snapshot of tunnels and ingress hostnames,
// a live ingress editor with preview, version check, and DNS reconciliation.
registerProductSync(tunnelSync)

const plugin = definePlugin({
  name: 'cftunnel',
  after: ['cf', 'cfdns'],
  migrations: [{ name: 'cftunnel_0001_tunnels', sql: tunnels.MIGRATION + '\n' + QUEUE_ALL }],
  rpc: {
    cftunnelList: read(({ sql }: RpcContext) => tunnels.tunnels(sql)),
    cftunnelHostnames: read(({ sql }: RpcContext) => tunnels.hostnames(sql)),
    cftunnelKnownHosts: read(({ sql }: RpcContext, list: string[]) => tunnels.knownHosts(sql, list)),
    cftunnelConfig: read((ctx: RpcContext, account: string, tunnel: string) => getConfig(ctx, account, tunnel)),
    cftunnelPreview: read((ctx: RpcContext, account: string, tunnel: string, input: SaveInput) => preview(ctx, account, tunnel, input)),
    cftunnelSave: steps((ctx: RpcContext, account: string, tunnel: string, input: SaveInput) => save(ctx, account, tunnel, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
