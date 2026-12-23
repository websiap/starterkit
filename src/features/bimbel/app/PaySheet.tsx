/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { request } from '@/ui/shared'
import { receivedProblem, rupiah, type Invoice, type OpenInvoices, type PayMethod, type ReceiptSummary } from '../contract'
import { UseBalanceDialog } from './Balance'
import { Field, MethodSelect, Warn } from './fields'
import { fullDate } from './labels'
import { useDefaults } from './me'
import { PaidDialog } from './receipts'

export type PayTarget = { studentId: number; studentName: string; parentName: string; /** Only this one is ticked at first; without it, all open ones. */ invoiceId?: number; /** `Setor`: none is ticked, the money goes to the balance. */ deposit?: boolean }

/** Pays one or several open invoices of a student, each in full or in part; what is left over can go to the balance. One payment is one receipt. */
export function PaySheet({ studentId, studentName, parentName, invoiceId, deposit = false, onClose }: PayTarget & { onClose: () => void }) {
  const defaults = useDefaults()
  const query = useQuery<OpenInvoices>({ queryKey: [`/api/bimbel/students/${studentId}/invoices`], gcTime: 0 })
  const open = query.data?.items ?? [], balance = query.data?.balance ?? 0
  const [amounts, setAmounts] = useState<Record<number, number | null>>({})
  const [picked, setPicked] = useState<Record<number, boolean>>({})
  /** Undefined until it is typed: then it follows the invoices. */
  const [receivedInput, setReceived] = useState<number | null | undefined>(undefined)
  const [keep, setKeep] = useState<boolean | null>(null)
  const [using, setUsing] = useState(false)
  const [payer, setPayer] = useState(parentName)
  const [paidOn, setPaidOn] = useState('')
  const [method, setMethod] = useState<PayMethod>('tunai')
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState<ReceiptSummary | null>(null)

  const isPicked = (invoice: Invoice) => picked[invoice.id] ?? (!deposit && (invoiceId === undefined || invoice.id === invoiceId))
  const amountOf = (invoice: Invoice) => amounts[invoice.id] === undefined ? invoice.owed : amounts[invoice.id]!
  const chosen = open.filter(isPicked).map(invoice => ({ invoice, amount: amountOf(invoice) }))
  const invalid = chosen.some(({ invoice, amount }) => !amount || amount > invoice.owed)
  const total = chosen.reduce((sum, { amount }) => sum + (amount ?? 0), 0)
  const received = (receivedInput === undefined ? total : receivedInput) ?? 0
  const toBalance = keep ?? (deposit || (!!query.data && open.length === 0))
  const excess = Math.max(0, received - total)
  const date = paidOn || defaults?.today || ''
  const waits = method === 'transfer' && !!defaults?.verifyTransfers

  async function submit() {
    if (invalid) return void toast.error('Nominal harus antara Rp 1 dan sisa tagihan.')
    if (!chosen.length && !(received && toBalance)) return void toast.error('Pilih minimal satu tagihan, atau simpan uangnya ke saldo.')
    const problem = receivedProblem(total, received, toBalance)
    if (problem) return void toast.error(problem)
    setBusy(true)
    try {
      setReceipt(await request<ReceiptSummary>(`/api/bimbel/students/${studentId}/pay`, 'POST', {
        payerName: payer, paidOn: date, method, invoices: chosen.map(({ invoice, amount }) => ({ invoiceId: invoice.id, amount })), received, toBalance,
      }))
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan pembayaran.') }
    finally { setBusy(false) }
  }

  if (receipt) return <PaidDialog payment={receipt} onClose={onClose} />
  if (using) return <UseBalanceDialog student={{ id: studentId, name: studentName }} onClose={onClose} />

  function note(invoice: Invoice) {
    const amount = amountOf(invoice)
    if (!amount) return 'Isi nominalnya.'
    if (amount > invoice.owed) return `Melebihi sisa ${rupiah(invoice.owed)}.`
    return amount < invoice.owed ? `Sisa ${rupiah(invoice.owed - amount)} tetap tertagih.` : 'Lunas.'
  }

  return (
    <FormSheet open onOpenChange={(next) => { if (!next) onClose() }} title={deposit ? `Setor saldo ${studentName}` : `Bayar tagihan ${studentName}`} description="Semua yang dicentang masuk satu kwitansi. Isi nominal lebih kecil untuk membayar sebagian."
      dirty={Object.keys(amounts).length > 0 || Object.keys(picked).length > 0 || receivedInput !== undefined} busy={busy} onSubmit={() => void submit()} submitLabel={`Simpan${received ? ` ${rupiah(received)}` : ''}`}>
      <div className="grid gap-4">
        {query.data?.waiting.map((transfer, i) => <Warn key={i}>Transfer {rupiah(transfer.amount)} dari {transfer.payerName} masih menunggu verifikasi. Periksa dulu supaya tidak tercatat dua kali.</Warn>)}
        {balance > 0 && open.length > 0 && !deposit && <div className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm"><span>Ada saldo {rupiah(balance)} yang bisa dipakai.</span><Button type="button" size="sm" variant="outline" onClick={() => setUsing(true)}>Pakai saldo</Button></div>}
        {query.isLoading ? <p className="text-sm text-muted-foreground">Memuat tagihan…</p> : query.error ? <p className="text-sm text-destructive">{query.error.message}</p> : open.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Tidak ada tagihan yang belum lunas. Uangnya disimpan sebagai saldo.</p> : (
          <ul className="divide-y rounded-md border">
            {open.map(invoice => (
              <li key={invoice.id} className="grid gap-2 px-3 py-3">
                <label className="flex items-start gap-3 text-sm"><Checkbox className="mt-0.5" checked={isPicked(invoice)} onCheckedChange={(value) => setPicked({ ...picked, [invoice.id]: value === true })} />
                  <span className="min-w-0 flex-1">{invoice.lines.map((line, i) => <span key={i} className="block font-medium">{line.description}</span>)}
                    <span className={defaults && invoice.dueOn < defaults.today ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>jatuh tempo {fullDate(invoice.dueOn)}{invoice.waiting && ' · transfer menunggu'}</span></span>
                  <span className="text-right whitespace-nowrap tabular-nums">{rupiah(invoice.owed)}{invoice.owed < invoice.total && <span className="block text-xs text-muted-foreground">dari {rupiah(invoice.total)}</span>}</span>
                </label>
                {isPicked(invoice) && (
                  <Field className="pl-7" label="Dibayar" htmlFor={`pay-${invoice.id}`} hint={note(invoice)}>
                    <NumberInput id={`pay-${invoice.id}`} prefix="Rp" value={amountOf(invoice)} min={1} max={invoice.owed} onChange={(value) => setAmounts(current => ({ ...current, [invoice.id]: value }))} />
                  </Field>
                )}
              </li>
            ))}
            <li className="flex justify-between px-3 py-3 text-sm font-medium"><span>Untuk tagihan</span><span className="tabular-nums">{rupiah(total)}</span></li>
          </ul>
        )}
        {query.data && <Field label="Uang diterima" htmlFor="pay-received" hint={received < total ? receivedProblem(total, received, toBalance) : undefined}>
          <NumberInput id="pay-received" prefix="Rp" value={receivedInput === undefined ? total || null : receivedInput} min={1} onChange={setReceived} />
        </Field>}
        {excess > 0 && (
          <label className="flex items-start gap-2 text-sm"><Checkbox className="mt-0.5" checked={toBalance} onCheckedChange={(value) => setKeep(value === true)} />
            <span>Simpan kelebihan ke saldo<span className="block text-xs text-muted-foreground">{rupiah(excess)} masuk saldo {studentName} dan dipakai untuk tagihan berikutnya.</span></span></label>
        )}
        <Field label="Nama pembayar" htmlFor="pay-payer"><Input id="pay-payer" value={payer} maxLength={100} onChange={e => setPayer(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tanggal bayar" htmlFor="pay-date"><Input id="pay-date" type="date" value={date} max={defaults?.today} onChange={e => setPaidOn(e.target.value)} required /></Field>
          <Field label="Cara bayar" htmlFor="pay-method"><MethodSelect id="pay-method" value={method} onChange={setMethod} /></Field>
        </div>
        {waits && <p className="text-xs text-muted-foreground">Transfer menunggu verifikasi dulu. Kwitansi terbit, tagihan lunas, dan kas tercatat setelah diverifikasi.</p>}
      </div>
    </FormSheet>
  )
}
