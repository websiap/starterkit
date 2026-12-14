// Shared by client and server: no React, Hono, or database imports.
// Adapted from usecase/installer's Cloudflare account usage report (Workers, Durable Objects, R2, AI, Vectorize).

export type UsageKey =
  | 'workerRequests'
  | 'workerCpuP99Ms'
  | 'doRequests'
  | 'doGbSeconds'
  | 'doRowsRead'
  | 'doRowsWritten'
  | 'doBytes'
  | 'r2Bytes'
  | 'r2ClassA'
  | 'r2ClassB'
  | 'aiNeurons'
  | 'vectorizeQueried'
  | 'vectorizeDimensions'

/**
 * Workers Free plan reference allowances (consumable daily/monthly quotas & storage caps).
 * `workerCpuP99Ms` is intentionally excluded: it is a per-request performance metric (1% slowest requests such as
 * PBKDF2 login or cron/alarm bursts), not a consumable quota that halts an account when >10 ms.
 */
export const FREE_ALLOWANCE: Partial<Record<UsageKey, number>> = {
  workerRequests: 100_000,
  doRequests: 100_000,
  doGbSeconds: 13_000,
  doRowsRead: 5_000_000,
  doRowsWritten: 100_000,
  aiNeurons: 10_000,
  r2ClassA: 1_000_000,
  r2ClassB: 10_000_000,
  vectorizeQueried: 30_000_000,
  doBytes: 5e9,
  r2Bytes: 10e9,
  vectorizeDimensions: 5_000_000,
}

export type UsageWorker = {
  name: string
  requests: number
  errors: number
  cpuP99Ms: number | null
  doRequests: number
  doBytes: number
}

export type UsageBucket = {
  name: string
  bytes: number
  classA: number
  classB: number
}

export type UsageIndex = {
  name: string
  dimensions: number
  queried: number
}

export type UsageReport = {
  day: string
  monthStart: string
  daily: {
    workerRequests: number
    workerErrors: number
    workerCpuP99Ms: number | null
    doRequests: number
    doGbSeconds: number
    doRowsRead: number
    doRowsWritten: number
    aiNeurons: number
  }
  monthly: {
    r2ClassA: number
    r2ClassB: number
    vectorizeQueried: number
  }
  stored: {
    doBytes: number
    r2Bytes: number
    vectorizeDimensions: number
  }
  workers: UsageWorker[]
  buckets: UsageBucket[]
  indexes: UsageIndex[]
  gaps: string[]
}

export type AnalyticsAccountRow = {
  account_id: string
  name: string
  token_id: number
  canRead: boolean
  synced_at: string | null
  fetched_at: string | null
  max_share: number
  report: UsageReport | null
}

export type AnalyticsPage = {
  accounts: AnalyticsAccountRow[]
}

export type RefreshAnalyticsResult = {
  account_id: string
  fetched_at: string
  max_share: number
  report: UsageReport
}

export function shareOf(key: UsageKey, value: number | null): number | null {
  const limit = FREE_ALLOWANCE[key]
  return value !== null && limit ? value / limit : null
}

/** Highest share (0..Infinity) across every consumable Free-plan quota in an account report. */
export function maxQuotaShare(report: UsageReport): number {
  const entries: [UsageKey, number | null][] = [
    ['workerRequests', report.daily.workerRequests],
    ['doRequests', report.daily.doRequests],
    ['doGbSeconds', report.daily.doGbSeconds],
    ['doRowsRead', report.daily.doRowsRead],
    ['doRowsWritten', report.daily.doRowsWritten],
    ['doBytes', report.stored.doBytes],
    ['r2Bytes', report.stored.r2Bytes],
    ['r2ClassA', report.monthly.r2ClassA],
    ['r2ClassB', report.monthly.r2ClassB],
    ['aiNeurons', report.daily.aiNeurons],
    ['vectorizeQueried', report.monthly.vectorizeQueried],
    ['vectorizeDimensions', report.stored.vectorizeDimensions],
  ]
  let top = 0
  for (const [k, v] of entries) {
    const s = shareOf(k, v)
    if (s !== null && s > top) top = s
  }
  return top
}

/** Highest share (0..Infinity) across a single Worker's consumable Free-plan quotas. */
export function workerMaxShare(worker: UsageWorker): number {
  const entries: [UsageKey, number | null][] = [
    ['workerRequests', worker.requests],
    ['doRequests', worker.doRequests],
    ['doBytes', worker.doBytes],
  ]
  let top = 0
  for (const [k, v] of entries) {
    const s = shareOf(k, v)
    if (s !== null && s > top) top = s
  }
  return top
}
