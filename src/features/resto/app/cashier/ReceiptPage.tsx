/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import type { Receipt } from '../../contract'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import { METHOD_LABELS } from './PaymentDialog'
import { SERVICE_MODE_LABELS, SERVICE_TYPE_LABELS } from './labels'

function View({ outletId }: { outletId: number }) {
  const { billId } = useParams()
  const query = useQuery<{ receipt: Receipt }>({ queryKey: [`/api/resto/outlets/${outletId}/bills/${billId}/receipt`] })
  if (query.isPending) return <Skeleton className="h-60 w-full" />
  if (query.isError) return <div className="space-y-4"><Alert variant="destructive" role="alert"><AlertDescription>{query.error.message}</AlertDescription></Alert><Button asChild variant="outline"><Link to={`/app/resto/o/${outletId}/cashier`}>Kembali ke kasir</Link></Button></div>
  const r = query.data.receipt
  const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: r.outlet.timezone }).format(new Date(r.settledAt))
  return <div className="space-y-4">
    <style>{'@media print { body * { visibility: hidden } #receipt, #receipt * { visibility: visible } #receipt { position: absolute; left: 0; top: 0; width: 100%; max-width: 80mm; border: 0 } }'}</style>
    <h1 className="sr-only">Struk {r.billNumber}</h1>
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="ghost"><Link to={`/app/resto/o/${outletId}/cashier?bill=${billId}`}><ArrowLeft />Kembali ke kasir</Link></Button>
      <Button onClick={() => window.print()}><Printer />Cetak struk</Button>
    </div>
    <article id="receipt" className="mx-auto w-full max-w-sm space-y-3 rounded-lg border bg-background p-4 font-mono text-sm" aria-label={`Struk ${r.billNumber}`}>
      <header className="space-y-0.5 text-center"><div className="font-semibold">{r.outlet.name}</div>{r.outlet.address && <div>{r.outlet.address}</div>}{r.outlet.receiptHeader && <div className="whitespace-pre-line">{r.outlet.receiptHeader}</div>}</header>
      <div className="border-y py-2"><div>{r.billNumber}</div><div>{when} · {r.cashierName}</div><div>{SERVICE_TYPE_LABELS[r.serviceType]} · {SERVICE_MODE_LABELS[r.serviceMode]}{r.tableLabel ? ` · Meja ${r.tableLabel}` : ''}{r.customerName ? ` · ${r.customerName}` : ''}</div></div>
      <ul className="space-y-1">{r.lines.map((l, i) => <li key={i}>
        <div className="flex justify-between gap-2"><span>{l.qty} × {l.name}</span><span>{rupiah(l.lineTotal)}</span></div>
        {l.modifiers.length > 0 && <div className="pl-3 text-xs">{l.modifiers.map((m) => m.price ? `${m.name} (+${rupiah(m.price)})` : m.name).join(', ')}</div>}
        {l.note && <div className="pl-3 text-xs">Catatan: {l.note}</div>}
      </li>)}</ul>
      <div className="space-y-0.5 border-t pt-2">
        <div className="flex justify-between font-semibold"><span>Total</span><span>{rupiah(r.total)}</span></div>
        {r.payments.map((p, i) => <div key={i} className="flex justify-between"><span>{METHOD_LABELS[p.method]}{p.reference ? ` (${p.reference})` : ''}</span><span>{rupiah(p.amount)}</span></div>)}
        {r.cashTendered !== null && <div className="flex justify-between"><span>Tunai diterima</span><span>{rupiah(r.cashTendered)}</span></div>}
        {r.cashChange !== null && <div className="flex justify-between"><span>Kembalian</span><span>{rupiah(r.cashChange)}</span></div>}
      </div>
      {r.outlet.receiptFooter && <footer className="whitespace-pre-line text-center">{r.outlet.receiptFooter}</footer>}
    </article>
  </div>
}

/** Receipt for browser print and reprint, read from the snapshot stored at settlement. */
export default function ReceiptPage() {
  return <OutletGate roles={['cashier']} denied="Hanya kasir, supervisor, dan admin perusahaan yang dapat membuka struk.">{({ outletId }) => <View outletId={outletId} />}</OutletGate>
}
