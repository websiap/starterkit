// The ledger entries of a cash or bank transaction: two lines for the whole amount. Money coming in debits the cash or
// bank account; money going out credits it; a transfer debits where it arrives and credits where it leaves. Pure.
import type { PostEntry } from '@/features/ledger/posting'
import { isIncoming, KIND_LABELS, type TransactionKind } from './contract'

export function transactionEntries({ kind, number, accountId, counterAccountId, amount, memo }: {
  kind: TransactionKind
  number: string
  accountId: number
  counterAccountId: number
  amount: number
  memo: string
}): PostEntry[] {
  const text = memo || `${KIND_LABELS[kind]} ${number}`
  // Entry 0 is always `accountId`, entry 1 the counter account, so a refusal from posting names the right field.
  return isIncoming(kind)
    ? [{ accountId, debit: amount, credit: 0, memo: text }, { accountId: counterAccountId, debit: 0, credit: amount, memo: text }]
    : [{ accountId, debit: 0, credit: amount, memo: text }, { accountId: counterAccountId, debit: amount, credit: 0, memo: text }]
}
