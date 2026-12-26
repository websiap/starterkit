/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import { PAYMENT_METHODS, type Bill, type PaymentMethod } from '../../contract'
import { rupiah } from '../format'
import MoneyInput from '../MoneyInput'
import { useOperationKeys } from '../operationKey'
import { OpenShiftDialog, useCurrentShift, whole } from '../shift/ShiftDialogs'
import PaymentDialog, { METHOD_LABELS } from './PaymentDialog'
import { ReceiptSheet } from './ReceiptPage'

/** Cash amounts a customer is likely to hand over: the exact total, then the next round banknote amounts above it. */
export function quickCash(total: number): number[] {
  const out = new Set<number>([total])
  for (const step of [5_000, 10_000, 20_000, 50_000, 100_000]) out.add(Math.ceil(total / step) * step)
  return [...out].filter((n) => n >= total).sort((a, b) => a - b).slice(0, 5)
}

type Done = { bill: Bill; change: number | null }

/**
 * Bayar from the cashier screen: one method by tile, cash with quick amounts and a large change figure, or "Bagi metode"
 * for several allocations. Sends to `/pay`, which also makes an unsent bill prepaid and sends it to the kitchen. A
 * retried payment keeps its operation key. Needs the cashier's open shift: asks to open one first.
 */
export default function PayDialog({ outletId, bill, onNext, onClose }: { outletId: number; bill: Bill; onNext: () => void; onClose: () => void }) {
  const shift = useCurrentShift(outletId)
  const [split, setSplit] = useState(false)
  const [done, setDone] = useState<Done | null>(null)
  if (shift.isPending) return null
  if (!shift.data?.recap) return <OpenShiftDialog outletId={outletId} reason="Buka shift dulu untuk menerima pembayaran. Masukkan uang modal di laci kasir (boleh nol)." onDone={() => void shift.refetch()} onClose={onClose} />
  if (done) return <Success outletId={outletId} done={done} onNext={onNext} />
  if (split) return <PaymentDialog outletId={outletId} bill={bill} onDone={() => setDone({ bill, change: null })} onClose={onClose} />
  return <Single outletId={outletId} bill={bill} onSplit={() => setSplit(true)} onDone={setDone} onClose={onClose} />
}

function Single({ outletId, bill, onSplit, onDone, onClose }: { outletId: number; bill: Bill; onSplit: () => void; onDone: (d: Done) => void; onClose: () => void }) {
  const keys = useOperationKeys()
  const total = bill.total
  const [method, setMethod] = useState<PaymentMethod>('CASH')
  const [given, setGiven] = useState(String(total))
  const [reference, setReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cash = whole(given)
  const valid = total === 0 || method !== 'CASH' || (cash !== null && cash >= total)
  const change = method === 'CASH' && cash !== null ? cash - total : null
  async function pay(event: FormEvent) {
    event.preventDefault()
    if (!valid || busy) return
    setBusy(true); setError('')
    try {
      const payments = total ? [{ method, amount: total, ...(method !== 'CASH' && reference.trim() ? { reference: reference.trim() } : {}) }] : []
      const payment = { payments, ...(total && method === 'CASH' && cash !== total ? { cashTendered: cash } : {}) }
      const result = await request<{ bill: Bill }>(`/api/resto/outlets/${outletId}/bills/${bill.id}/pay`, 'POST', { key: keys.for(payment), ...payment })
      onDone({ bill: result.bill, change: total && method === 'CASH' ? cash! - total : null })
    } catch (e) { setError(e instanceof Error ? e.message : 'Gagal mencatat pembayaran.'); setBusy(false) }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
    {/* The amount has the focus, so a phone's keyboard takes half the screen: scroll instead of losing the buttons. */}
    <DialogContent className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-lg">
      <form onSubmit={pay} className="grid gap-4">
        <DialogHeader><DialogTitle>Bayar {rupiah(total)}</DialogTitle><DialogDescription>{bill.number}{bill.tableLabel ? ` · Meja ${bill.tableLabel}` : ''}{bill.customerName ? ` · ${bill.customerName}` : ''}</DialogDescription></DialogHeader>
        {total > 0 && <>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Metode pembayaran">
            {PAYMENT_METHODS.map((m) => <Button key={m} type="button" role="radio" aria-checked={method === m} variant={method === m ? 'default' : 'outline'} className="h-12" onClick={() => setMethod(m)}>{METHOD_LABELS[m]}</Button>)}
          </div>
          {method === 'CASH' ? <div className="space-y-2">
            <Label htmlFor="pay-given">Uang diterima</Label>
            <MoneyInput id="pay-given" autoFocus className="h-12 text-lg" value={given} onValueChange={setGiven} onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap gap-2">{quickCash(total).map((n) => <Button key={n} type="button" variant="outline" onClick={() => setGiven(String(n))}>{n === total ? 'Uang pas' : rupiah(n)}</Button>)}</div>
            <div className="rounded-lg bg-muted p-3 text-center" role="status" aria-live="polite">
              <div className="text-sm text-muted-foreground">{change !== null && change < 0 ? 'Kurang' : 'Kembalian'}</div>
              <div className={`text-3xl font-semibold tabular-nums ${change !== null && change < 0 ? 'text-destructive' : ''}`}>{change === null ? '—' : rupiah(Math.abs(change))}</div>
            </div>
          </div> : <div className="space-y-2"><Label htmlFor="pay-ref">Referensi (opsional)</Label><Input id="pay-ref" maxLength={100} autoComplete="off" value={reference} onChange={(e) => setReference(e.target.value)} />
            <p className="text-sm text-muted-foreground">Pastikan pembayaran {METHOD_LABELS[method]} sudah berhasil sebelum dicatat.</p></div>}
        </>}
        {total === 0 && <p className="text-sm">Total Rp 0: tidak perlu pembayaran.</p>}
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter className="gap-2 sm:justify-between">
          {total > 0 ? <Button type="button" variant="ghost" disabled={busy} onClick={onSplit}>Bagi metode</Button> : <span />}
          <div className="flex gap-2"><Button type="button" variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" disabled={!valid || busy}>{busy ? 'Mencatat…' : 'Bayar'}</Button></div>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
}

function Success({ outletId, done, onNext }: { outletId: number; done: Done; onNext: () => void }) {
  const [showReceipt, setShowReceipt] = useState(false)
  if (showReceipt) {
    return <ReceiptSheet outletId={outletId} billId={done.bill.id} onClose={onNext} />
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onNext() }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader><DialogTitle>Lunas</DialogTitle><DialogDescription>{done.bill.number} sudah dibayar{done.bill.items.some((i) => i.status === 'SENT') ? ' dan dikirim ke dapur' : ''}.</DialogDescription></DialogHeader>
      {done.change !== null && <div className="rounded-lg bg-muted p-4 text-center"><div className="text-sm text-muted-foreground">Kembalian</div><div className="text-4xl font-semibold tabular-nums">{rupiah(done.change)}</div></div>}
      <DialogFooter className="gap-2">
        <Button type="button" variant="outline" onClick={() => setShowReceipt(true)}><Printer />Cetak struk</Button>
        <Button autoFocus onClick={onNext}>Pesanan baru</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
