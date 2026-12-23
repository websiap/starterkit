/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { request } from '@/ui/shared'
import { rupiah, type Invoice, type PayMethod, type ReceiptSummary } from '../contract'
import { Field, MethodSelect } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { PaidDialog } from './receipts'

export type PayTarget = { studentId: number; studentName: string; parentName: string; /** Only this one is ticked at first; without it, all open ones. */ invoiceId?: number }

/** Pays one or several open invoices of a student, each in full or in part. One payment is one receipt. */
export function PaySheet({ studentId, studentName, parentName, invoiceId, onClose }: PayTarget & { onClose: () => void }) {
  const defaults = useDefaults()
  const query = useQuery<{ items: Invoice[] }>({ queryKey: [`/api/bimbel/students/${studentId}/invoices`], gcTime: 0 })
  const open = query.data?.items ?? []
  const [amounts, setAmounts] = useState<Record<number, number | null>>({})
  const [picked, setPicked] = useState<Record<number, boolean>>({})
  const [payer, setPayer] = useState(parentName)
  const [paidOn, setPaidOn] = useState('')
  const [method, setMethod] = useState<PayMethod>('tunai')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null)

  const isPicked = (invoice: Invoice) => picked[invoice.id] ?? (invoiceId === undefined || invoice.id === invoiceId)
  const amountOf = (invoice: Invoice) => amounts[invoice.id] === undefined ? invoice.owed : amounts[invoice.id]!
  const chosen = open.filter(isPicked).map(invoice => ({ invoice, amount: amountOf(invoice) }))
  const invalid = chosen.some(({ invoice, amount }) => !amount || amount > invoice.owed)
  const total = chosen.reduce((sum, { amount }) => sum + (amount ?? 0), 0)
  const date = paidOn || defaults?.today || ''

  async function submit() {
    if (!chosen.length) return void toast.error('Pilih minimal satu tagihan.')
    if (invalid) return void toast.error('Nominal harus antara Rp 1 dan sisa tagihan.')
    setBusy(true)
    try {
      setReceipt(await request<ReceiptSummary>(`/api/bimbel/students/${studentId}/pay`, 'POST', {
        payerName: payer, paidOn: date, method, invoices: chosen.map(({ invoice, amount }) => ({ invoiceId: invoice.id, amount })),
      }))
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan pembayaran.') }
    finally { setBusy(false) }
  }

  if (receipt) return <PaidDialog receiptId={receipt.id} onClose={onClose} />

  function note(invoice: Invoice) {
    const amount = amountOf(invoice)
    if (!amount) return 'Isi nominalnya.'
    if (amount > invoice.owed) return `Melebihi sisa ${rupiah(invoice.owed)}.`
    return amount < invoice.owed ? `Sisa ${rupiah(invoice.owed - amount)} tetap tertagih.` : 'Lunas.'
  }

  return (
    <FormSheet open onOpenChange={(next) => { if (!next) onClose() }} title={`Bayar tagihan ${studentName}`} description="Semua yang dicentang masuk satu kwitansi. Isi nominal lebih kecil untuk membayar sebagian."
      dirty={Object.keys(amounts).length > 0 || Object.keys(picked).length > 0} busy={busy} onSubmit={() => void submit()} submitLabel={`Simpan${total ? ` ${rupiah(total)}` : ''}`}>
      <div className="grid gap-4">
        {query.isLoading ? <p className="text-sm text-muted-foreground">Memuat tagihan…</p> : query.error ? <p className="text-sm text-destructive">{query.error.message}</p> : open.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Tidak ada tagihan yang belum lunas.</p> : (
          <ul className="divide-y rounded-md border">
            {open.map(invoice => (
              <li key={invoice.id} className="grid gap-2 px-3 py-3">
                <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={isPicked(invoice)} onCheckedChange={(value) => setPicked({ ...picked, [invoice.id]: value === true })} />
                  <span className="min-w-0 flex-1">{invoice.lines.map((line, i) => <span key={i} className="block font-medium">{line.description}</span>)}
                    <span className={defaults && invoice.dueOn < defaults.today ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>jatuh tempo {fullDate(invoice.dueOn)}</span></span>
                  <span className="text-right whitespace-nowrap tabular-nums">{rupiah(invoice.owed)}{invoice.paid > 0 && <span className="block text-xs text-muted-foreground">dari {rupiah(invoice.total)}</span>}</span>
                </label>
                {isPicked(invoice) && (
                  <Field className="pl-7" label="Dibayar" htmlFor={`pay-${invoice.id}`} hint={note(invoice)}>
                    <NumberInput id={`pay-${invoice.id}`} prefix="Rp" value={amountOf(invoice)} min={1} max={invoice.owed} onChange={(value) => setAmounts(current => ({ ...current, [invoice.id]: value }))} />
                  </Field>
                )}
              </li>
            ))}
            <li className="flex justify-between px-3 py-3 text-sm font-medium"><span>Total diterima</span><span className="tabular-nums">{rupiah(total)}</span></li>
          </ul>
        )}
        <Field label="Nama pembayar" htmlFor="pay-payer"><Input id="pay-payer" value={payer} maxLength={100} onChange={e => setPayer(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tanggal bayar" htmlFor="pay-date"><Input id="pay-date" type="date" value={date} max={defaults?.today} onChange={e => setPaidOn(e.target.value)} required /></Field>
          <Field label="Cara bayar" htmlFor="pay-method"><MethodSelect id="pay-method" value={method} onChange={setMethod} /></Field>
        </div>
      </div>
    </FormSheet>
  )
}
