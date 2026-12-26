/** @jsxImportSource react */
import { useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { request } from '@/ui/shared'
import { PAYMENT_METHODS, type Bill, type PaymentMethod } from '../../contract'
import { rupiah } from '../format'
import MoneyInput from '../MoneyInput'
import { useOperationKeys } from '../operationKey'
import { OpenShiftDialog, useCurrentShift } from '../shift/ShiftDialogs'

export const METHOD_LABELS: Record<PaymentMethod, string> = { CASH: 'Tunai', QRIS: 'QRIS', TRANSFER: 'Transfer', DEBIT: 'Debit', CREDIT: 'Kredit', OTHER: 'Lainnya' }
type Row = { id: number; method: PaymentMethod; amount: string; reference: string }
const whole = (text: string) => /^\d{1,11}$/.test(text.trim()) ? Number(text.trim()) : null

/**
 * Settles a bill with one or more methods (through `/pay`: an unsent bill becomes prepaid and is sent to the kitchen with it). The total shown is the one the screen knows; the server computes its own and
 * answers 409 with the right total if lines changed. A retried payment keeps its operation key, so it is never recorded twice.
 * Methods only record payments: non-cash payments are confirmed by the cashier outside this system.
 */
export default function PaymentDialog(props: { outletId: number; bill: Bill; onDone: () => void; onClose: () => void }) {
  const shift = useCurrentShift(props.outletId)
  if (shift.isPending) return null
  // Settling needs the cashier's open shift (SPEC "Cashier shifts"): ask for it first, then go on to the payment.
  if (!shift.data?.recap) return <OpenShiftDialog outletId={props.outletId} reason="Buka shift dulu untuk menerima pembayaran. Masukkan uang modal di laci kasir (boleh nol)." onDone={() => void shift.refetch()} onClose={props.onClose} />
  return <Payment {...props} />
}

function Payment({ outletId, bill, onDone, onClose }: { outletId: number; bill: Bill; onDone: () => void; onClose: () => void }) {
  const keys = useOperationKeys()
  const next = useRef(2)
  const total = bill.total
  const [rows, setRows] = useState<Row[]>(total ? [{ id: 1, method: 'CASH', amount: String(total), reference: '' }] : [])
  const [tendered, setTendered] = useState('')
  const edit = (id: number, patch: Partial<Row>) => setRows((r) => r.map((x) => x.id === id ? { ...x, ...patch } : x))
  const amounts = rows.map((r) => whole(r.amount))
  const allocated = amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0)
  const cash = rows.filter((r) => r.method === 'CASH').reduce((sum, r) => sum + (whole(r.amount) ?? 0), 0)
  const given = tendered.trim() === '' ? cash : whole(tendered)
  const valid = amounts.every((a) => a !== null && a > 0) && allocated === total && (cash === 0 || (given !== null && given >= cash))
  return <FormDialog title={`Bayar ${bill.number}`} description={total ? `Total ${rupiah(total)}. Jumlah semua metode harus pas.` : 'Total Rp 0: tidak perlu pembayaran.'} submit={total ? 'Catat pembayaran' : 'Selesaikan pesanan'} busyLabel="Mencatat…" canSubmit={valid} onClose={onClose}
    onSubmit={async () => {
      const payment = {
        payments: rows.map((r) => ({ method: r.method, amount: whole(r.amount), ...(r.reference.trim() ? { reference: r.reference.trim() } : {}) })),
        ...(cash && tendered.trim() !== '' ? { cashTendered: given } : {}),
      }
      await request(`/api/resto/outlets/${outletId}/bills/${bill.id}/pay`, 'POST', { key: keys.for(payment), ...payment })
      toast.success(`Pesanan ${bill.number} lunas.`)
      onDone()
    }}>
    {/* On phones the fields scroll between the title and the buttons, however many methods and with the keyboard open. */}
    <div className="grid gap-4 max-sm:-mx-1 max-sm:max-h-[calc(100dvh-18rem)] max-sm:overflow-y-auto max-sm:px-1">
    <div className="space-y-3">
      {rows.map((r, n) => <div key={r.id} className="grid grid-cols-[8rem_1fr_auto] items-start gap-2">
        <div className="space-y-1"><Label htmlFor={`pm-${r.id}`}>Metode</Label>
          <Select value={r.method} onValueChange={(v) => edit(r.id, { method: v as PaymentMethod })}>
            <SelectTrigger id={`pm-${r.id}`} className="w-full data-[size=default]:h-10"><SelectValue /></SelectTrigger>
            <SelectContent>{PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{METHOD_LABELS[m]}</SelectItem>)}</SelectContent>
          </Select></div>
        <div className="space-y-1"><Label htmlFor={`pa-${r.id}`}>Jumlah</Label><MoneyInput id={`pa-${r.id}`} className="h-10" value={r.amount} onValueChange={(amount) => edit(r.id, { amount })} /></div>
        <Button type="button" variant="ghost" size="icon" className="mt-[1.125rem] size-10" aria-label={`Hapus alokasi ${n + 1}`} onClick={() => setRows((x) => x.filter((y) => y.id !== r.id))}><X /></Button>
        {r.method !== 'CASH' && <div className="col-span-3 space-y-1"><Label htmlFor={`pr-${r.id}`}>Referensi (opsional)</Label><Input id={`pr-${r.id}`} maxLength={100} value={r.reference} onChange={(e) => edit(r.id, { reference: e.target.value })} autoComplete="off" /></div>}
      </div>)}
      {total > 0 && rows.length < 10 && <Button type="button" variant="outline" onClick={() => setRows((r) => [...r, { id: next.current++, method: 'QRIS', amount: String(Math.max(total - allocated, 0)), reference: '' }])}><Plus />Tambah metode</Button>}
    </div>
    {cash > 0 && <div className="space-y-1"><Label htmlFor="pay-tendered">Uang tunai diterima (opsional)</Label><MoneyInput id="pay-tendered" value={tendered} placeholder={String(cash)} onValueChange={setTendered} />
      {given !== null && given >= cash && <p className="text-sm text-muted-foreground">Kembalian {rupiah(given - cash)}. Kembalian bukan pendapatan.</p>}</div>}
    <p className={`text-sm ${allocated === total ? 'text-muted-foreground' : 'text-destructive'}`} role="status">{allocated === total ? 'Jumlah pas.' : allocated < total ? `Kurang ${rupiah(total - allocated)}.` : `Lebih ${rupiah(allocated - total)}.`}</p>
    </div>
  </FormDialog>
}
