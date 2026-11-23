// The DNS part of a sync (src/features/cf/sync.ts): one step per zone, and one for the account's Worker custom domains.
import { cfAll, cfFetch } from '@/features/cf/api'
import type { ProductSync } from '@/features/cf/sync'
import { recordCount, replaceWorkerDomains, replaceZoneRecords, type CfRecord } from './server'

const PER_PAGE = 500

export const dnsSync: ProductSync = {
  plugin: 'cfdns',
  perm: 'dns',
  label: 'DNS',
  steps: (sql, account) => [
    ...account.zones.map((zone) => ({
      key: `cfdns:${zone.zone_id}`,
      cost: 1 + Math.floor(recordCount(sql, zone.zone_id) / PER_PAGE),
      run: async (token: string) => {
        const records = await cfAll<CfRecord>(token, `/zones/${zone.zone_id}/dns_records`, PER_PAGE)
        return (db: SqlStorage) => replaceZoneRecords(db, zone.zone_id, account.account_id, records)
      },
    })),
    ...(account.perms.includes('workers') ? [{
      key: 'cfdns:workers',
      cost: 1,
      run: async (token: string) => {
        const domains = await cfFetch<{ hostname: string; service: string }[]>(token, `/accounts/${account.account_id}/workers/domains`)
        return (db: SqlStorage) => replaceWorkerDomains(db, account.account_id, domains ?? [])
      },
    }] : []),
  ],
}
