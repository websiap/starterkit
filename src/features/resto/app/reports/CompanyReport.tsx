/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { History } from 'lucide-react'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { CompanyReport as Report } from '../../contract'
import { rupiah } from '../format'
import { useMe } from '../ActiveOutlet'
import { RangeFields, TotalsView, useRange } from './parts'

const ALL = 'all'

/** Consolidated sales of a company with a breakdown per outlet. Company admins only (the server enforces it). */
export default function CompanyReport() {
  const { companyId } = useParams()
  // A company's outlets may sit in different timezones; the first one's day is the closest to what all of them call today.
  const range = useRange(useMe().data?.companies.find(c => c.id === Number(companyId))?.outlets[0]?.timezone)
  const [outlet, setOutlet] = useState(ALL)
  const base = `/api/resto/companies/${companyId}`
  const all = useQuery<Report>({ queryKey: [`${base}/reports?from=${range.from}&to=${range.to}`], enabled: range.valid })
  const report = useQuery<Report>({ queryKey: [`${base}/reports?from=${range.from}&to=${range.to}${outlet === ALL ? '' : `&outletId=${outlet}`}`], enabled: range.valid })
  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h1 className="text-2xl font-semibold tracking-tight">Laporan penjualan perusahaan</h1><p className="text-sm text-muted-foreground">Gabungan semua outlet, dihitung per tanggal outlet saat dibayar.</p></div>
      <Button asChild variant="outline"><Link to={`/app/resto/c/${companyId}/audit`}><History />Riwayat perubahan</Link></Button>
    </div>
    <div className="flex flex-wrap items-end gap-4">
      <RangeFields range={range} />
      <div className="space-y-1"><Label htmlFor="rp-outlet">Outlet</Label>
        <Select value={outlet} onValueChange={setOutlet}>
          <SelectTrigger id="rp-outlet" className="w-56"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>Semua outlet</SelectItem>{all.data?.outlets.map((o) => <SelectItem key={o.id} value={String(o.id)}>{o.code} · {o.name}</SelectItem>)}</SelectContent>
        </Select></div>
    </div>
    {range.valid && report.isPending && <Skeleton className="h-40 w-full" />}
    {report.isError && <Alert variant="destructive" role="alert"><AlertDescription>{report.error.message}</AlertDescription></Alert>}
    {report.data && range.valid && <>
      <TotalsView totals={report.data.totals} />
      <section className="space-y-2" aria-labelledby="rp-outlets"><h2 id="rp-outlets" className="text-lg font-semibold">Per outlet</h2>
        <Table>
          <TableHeader><TableRow><TableHead className="sticky left-0 z-10 bg-background">Outlet</TableHead><TableHead className="text-right">Pesanan</TableHead><TableHead className="text-right">Penjualan</TableHead><TableHead className="text-right">Void setelah bayar</TableHead><TableHead><span className="sr-only">Rincian</span></TableHead></TableRow></TableHeader>
          <TableBody>{report.data.outlets.map((o) => <TableRow key={o.id}>
            <TableCell className="sticky left-0 z-10 min-w-36 max-w-44 whitespace-normal bg-background sm:min-w-0 sm:max-w-none sm:whitespace-nowrap">{o.code} · {o.name}</TableCell><TableCell className="text-right tabular-nums">{o.totals.billCount}</TableCell><TableCell className="text-right tabular-nums">{rupiah(o.totals.sales)}</TableCell>
            <TableCell className="text-right tabular-nums">{o.totals.paidVoids.count} ({rupiah(o.totals.paidVoids.amount)})</TableCell>
            <TableCell className="text-right"><Link className="underline-offset-4 hover:underline" to={`/app/resto/o/${o.id}/report`}>Rincian</Link></TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </section>
    </>}
  </div>
}
