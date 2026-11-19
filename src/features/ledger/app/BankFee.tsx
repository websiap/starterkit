/** @jsxImportSource react */
// The optional bank fee of a payment form (payments received and made): folded under the amount until asked for, an
// amount and an expense account (the template's Beban Administrasi Bank suggested). The server checks it again.
import { useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { NumberInput } from '@/ui/NumberInput'
import { accountType } from '../account-types'
import { BANK_FEE_CODE, type Account } from '../contract'
import { accountOption } from './account-picker'
import { Field } from './ui'

type Stored = { fee: number; fee_account_id: number | null; fee_account_name: string | null }

const storedOption = (id: number, name: string): ComboboxOption => { const [code = '', ...rest] = name.split(' '); return { value: String(id), label: rest.join(' '), hint: code } }
const feeAccounts = (accounts: readonly Account[]) => accounts.filter((account) => account.active && account.children === 0 && accountType(account.type)?.root === 'expense')
  .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))

/** The fee's state: `fee` 0 and the account null while folded. `input` is what the payment sends; `key` goes into the form's dirty snapshot. */
export function useBankFee(stored: Stored | undefined, accounts: readonly Account[]) {
  const [open, setOpen] = useState(!!stored && stored.fee > 0)
  const [fee, setFee] = useState<number | null>(stored && stored.fee > 0 ? stored.fee : null)
  const [chosen, setChosen] = useState<ComboboxOption | null>(stored?.fee_account_id && stored.fee_account_name ? storedOption(stored.fee_account_id, stored.fee_account_name) : null)
  const suggested = feeAccounts(accounts).find((account) => account.code === BANK_FEE_CODE)
  const account = chosen ?? (suggested ? accountOption(suggested) : null)
  const amount = open ? (fee ?? 0) : 0
  return {
    open, fee, account, amount, accounts,
    setOpen, setFee, setAccount: setChosen,
    input: { fee: amount, feeAccountId: amount > 0 && account ? Number(account.value) : null },
    key: amount > 0 ? `${amount}:${account?.value ?? ''}` : '',
    reset: () => { setOpen(false); setFee(null) },
  }
}

export type BankFee = ReturnType<typeof useBankFee>

/**
 * The fee fields, a whole row of the form's grid. `side` says how the fee changes what reaches the account: received
 * money arrives less the fee, paid money leaves with the fee added; `total` is the payment's amount.
 */
export function BankFeeFields({ state, side, total, decimals, format, errors, onEdit }: {
  state: BankFee
  side: 'in' | 'out'
  total: number
  decimals: number
  format: (value: number) => string
  errors: { fee?: string; feeAccountId?: string }
  onEdit: () => void
}) {
  if (!state.open) return <div className="sm:col-span-2 lg:col-span-4 -mt-2">
    <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => { state.setOpen(true); onEdit() }}><Plus />Biaya bank</Button>
  </div>
  const search = async (q: string) => {
    const words = q.trim().toLowerCase()
    return feeAccounts(state.accounts).filter((account) => !words || `${account.code} ${account.name}`.toLowerCase().includes(words)).map(accountOption)
  }
  const reaches = side === 'in' ? total - state.amount : total + state.amount
  return <div className="grid gap-4 rounded-lg border border-dashed p-3 sm:col-span-2 sm:grid-cols-2 lg:col-span-4 lg:grid-cols-4">
    <Field id="payment-fee" label="Biaya bank" error={errors.fee} hint={side === 'in' ? 'Potongan bank dari uang yang masuk.' : 'Biaya transfer yang ditanggung bisnis.'}>
      <NumberInput id="payment-fee" value={state.fee} decimals={decimals} min={0} aria-invalid={!!errors.fee} onChange={(value) => { state.setFee(value); onEdit() }} />
    </Field>
    <div className="sm:col-span-1 lg:col-span-2">
      <Field id="payment-fee-account" label="Akun biaya" error={errors.feeAccountId}>
        <Combobox id="payment-fee-account" value={state.account} onChange={(option) => { state.setAccount(option); onEdit() }} search={search} placeholder="Pilih akun beban" invalid={!!errors.feeAccountId} />
      </Field>
    </div>
    <div className="flex items-end justify-between gap-2 sm:col-span-2 lg:col-span-1">
      <p className="text-sm"><span className="block text-xs text-muted-foreground">{side === 'in' ? 'Masuk ke rekening' : 'Keluar dari rekening'}</span><span className="font-medium tabular-nums">{format(reaches)}</span></p>
      <Button type="button" variant="ghost" size="icon" aria-label="Hapus biaya bank" onClick={() => { state.reset(); onEdit() }}><X /></Button>
    </div>
  </div>
}
