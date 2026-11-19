// The ledger entries of a payment made: the vendor's payable is debited with the whole amount and the cash or bank
// account credited with it, whether the amount is allocated to bills or left as credit (allocation changes the bills'
// balances, not the ledger). Pure.
import type { PostEntry } from '@/features/ledger/posting'

export function paymentEntries({ number, contactId, amount, paymentAccountId, payableAccountId }: {
  number: string
  contactId: number
  amount: number
  paymentAccountId: number
  payableAccountId: number
}): PostEntry[] {
  return [
    { accountId: payableAccountId, debit: amount, credit: 0, contactId, memo: `Pembayaran ${number}` },
    { accountId: paymentAccountId, debit: 0, credit: amount, memo: `Pembayaran ${number}` },
  ]
}
