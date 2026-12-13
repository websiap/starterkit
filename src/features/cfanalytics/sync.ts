// Snapshot sync steps for Cloudflare Account Analytics: 1 step (2 calls) per account with Account Analytics: Read.
import type { ProductSync } from '@/features/cf/sync'
import { replaceUsage } from './server'
import { fetchAccountUsage } from './usage'

export const analyticsSync: ProductSync = {
  plugin: 'cfanalytics',
  perm: 'analytics',
  label: 'Analytics',
  steps: (_sql, { account_id }) => [{
    key: 'analytics',
    cost: 2,
    run: async (token) => {
      const report = await fetchAccountUsage(token, account_id)
      const fetchedAt = new Date().toISOString()
      return (db) => { replaceUsage(db, account_id, report, fetchedAt) }
    },
  }],
}
