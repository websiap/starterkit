// The Workers part of a sync (src/features/cf/sync.ts): scripts, custom domains, and the account's workers.dev subdomain
// per account; per Worker, whether workers.dev is on and (with Workers CI) its repository; routes per zone.
import { cfAll, CfError, cfFetch } from '@/features/cf/api'
import type { ProductSync } from '@/features/cf/sync'
import { repoFromTriggers } from './repo'
import { accountScripts, replaceDomains, replaceRoutes, replaceScripts, setScriptDetails, setSubdomain } from './server'

type CfScript = { id: string; tag?: string; modified_on?: string | null }

/** null on 404 (nothing there), the result otherwise. */
const optional = <T>(call: Promise<T>) => call.catch((error) => { if (error instanceof CfError && error.status === 404) return null; throw error })

export const workersSync: ProductSync = {
  plugin: 'cfworkers',
  perm: 'workers',
  label: 'Workers',
  steps: (sql, account) => {
    const a = account.account_id, ci = account.perms.includes('ci')
    return [
      {
        key: 'cfworkers:scripts',
        cost: 1,
        run: async (token: string) => {
          const scripts = await cfFetch<CfScript[]>(token, `/accounts/${a}/workers/scripts`)
          return (db: SqlStorage) => replaceScripts(db, a, (scripts ?? []).map((s) => ({ name: s.id, modified_on: s.modified_on ?? null, tag: s.tag ?? null })))
        },
      },
      {
        key: 'cfworkers:domains',
        cost: 1,
        run: async (token: string) => {
          const domains = await cfFetch<{ hostname: string; service: string }[]>(token, `/accounts/${a}/workers/domains`)
          return (db: SqlStorage) => replaceDomains(db, a, domains ?? [])
        },
      },
      {
        key: 'cfworkers:subdomain',
        cost: 1,
        run: async (token: string) => {
          const found = await optional(cfFetch<{ subdomain?: string }>(token, `/accounts/${a}/workers/subdomain`))
          return (db: SqlStorage) => setSubdomain(db, a, found?.subdomain ?? null)
        },
      },
      // Scripts found by the first step get their steps in the same sync (the steps are recomputed from the snapshot).
      ...accountScripts(sql, a).map((script) => ({
        key: `cfworkers:script:${script.name}`,
        cost: ci && script.tag ? 2 : 1,
        run: async (token: string) => {
          const [dev, triggers] = await Promise.all([
            optional(cfFetch<{ enabled?: boolean }>(token, `/accounts/${a}/workers/scripts/${encodeURIComponent(script.name)}/subdomain`)),
            ci && script.tag ? optional(cfFetch<unknown>(token, `/accounts/${a}/builds/workers/${script.tag}/triggers`)) : Promise.resolve(undefined),
          ])
          const repo = triggers === undefined ? undefined : repoFromTriggers(triggers)
          return (db: SqlStorage) => setScriptDetails(db, a, script.name, dev ? dev.enabled === true : null, repo)
        },
      })),
      ...(account.perms.includes('routes') ? account.zones.map((zone) => ({
        key: `cfworkers:routes:${zone.zone_id}`,
        cost: 1,
        run: async (token: string) => {
          const routes = await cfAll<{ id: string; pattern: string; script?: string | null }>(token, `/zones/${zone.zone_id}/workers/routes`, 50)
          return (db: SqlStorage) => replaceRoutes(db, zone.zone_id, a, routes)
        },
      })) : []),
    ]
  },
}
