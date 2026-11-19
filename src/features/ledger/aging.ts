// How receivables and payables are aged: by days past the due date, as of a date. Pure; shared by `sales` and `purchases`.

/** The age of what is owed, by due date, as of a date: not yet due, then days past due. */
export const AGING_BUCKETS = ['current', 'd30', 'd60', 'd90', 'over90'] as const
export type AgingBucket = typeof AGING_BUCKETS[number]
export const AGING_LABELS: Record<AgingBucket, string> = { current: 'Belum jatuh tempo', d30: '1–30 hari', d60: '31–60 hari', d90: '61–90 hari', over90: 'Lebih dari 90 hari' }

/** The bucket of an amount due on `dueDate`, seen from `asOf`. Due today is not yet late. */
export function agingBucket(dueDate: string, asOf: string): AgingBucket {
  const late = Math.round((Date.parse(`${asOf}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000)
  return late <= 0 ? 'current' : late <= 30 ? 'd30' : late <= 60 ? 'd60' : late <= 90 ? 'd90' : 'over90'
}

export type AgingAmounts = Record<AgingBucket | 'credit', number>
