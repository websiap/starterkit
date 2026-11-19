/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Input } from '@/ui/components/input'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { RequestError, request } from '@/ui/shared'
import { accountOption } from '@/features/ledger/app/account-picker'
import { accountType } from '@/features/ledger/account-types'
import { Field, useBooksState, useMoney } from '@/features/ledger/app/ui'
import type { Account } from '@/features/ledger/contract'
import type { Invoice } from '../contract'

/** "Hapus piutang": writes part of an invoice's balance off as a bad debt, to an expense account (by default the one chosen in the sales settings). */
export function WriteOffSheet({ invoice, open, onClose }: { invoice: Invoice; open: boolean; onClose: () => void }) {
  const { decimals, format } = useMoney()
  const { data: books } = useBooksState()
  const accounts = useQuery<{ items: Account[] }>({ queryKey: ['/api/ledger/accounts'], enabled: open }).data?.items ?? []
  const expenses = accounts.filter((account) => account.active && account.children === 0 && accountType(account.type)?.root === 'expense').sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }))
  const [date, setDate] = useState('')
  const [account, setAccount] = useState<ComboboxOption | null>(null)
  const [amount, setAmount] = useState<number | null>(null)
  const [memo, setMemo] = useState('')
  const [error, setError] = useState<{ field?: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const today = books?.today ?? ''
    setDate(today < invoice.date ? invoice.date : today); setAccount(null); setAmount(invoice.balance); setMemo(''); setError(null)
  }, [open, invoice.id, invoice.version])

  async function save() {
    setBusy(true); setError(null)
    try {
      await request(`/api/invoices/${invoice.id}/write-offs`, 'POST', { date, accountId: account ? Number(account.value) : null, amount: amount ?? 0, memo })
      toast.success(`${format(amount ?? 0)} dihapus dari ${invoice.number}.`)
      onClose()
    } catch (problem) {
      setError({ field: problem instanceof RequestError ? (problem.data as { field?: string }).field : undefined, message: problem instanceof Error ? problem.message : 'Gagal menghapus piutang.' })
    } finally { setBusy(false) }
  }

  const on = (field: string) => error?.field === field ? error.message : undefined
  return <FormSheet open={open} onOpenChange={(next) => { if (!next) onClose() }} dirty={amount !== invoice.balance || memo !== '' || account !== null} busy={busy} onSubmit={() => void save()} submitLabel="Hapus piutang"
    title={`Hapus piutang ${invoice.number}`} description={`Piutang yang tidak tertagih dibebankan sebagai kerugian. Sisa tagihan: ${format(invoice.balance)}. Bisa sebagian dan bisa dibatalkan lagi.`}>
    {error && !['date', 'accountId', 'amount', 'memo'].includes(error.field ?? '') && <Alert variant="destructive"><AlertCircle /><AlertDescription>{error.message}</AlertDescription></Alert>}
    <Field id="writeoff-date" label="Tanggal" error={on('date')}>
      <Input id="writeoff-date" type="date" value={date} min={invoice.date} aria-invalid={!!on('date')} onChange={(event) => setDate(event.target.value)} />
    </Field>
    <Field id="writeoff-amount" label="Jumlah yang dihapus" error={on('amount')}>
      <NumberInput id="writeoff-amount" value={amount} decimals={decimals} min={1} max={invoice.balance} aria-invalid={!!on('amount')} onChange={setAmount} />
    </Field>
    <Field id="writeoff-account" label="Dibebankan ke" error={on('accountId')} hint="Kosongkan untuk akun bawaan di Pengelolaan → Penjualan.">
      <Combobox id="writeoff-account" value={account} onChange={setAccount} clearable placeholder="Akun bawaan" invalid={!!on('accountId')}
        search={async (q) => expenses.filter((candidate) => !q.trim() || `${candidate.code} ${candidate.name}`.toLowerCase().includes(q.trim().toLowerCase())).map(accountOption)} />
    </Field>
    <Field id="writeoff-memo" label="Alasan (opsional)" error={on('memo')}>
      <Input id="writeoff-memo" value={memo} maxLength={200} placeholder="Pelanggan tidak bisa dihubungi" onChange={(event) => setMemo(event.target.value)} />
    </Field>
  </FormSheet>
}
