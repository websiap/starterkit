import type { GobizTransaction } from './client'

/** A payment may be timestamped slightly before its invoice (clock skew between GoBiz and the bridge). */
export const TX_TIME_TOLERANCE_MS = 120_000

type Pending = { id: string; total: number; created_at: number }

/**
 * Pairs pending invoices of one outlet with incoming transactions. A transaction matches when it is not
 * a refund, its amount equals the invoice total exactly, it is no earlier than the invoice minus the
 * tolerance, and it was not used before. Oldest invoice first; each transaction pays one invoice.
 */
export function matchPayments(pending: Pending[], transactions: GobizTransaction[], used: Set<string>) {
  const taken = new Set(used)
  const matches: { invoiceId: string; tx: GobizTransaction }[] = []
  for (const invoice of [...pending].sort((a, b) => a.created_at - b.created_at)) {
    const tx = transactions.find(tx => !taken.has(tx.id) && tx.status !== 'REFUND' && tx.status !== 'PARTIAL_REFUND'
      && tx.amount === invoice.total && tx.time >= invoice.created_at - TX_TIME_TOLERANCE_MS)
    if (!tx) continue
    taken.add(tx.id)
    matches.push({ invoiceId: invoice.id, tx })
  }
  return matches
}
