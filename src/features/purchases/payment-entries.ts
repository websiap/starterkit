// The ledger entries of a payment made: the vendor's payable is debited with the whole amount, whether it is allocated
// to bills or left as credit (allocation changes the bills' balances, not the ledger). The cash or bank account is
// credited with what left it: the amount plus the bank's fee, which goes to the fee account. Pure.
import type { PostEntry } from '@/features/ledger/posting'

/** Entry 0 is always the payable, entry 1 the payment account, entry 2 (only with a fee) the fee account. */
export function paymentEntries({ number, contactId, amount, fee = 0, feeAccountId = null, paymentAccountId, payableAccountId }: {
  number: string
  contactId: number
  amount: number
  fee?: number
  feeAccountId?: number | null
  paymentAccountId: number
  payableAccountId: number
}): PostEntry[] {
  const memo = `Pembayaran ${number}`
  return [
    { accountId: payableAccountId, debit: amount, credit: 0, contactId, memo },
    { accountId: paymentAccountId, debit: 0, credit: amount + fee, memo },
    ...(fee > 0 && feeAccountId !== null ? [{ accountId: feeAccountId, debit: fee, credit: 0, memo: `Biaya bank ${number}` }] : []),
  ]
}
