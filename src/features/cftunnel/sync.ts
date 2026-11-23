// The Tunnel part of a sync (src/features/cf/sync.ts): one step for the account's tunnels, then one per tunnel for its
// configuration. Tunnels found by the first step get their steps in the same sync.
import { cfAll, CfError, cfFetch } from '@/features/cf/api'
import type { ProductSync } from '@/features/cf/sync'
import { splitIngress, tunnelRow, type CfConfig, type CfTunnel } from './cloudflare'
import { accountTunnels, replaceRoutes, replaceTunnels } from './server'

export const tunnelSync: ProductSync = {
  plugin: 'cftunnel',
  perm: 'tunnel',
  label: 'Tunnel',
  steps: (sql, account) => [
    {
      key: 'cftunnel:list',
      cost: 1,
      run: async (token: string) => {
        const list = await cfAll<CfTunnel>(token, `/accounts/${account.account_id}/cfd_tunnel?is_deleted=false`, 100)
        return (db: SqlStorage) => replaceTunnels(db, account.account_id, list.filter((t) => !t.deleted_at).map(tunnelRow))
      },
    },
    ...accountTunnels(sql, account.account_id).map((id) => ({
      key: `cftunnel:${id}`,
      cost: 1,
      run: async (token: string) => {
        let config: CfConfig | null = null
        try {
          config = await cfFetch<CfConfig>(token, `/accounts/${account.account_id}/cfd_tunnel/${id}/configurations`)
        } catch (error) {
          if (!(error instanceof CfError && error.status === 404)) throw error // a local tunnel may have none
        }
        const { rules } = splitIngress(config?.config?.ingress)
        return (db: SqlStorage) => replaceRoutes(db, id, config?.version ?? null, rules)
      },
    })),
  ],
}
