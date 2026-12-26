/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import type { Receipt } from '../../contract'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import ChargeLines from './ChargeLines'
import RefundButton from './RefundButton'
import { METHOD_LABELS } from './PaymentDialog'
import { SERVICE_MODE_LABELS, SERVICE_TYPE_LABELS } from './labels'

export function ReceiptArticle({ receipt: r, id = 'receipt' }: { receipt: Receipt; id?: string }) {
  const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: r.outlet.timezone }).format(new Date(r.settledAt))
  return <article id={id} className="mx-auto w-full max-w-sm space-y-3 rounded-lg border bg-background p-4 font-mono text-sm" aria-label={`Struk ${r.billNumber}`}>
    <header className="space-y-0.5 text-center">
      <div className="font-semibold">{r.outlet.name}</div>
      {r.outlet.address && <div>{r.outlet.address}</div>}
      {r.outlet.receiptHeader && <div className="whitespace-pre-line">{r.outlet.receiptHeader}</div>}
    </header>
    {r.refundedAt && <p className="border-y-2 border-dashed py-1 text-center font-semibold">DIREFUND</p>}
    <div className="border-y py-2">
      <div>{r.billNumber}</div>
      <div>{when} · {r.cashierName}</div>
      <div>{SERVICE_TYPE_LABELS[r.serviceType]} · {SERVICE_MODE_LABELS[r.serviceMode]}{r.tableLabel ? ` · Meja ${r.tableLabel}` : ''}{r.customerName ? ` · ${r.customerName}` : ''}</div>
    </div>
    <ul className="space-y-1">{r.lines.map((l, i) => <li key={i}>
      <div className="flex justify-between gap-2"><span>{l.qty} × {l.name}</span><span className="shrink-0">{rupiah(l.lineTotal)}</span></div>
      {l.modifiers.length > 0 && <div className="pl-3 text-xs">{l.modifiers.map((m) => m.price ? `${m.name} (+${rupiah(m.price)})` : m.name).join(', ')}</div>}
      {l.note && <div className="pl-3 text-xs">Catatan: {l.note}</div>}
    </li>)}</ul>
    <div className="space-y-0.5 border-t pt-2">
      {r.charges && <ChargeLines charges={r.charges} rates={r.rates} muted="" />}
      <div className="flex justify-between font-semibold"><span>Total</span><span>{rupiah(r.total)}</span></div>
      {r.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{METHOD_LABELS[p.method]}{p.reference ? ` (${p.reference})` : ''}</span><span>{rupiah(p.amount)}</span></div>)}
      {r.cashTendered !== null && <div className="flex justify-between"><span>Tunai diterima</span><span>{rupiah(r.cashTendered)}</span></div>}
      {r.cashChange !== null && <div className="flex justify-between"><span>Kembalian</span><span>{rupiah(r.cashChange)}</span></div>}
    </div>
    {r.outlet.receiptFooter && <footer className="whitespace-pre-line text-center">{r.outlet.receiptFooter}</footer>}
  </article>
}

/** Side sheet showing a settled bill's receipt without navigating away from reports. */
export function ReceiptSheet({ outletId, billId, canRefund = false, onClose }: { outletId: number; billId: number | null; canRefund?: boolean; onClose: () => void }) {
  const query = useQuery<{ receipt: Receipt }>({
    queryKey: [`/api/resto/outlets/${outletId}/bills/${billId}/receipt`],
    enabled: billId !== null,
  })
  const r = query.data?.receipt
  return <Sheet open={billId !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent className="w-full overflow-y-auto sm:max-w-md">
      <style>{'@media print { body * { visibility: hidden } #receipt-sheet, #receipt-sheet * { visibility: visible } #receipt-sheet { position: absolute; left: 0; top: 0; width: 100%; max-width: 80mm; border: 0 } }'}</style>
      <SheetHeader>
        <SheetTitle>{r ? `Struk ${r.billNumber}` : 'Struk pembayaran'}</SheetTitle>
        <SheetDescription>Salinan struk yang tersimpan saat pembayaran lunas.</SheetDescription>
      </SheetHeader>
      <div className="space-y-4 px-4 pb-6">
        {query.isPending && <Skeleton className="h-60 w-full" />}
        {query.isError && <Alert variant="destructive" role="alert"><AlertDescription>{query.error.message}</AlertDescription></Alert>}
        {r && <>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => window.print()}><Printer />Cetak struk</Button>
            <Button asChild size="sm" variant="outline"><Link to={`/app/resto/o/${outletId}/cashier/receipt/${billId}`}><ExternalLink />Buka halaman penuh</Link></Button>
            {canRefund && !r.refundedAt && <RefundButton outletId={outletId} billId={billId!} number={r.billNumber} total={r.total} payments={r.payments} />}
          </div>
          <ReceiptArticle receipt={r} id="receipt-sheet" />
        </>}
      </div>
    </SheetContent>
  </Sheet>
}

function View({ outletId }: { outletId: number }) {
  const { billId } = useParams()
  const query = useQuery<{ receipt: Receipt }>({ queryKey: [`/api/resto/outlets/${outletId}/bills/${billId}/receipt`] })
  if (query.isPending) return <Skeleton className="h-60 w-full" />
  if (query.isError) return <div className="space-y-4"><Alert variant="destructive" role="alert"><AlertDescription>{query.error.message}</AlertDescription></Alert><Button asChild variant="outline"><Link to={`/app/resto/o/${outletId}/cashier`}>Kembali ke kasir</Link></Button></div>
  const r = query.data.receipt
  return <div className="space-y-4">
    <style>{'@media print { body * { visibility: hidden } #receipt, #receipt * { visibility: visible } #receipt { position: absolute; left: 0; top: 0; width: 100%; max-width: 80mm; border: 0 } }'}</style>
    <h1 className="sr-only">Struk {r.billNumber}</h1>
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="ghost"><Link to={`/app/resto/o/${outletId}/cashier?bill=${billId}`}><ArrowLeft />Kembali ke kasir</Link></Button>
      <Button onClick={() => window.print()}><Printer />Cetak struk</Button>
    </div>
    <ReceiptArticle receipt={r} />
  </div>
}

/** Receipt for browser print and reprint, read from the snapshot stored at settlement. */
export default function ReceiptPage() {
  return <OutletGate roles={['cashier']} denied="Hanya kasir, supervisor, dan admin perusahaan yang dapat membuka struk.">{({ outletId }) => <View outletId={outletId} />}</OutletGate>
}
