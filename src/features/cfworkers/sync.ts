// The Workers part of a sync (src/features/cf/sync.ts): scripts and custom domains per account, and the routes of each
// zone when the token can read them.
import { cfAll, cfFetch } from '@/features/cf/api'
import type { ProductSync } from '@/features/cf/sync'
import { replaceDomains, replaceRoutes, replaceScripts } from './server'

type CfScript = { id: string; modified_on?: string | null }

export const workersSync: ProductSync = {
  plugin: 'cfworkers',
  perm: 'workers',
  label: 'Workers',
  steps: (_sql, account) => [
    {
      key: 'cfworkers:scripts',
      cost: 1,
      run: async (token: string) => {
        const scripts = await cfFetch<CfScript[]>(token, `/accounts/${account.account_id}/workers/scripts`)
        return (db: SqlStorage) => replaceScripts(db, account.account_id, (scripts ?? []).map((s) => ({ name: s.id, modified_on: s.modified_on ?? null })))
      },
    },
    {
      key: 'cfworkers:domains',
      cost: 1,
      run: async (token: string) => {
        const domains = await cfFetch<{ hostname: string; service: string }[]>(token, `/accounts/${account.account_id}/workers/domains`)
        return (db: SqlStorage) => replaceDomains(db, account.account_id, domains ?? [])
      },
    },
    ...(account.perms.includes('routes') ? account.zones.map((zone) => ({
      key: `cfworkers:routes:${zone.zone_id}`,
      cost: 1,
      run: async (token: string) => {
        const routes = await cfAll<{ id: string; pattern: string; script?: string | null }>(token, `/zones/${zone.zone_id}/workers/routes`, 50)
        return (db: SqlStorage) => replaceRoutes(db, zone.zone_id, account.account_id, routes)
      },
    })) : []),
  ],
}
