/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { History } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { OutletReport as Report } from '../../contract'
import OutletGate from '../OutletGate'
import { rupiah } from '../format'
import { METHOD_LABELS } from '../cashier/PaymentDialog'
import { RangeFields, TotalsView, useRange } from './parts'

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

function View({ outletId }: { outletId: number }) {
  const range = useRange()
  const report = useQuery<Report>({ queryKey: [`/api/resto/outlets/${outletId}/reports?from=${range.from}&to=${range.to}`], enabled: range.valid })
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Laporan penjualan</h1><p className="text-sm text-muted-foreground">Hanya bill yang sudah lunas, dihitung per tanggal outlet saat dibayar.</p></div>
      <Button asChild variant="outline"><Link to={`/app/resto/o/${outletId}/audit`}><History />Riwayat perubahan</Link></Button>
    </div>
    <RangeFields range={range} />
    {range.valid && report.isPending && <Skeleton className="h-40 w-full" />}
    {report.isError && <Alert variant="destructive" role="alert"><AlertDescription>{report.error.message}</AlertDescription></Alert>}
    {report.data && range.valid && <>
      <p className="text-sm text-muted-foreground">{report.data.outlet.code} · {report.data.outlet.name}</p>
      <TotalsView totals={report.data.totals} />
      <section className="space-y-2" aria-labelledby="rp-bills"><h2 id="rp-bills" className="text-lg font-semibold">Bill lunas</h2>
        <Table>
          <TableHeader><TableRow><TableHead>Bill</TableHead><TableHead>Dibayar</TableHead><TableHead>Metode</TableHead><TableHead className="text-right">Total</TableHead><TableHead><span className="sr-only">Struk</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {!report.data.bills.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Tidak ada bill lunas.</TableCell></TableRow>}
            {report.data.bills.map((b) => <TableRow key={b.id}>
              <TableCell className="font-mono">{b.number}{b.customerName ? <span className="font-sans text-muted-foreground"> · {b.customerName}</span> : null}</TableCell>
              <TableCell>{when.format(new Date(b.settledAt))}</TableCell>
              <TableCell>{b.payments.length ? b.payments.map((p) => `${METHOD_LABELS[p.method]} ${rupiah(p.amount)}`).join(', ') : 'Tanpa pembayaran (Rp 0)'}</TableCell>
              <TableCell className="text-right">{rupiah(b.total)}</TableCell>
              <TableCell className="text-right"><Link className="underline-offset-4 hover:underline" to={`/app/resto/o/${outletId}/cashier/receipt/${b.id}`}>Struk</Link></TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
        {report.data.bills.length >= 500 && <p className="text-sm text-muted-foreground">Menampilkan 500 bill terbaru. Persempit rentang tanggal untuk melihat yang lain.</p>}
      </section>
      <section className="space-y-2" aria-labelledby="rp-voids"><h2 id="rp-voids" className="text-lg font-semibold">Void setelah pembayaran</h2>
        <Table>
          <TableHeader><TableRow><TableHead>Item</TableHead><TableHead>Bill</TableHead><TableHead>Waktu</TableHead><TableHead>Oleh</TableHead><TableHead>Alasan</TableHead><TableHead className="text-right">Nilai</TableHead></TableRow></TableHeader>
          <TableBody>
            {!report.data.paidVoids.length && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Tidak ada.</TableCell></TableRow>}
            {report.data.paidVoids.map((v) => <TableRow key={v.itemId}>
              <TableCell>{v.name} ×{v.qty}</TableCell><TableCell className="font-mono">{v.billNumber}</TableCell><TableCell>{when.format(new Date(v.at))}</TableCell><TableCell>{v.actorName}</TableCell><TableCell>{v.reason}</TableCell><TableCell className="text-right">{rupiah(v.amount)}</TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </section>
    </>}
  </div>
}

/** Sales of one outlet for supervisors and company admins (the server enforces it). */
export default function OutletReport() {
  return <OutletGate roles={['supervisor']} denied="Hanya supervisor dan admin perusahaan yang dapat membuka laporan penjualan.">{({ outletId }) => <View outletId={outletId} />}</OutletGate>
}
