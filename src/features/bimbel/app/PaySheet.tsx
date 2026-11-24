/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Button } from '@/ui/components/button'
import { FormSheet } from '@/ui/FormSheet'
import { NumberInput } from '@/ui/NumberInput'
import { request } from '@/ui/shared'
import { MONTH_NAMES, rupiah, type Bill, type ReceiptSummary } from '../contract'
import { Field } from './fields'
import { useDefaults } from './me'

type Props = { studentId: number; studentName: string; parentName: string; billId?: number; onClose: () => void }

/** Pays one or several open months of a student, each in full or as an installment. One receipt per month paid. */
export function PaySheet({ studentId, studentName, parentName, billId, onClose }: Props) {
  const defaults = useDefaults()
  const query = useQuery<{ items: Bill[] }>({ queryKey: [`/api/bimbel/students/${studentId}/bills`], gcTime: 0 })
  const open = query.data?.items ?? []
  const [amounts, setAmounts] = useState<Record<number, number | null>>({})
  const [picked, setPicked] = useState<Record<number, boolean>>({})
  const [payer, setPayer] = useState(parentName)
  const [paidOn, setPaidOn] = useState('')
  const [method, setMethod] = useState<'tunai' | 'transfer'>('tunai')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<ReceiptSummary[] | null>(null)

  const isPicked = (bill: Bill) => picked[bill.id] ?? (billId !== undefined ? bill.id === billId : false)
  const amountOf = (bill: Bill) => amounts[bill.id] === undefined ? bill.left : amounts[bill.id]
  const lines = open.filter(isPicked).map(bill => ({ bill, amount: amountOf(bill) }))
  const invalid = lines.some(({ bill, amount }) => !amount || amount < 1 || amount > bill.left)
  const total = lines.reduce((sum, line) => sum + (line.amount ?? 0), 0)
  const date = paidOn || defaults?.today || ''

  async function submit() {
    setBusy(true)
    try {
      const result = await request<{ receipts: ReceiptSummary[] }>(`/api/bimbel/students/${studentId}/pay`, 'POST', {
        payerName: payer, paidOn: date, method, lines: lines.map(({ bill, amount }) => ({ billId: bill.id, amount })),
      })
      toast.success(`${result.receipts.length} kwitansi dibuat.`)
      setDone(result.receipts)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan pembayaran.') }
    finally { setBusy(false) }
  }

  if (done) {
    return (
      <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Pembayaran tercatat</DialogTitle><DialogDescription>{studentName} · {rupiah(done.reduce((sum, receipt) => sum + receipt.amount, 0))}</DialogDescription></DialogHeader>
          <ul className="divide-y rounded-md border text-sm">
            {done.map(receipt => (
              <li key={receipt.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div><div className="font-medium">{receipt.number}</div><div className="text-xs text-muted-foreground">{rupiah(receipt.amount)}</div></div>
                <Button asChild size="sm" variant="outline"><Link to={`/app/spp/kwitansi/${receipt.id}`}>Lihat &amp; cetak</Link></Button>
              </li>
            ))}
          </ul>
          <DialogFooter><Button onClick={onClose}>Selesai</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <FormSheet open onOpenChange={(next) => { if (!next) onClose() }} title={`Bayar SPP ${studentName}`} description="Centang bulan yang dibayar. Nominal bisa dikurangi untuk cicilan; sisanya tetap tertagih."
      dirty={lines.length > 0} busy={busy} onSubmit={() => { if (lines.length && !invalid) void submit() }} submitLabel={`Simpan pembayaran${total ? ` ${rupiah(total)}` : ''}`}>
      <div className="grid gap-4">
        {query.isLoading ? <p className="text-sm text-muted-foreground">Memuat tagihan…</p> : open.length === 0 ? <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">Tidak ada tagihan yang belum lunas.</p> : (
          <ul className="divide-y rounded-md border">
            {open.map(bill => (
              <li key={bill.id} className="grid gap-2 px-3 py-3">
                <label className="flex items-center gap-3 text-sm"><Checkbox checked={isPicked(bill)} onCheckedChange={(value) => setPicked({ ...picked, [bill.id]: value === true })} />
                  <span className="flex-1 font-medium">{MONTH_NAMES[bill.month]} {bill.year}</span>
                  <span className="text-xs text-muted-foreground">{bill.paid > 0 ? `sisa ${rupiah(bill.left)} dari ${rupiah(bill.amount)}` : rupiah(bill.amount)}</span>
                </label>
                {isPicked(bill) && (
                  <Field label="Nominal dibayar" htmlFor={`pay-${bill.id}`} hint={amountOf(bill) !== null && amountOf(bill)! < bill.left && amountOf(bill)! > 0 ? `Cicilan: sisa ${rupiah(bill.left - amountOf(bill)!)} masih tertagih.` : undefined}>
                    <NumberInput id={`pay-${bill.id}`} prefix="Rp" value={amountOf(bill) ?? null} min={1} max={bill.left} onChange={(value) => setAmounts({ ...amounts, [bill.id]: value })} />
                  </Field>
                )}
              </li>
            ))}
          </ul>
        )}
        <Field label="Dibayar oleh" htmlFor="pay-payer"><Input id="pay-payer" value={payer} maxLength={100} onChange={e => setPayer(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Tanggal bayar" htmlFor="pay-date"><Input id="pay-date" type="date" value={date} max={defaults?.today} onChange={e => setPaidOn(e.target.value)} /></Field>
          <Field label="Cara bayar" htmlFor="pay-method">
            <Select value={method} onValueChange={(value) => setMethod(value as 'tunai' | 'transfer')}>
              <SelectTrigger id="pay-method" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="tunai">Tunai</SelectItem><SelectItem value="transfer">Transfer</SelectItem></SelectContent>
            </Select>
          </Field>
        </div>
      </div>
    </FormSheet>
  )
}
