// The ledger entries of a payment received: the deposit account is debited with the whole amount and the customer's
// receivable credited with it, whether the amount is allocated to invoices or left as credit (allocation changes
// the invoices' balances, not the ledger). Pure.
import type { PostEntry } from '@/features/ledger/posting'

export function paymentEntries({ number, contactId, amount, depositAccountId, receivableAccountId }: {
  number: string
  contactId: number
  amount: number
  depositAccountId: number
  receivableAccountId: number
}): PostEntry[] {
  return [
    { accountId: depositAccountId, debit: amount, credit: 0, memo: `Pembayaran ${number}` },
    { accountId: receivableAccountId, debit: 0, credit: amount, contactId, memo: `Pembayaran ${number}` },
  ]
}
