// The ledger entries of a payment received: the customer's receivable is credited with the whole amount, whether it is
// allocated to invoices or left as credit (allocation changes the invoices' balances, not the ledger). The deposit
// account is debited with what arrived: the amount less the bank's fee, which goes to the fee account. Pure.
import type { PostEntry } from '@/features/ledger/posting'

/** Entry 0 is always the deposit account, entry 1 the receivable, entry 2 (only with a fee) the fee account. */
export function paymentEntries({ number, contactId, amount, fee = 0, feeAccountId = null, depositAccountId, receivableAccountId }: {
  number: string
  contactId: number
  amount: number
  fee?: number
  feeAccountId?: number | null
  depositAccountId: number
  receivableAccountId: number
}): PostEntry[] {
  const memo = `Pembayaran ${number}`
  return [
    { accountId: depositAccountId, debit: amount - fee, credit: 0, memo },
    { accountId: receivableAccountId, debit: 0, credit: amount, contactId, memo },
    ...(fee > 0 && feeAccountId !== null ? [{ accountId: feeAccountId, debit: fee, credit: 0, memo: `Biaya bank ${number}` }] : []),
  ]
}
