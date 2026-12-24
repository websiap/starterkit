/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Download, Receipt } from 'lucide-react'
import { toast } from 'sonner'
import { request } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import type { CompanyReport, MeCompany, MeOutlet, OutletReport as Report, StaffAssignment, TransactionPage } from '../../contract'
import OutletGate from '../OutletGate'
import { ReceiptSheet } from '../cashier/ReceiptPage'
import { METHOD_LABELS } from '../cashier/PaymentDialog'
import { rupiah } from '../format'
import { rememberOutlet } from '../navState'
import AuditList from './AuditList'
import { downloadCsv, RangeFields, TotalsView, useRange } from './parts'

const when = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
type ReportTab = 'sales' | 'voids' | 'audit'

function View({ company, outlet }: { company: MeCompany; outlet: MeOutlet }) {
  const outletId = outlet.id
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const range = useRange(outlet.timezone, { from: params.get('from'), to: params.get('to') })
  const shiftId = params.get('shiftId')
  const cashierId = params.get('cashierId')
  const canAllOutlets = company.admin && company.outlets.length > 1
  const scope = canAllOutlets && params.get('scope') === 'all' ? 'all' : 'outlet'
  const rawTab = params.get('tab')
  const tab: ReportTab = rawTab === 'audit' ? 'audit' : rawTab === 'voids' && scope === 'outlet' ? 'voids' : 'sales'

  const [receiptBillId, setReceiptBillId] = useState<number | null>(null)
  const [exporting, setExporting] = useState(false)

  const setParam = (name: string, value: string | null) => setParams((p) => {
    const next = new URLSearchParams(p)
    if (value) next.set(name, value)
    else next.delete(name)
    return next
  }, { replace: true })

  const narrow = `${shiftId ? `&shiftId=${encodeURIComponent(shiftId)}` : ''}${cashierId ? `&cashierId=${encodeURIComponent(cashierId)}` : ''}`
  const report = useQuery<Report>({
    queryKey: [`/api/resto/outlets/${outletId}/reports?from=${range.from}&to=${range.to}${narrow}`],
    enabled: scope === 'outlet' && range.valid && tab !== 'audit',
  })
  const companyReport = useQuery<CompanyReport>({
    queryKey: [`/api/resto/companies/${company.id}/reports?from=${range.from}&to=${range.to}`],
    enabled: scope === 'all' && range.valid && tab !== 'audit',
  })
  const staff = useQuery<{ staff: StaffAssignment[] }>({
    queryKey: [`/api/resto/outlets/${outletId}/staff`],
    enabled: scope === 'outlet',
  })
  const cashiers = staff.data?.staff.filter((m) => m.role === 'cashier' || m.role === 'supervisor') ?? []

  function switchScope(nextScope: 'outlet' | 'all') {
    setParams((p) => {
      const next = new URLSearchParams(p)
      if (nextScope === 'all') {
        next.set('scope', 'all')
        next.delete('shiftId')
        next.delete('cashierId')
        if (next.get('tab') === 'voids') next.delete('tab')
      } else {
        next.delete('scope')
      }
      return next
    }, { replace: true })
  }

  /** Every settled bill of the range: the screen shows the first page, an export must not stop there. */
  async function allBills(first: Report) {
    const bills = [...first.bills]
    for (let before = first.nextBefore; before !== null;) {
      const page: TransactionPage = await request(`/api/resto/outlets/${outletId}/transactions?from=${range.from}&to=${range.to}${narrow}&before=${before}`)
      bills.push(...page.bills)
      before = page.nextBefore
    }
    return bills
  }

  async function exportCsv() {
    const stamp = range.from === range.to ? range.from : `${range.from}_${range.to}`
    if (scope === 'all' && companyReport.data) {
      downloadCsv(`laporan-semua-outlet-${stamp}.csv`, [
        ['Kode', 'Outlet', 'Pesanan lunas', 'Penjualan (Rp)', 'Refund (Rp)', 'Penjualan bersih (Rp)', 'Diskon (Rp)', 'Layanan (Rp)', 'PB1 (Rp)', 'Pembulatan (Rp)', 'Void (jumlah)', 'Void (Rp)'],
        ...companyReport.data.outlets.map((o) => [o.code, o.name, o.totals.billCount, o.totals.sales, o.totals.refunds.amount, o.totals.sales - o.totals.refunds.amount, o.totals.discount, o.totals.service, o.totals.tax, o.totals.rounding, o.totals.paidVoids.count, o.totals.paidVoids.amount]),
      ])
      return
    }
    if (scope === 'outlet' && report.data) {
      if (tab === 'voids') {
        downloadCsv(`void-${outlet.code.toLowerCase()}-${stamp}.csv`, [
          ['Item', 'Jumlah', 'Pesanan', 'Waktu', 'Oleh', 'Alasan', 'Nilai (Rp)'],
          ...report.data.paidVoids.map((v) => [v.name, v.qty, v.billNumber, when.format(new Date(v.at)), v.actorName, v.reason, v.amount]),
        ])
      } else {
        setExporting(true)
        let bills: Report['bills']
        try { bills = await allBills(report.data) } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal mengunduh transaksi.'); return } finally { setExporting(false) }
        downloadCsv(`transaksi-${outlet.code.toLowerCase()}-${stamp}.csv`, [
          ['Nomor pesanan', 'Pelanggan', 'Dibayar', 'Metode', 'Subtotal (Rp)', 'Diskon (Rp)', 'Layanan (Rp)', 'PB1 (Rp)', 'Pembulatan (Rp)', 'Total (Rp)'],
          ...bills.map((b) => [
            b.number,
            b.customerName,
            when.format(new Date(b.settledAt)),
            b.payments.length ? b.payments.map((p) => `${METHOD_LABELS[p.method]} ${p.amount}`).join('; ') : 'Tanpa pembayaran',
            b.charges.subtotal, b.charges.discount, b.charges.service, b.charges.tax, b.charges.rounding,
            b.total,
          ]),
          // Refunds of the range, as negative rows: the Total column then adds up to net sales.
          ...report.data.refunds.map(({ billNumber, at, charges: c }) => [
            billNumber, '', when.format(new Date(at)), 'Refund', -c.subtotal, -c.discount, -c.service, -c.tax, -c.rounding, -c.total,
          ]),
        ])
      }
    }
  }

  const canExport = tab !== 'audit' && range.valid && (scope === 'all' ? !!companyReport.data : !!report.data)
  const voidCount = report.data?.paidVoids.length ?? 0

  return <div className="max-w-5xl space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {scope === 'all' ? `Laporan ${company.name}` : `Laporan ${outlet.name}`}
        </h1>
        <p className="text-sm text-muted-foreground">
          {scope === 'all'
            ? 'Gabungan seluruh outlet, dihitung per tanggal masing-masing outlet saat dibayar.'
            : `Penjualan, transaksi lunas, void, dan log aktivitas outlet ${outlet.code}.`}
        </p>
      </div>
      {canAllOutlets && <div className="inline-flex rounded-lg border bg-muted/40 p-1" role="group" aria-label="Cakupan laporan">
        <Button size="sm" variant={scope === 'outlet' ? 'default' : 'ghost'} onClick={() => switchScope('outlet')}>
          Outlet ini ({outlet.code})
        </Button>
        <Button size="sm" variant={scope === 'all' ? 'default' : 'ghost'} onClick={() => switchScope('all')}>
          Semua outlet ({company.outlets.length})
        </Button>
      </div>}
    </div>

    <Tabs value={tab} onValueChange={(v) => setParam('tab', v === 'sales' ? null : v)} className="gap-5">
      <TabsList className="max-w-full overflow-x-auto">
        <TabsTrigger value="sales">{scope === 'all' ? 'Ringkasan outlet' : 'Penjualan & transaksi'}</TabsTrigger>
        {scope === 'outlet' && <TabsTrigger value="voids" className="gap-1.5">
          Void
          {voidCount > 0 && <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">{voidCount}</Badge>}
        </TabsTrigger>}
        <TabsTrigger value="audit">Log aktivitas</TabsTrigger>
      </TabsList>

      {tab !== 'audit' && <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <RangeFields range={range} />
          {scope === 'outlet' && <div className="grid gap-1.5">
            <Label htmlFor="rp-cashier">Kasir</Label>
            <Select value={cashierId ?? 'all'} onValueChange={(v) => setParam('cashierId', v === 'all' ? null : v)}>
              <SelectTrigger id="rp-cashier" className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua kasir</SelectItem>
                {cashiers.map((m) => <SelectItem key={m.userId} value={String(m.userId)}>{m.username}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>}
        </div>
        <Button variant="outline" disabled={!canExport || exporting} onClick={() => void exportCsv()}>
          <Download className="size-4" />{exporting ? 'Menyiapkan…' : 'Unduh CSV'}
        </Button>
      </div>}

      {scope === 'outlet' && shiftId && tab !== 'audit' && <Alert role="status" className="flex flex-wrap items-center justify-between gap-2">
        <AlertDescription>Menampilkan penjualan dari satu shift tertentu.</AlertDescription>
        <Button variant="outline" size="sm" onClick={() => setParam('shiftId', null)}>Semua shift</Button>
      </Alert>}

      <TabsContent value="sales" className="space-y-6">
        {scope === 'outlet' && <>
          {range.valid && report.isPending && <Skeleton className="h-40 w-full" />}
          {report.isError && <Alert variant="destructive" role="alert"><AlertDescription>{report.error.message}</AlertDescription></Alert>}
          {report.data && range.valid && <>
            <TotalsView totals={report.data.totals} />
            {report.data.refunds.length > 0 && <section className="space-y-2" aria-labelledby="rp-refunds">
              <h2 id="rp-refunds" className="text-base font-semibold">Refund ({report.data.refunds.length})</h2>
              <Table>
                <TableHeader><TableRow><TableHead>Pesanan</TableHead><TableHead>Direfund</TableHead><TableHead>Oleh</TableHead><TableHead>Alasan</TableHead><TableHead className="text-right">Jumlah</TableHead><TableHead><span className="sr-only">Struk</span></TableHead></TableRow></TableHeader>
                <TableBody>{report.data.refunds.map((f) => <TableRow key={f.billId}>
                  <TableCell className="font-mono">{f.billNumber}</TableCell>
                  <TableCell className="text-muted-foreground">{when.format(new Date(f.at))}</TableCell>
                  <TableCell>{f.actorName}</TableCell>
                  <TableCell>{f.reason}</TableCell>
                  <TableCell className="text-right tabular-nums">{rupiah(f.charges.total)}</TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="sm" onClick={() => setReceiptBillId(f.billId)}><Receipt className="size-4" />Struk</Button></TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </section>}
            <section className="space-y-2" aria-labelledby="rp-bills">
              <h2 id="rp-bills" className="text-base font-semibold">Transaksi lunas ({report.data.totals.billCount})</h2>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Pesanan</TableHead>
                  <TableHead>Dibayar</TableHead>
                  <TableHead>Metode</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead><span className="sr-only">Struk</span></TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {!report.data.bills.length && <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Tidak ada transaksi lunas pada rentang ini.</TableCell></TableRow>}
                  {report.data.bills.map((b) => <TableRow key={b.id}>
                    <TableCell className="font-mono">{b.number}{b.customerName ? <span className="font-sans text-muted-foreground"> · {b.customerName}</span> : null}</TableCell>
                    <TableCell className="text-muted-foreground">{when.format(new Date(b.settledAt))}</TableCell>
                    <TableCell>{b.payments.length ? b.payments.map((p) => `${METHOD_LABELS[p.method]} ${rupiah(p.amount)}`).join(', ') : 'Tanpa pembayaran (Rp 0)'}</TableCell>
                    <TableCell className="text-right tabular-nums">{rupiah(b.total)}</TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="sm" onClick={() => setReceiptBillId(b.id)}><Receipt className="size-4" />Struk</Button>
                    </TableCell>
                  </TableRow>)}
                </TableBody>
              </Table>
              {report.data.nextBefore !== null && <p className="text-sm text-muted-foreground">Menampilkan {report.data.bills.length} transaksi terbaru. Unduh CSV memuat semuanya.</p>}
            </section>
          </>}
        </>}

        {scope === 'all' && <>
          {range.valid && companyReport.isPending && <Skeleton className="h-40 w-full" />}
          {companyReport.isError && <Alert variant="destructive" role="alert"><AlertDescription>{companyReport.error.message}</AlertDescription></Alert>}
          {companyReport.data && range.valid && <>
            <TotalsView totals={companyReport.data.totals} />
            <section className="space-y-2" aria-labelledby="rp-outlets">
              <h2 id="rp-outlets" className="text-base font-semibold">Per outlet</h2>
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Outlet</TableHead>
                  <TableHead className="text-right">Pesanan</TableHead>
                  <TableHead className="text-right">Penjualan</TableHead>
                  <TableHead className="text-right">Void setelah bayar</TableHead>
                  <TableHead><span className="sr-only">Rincian</span></TableHead>
                </TableRow></TableHeader>
                <TableBody>{companyReport.data.outlets.map((o) => <TableRow key={o.id}>
                  <TableCell className="font-medium">{o.code} · {o.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.totals.billCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{rupiah(o.totals.sales)}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.totals.paidVoids.count} ({rupiah(o.totals.paidVoids.amount)})</TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="sm" onClick={() => { rememberOutlet(o.id); navigate(`/app/resto/o/${o.id}/report?from=${range.from}&to=${range.to}`) }}>Rincian</Button>
                  </TableCell>
                </TableRow>)}</TableBody>
              </Table>
            </section>
          </>}
        </>}
      </TabsContent>

      {scope === 'outlet' && <TabsContent value="voids" className="space-y-4">
        <p className="text-sm text-muted-foreground">Item yang dibatalkan setelah pembayaran lunas pada rentang tanggal terpilih. Void tidak mengurangi angka penjualan.</p>
        {range.valid && report.isPending && <Skeleton className="h-32 w-full" />}
        {report.isError && <Alert variant="destructive" role="alert"><AlertDescription>{report.error.message}</AlertDescription></Alert>}
        {report.data && range.valid && <Table>
          <TableHeader><TableRow>
            <TableHead>Item</TableHead>
            <TableHead>Pesanan</TableHead>
            <TableHead>Waktu</TableHead>
            <TableHead>Oleh</TableHead>
            <TableHead>Alasan</TableHead>
            <TableHead className="text-right">Nilai</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {!report.data.paidVoids.length && <TableRow><TableCell colSpan={6} className="py-6 text-center text-muted-foreground">Tidak ada void pada rentang ini.</TableCell></TableRow>}
            {report.data.paidVoids.map((v) => <TableRow key={v.itemId}>
              <TableCell className="font-medium">{v.name} ×{v.qty}</TableCell>
              <TableCell className="font-mono">{v.billNumber}</TableCell>
              <TableCell className="text-muted-foreground">{when.format(new Date(v.at))}</TableCell>
              <TableCell>{v.actorName}</TableCell>
              <TableCell>{v.reason}</TableCell>
              <TableCell className="text-right tabular-nums">{rupiah(v.amount)}</TableCell>
            </TableRow>)}
          </TableBody>
        </Table>}
      </TabsContent>}

      <TabsContent value="audit" className="space-y-3">
        <p className="text-sm text-muted-foreground">
          {scope === 'all' ? 'Catatan perubahan penting di seluruh outlet. Tidak bisa diubah atau dihapus.' : 'Catatan perubahan penting di outlet ini. Tidak bisa diubah atau dihapus.'}
        </p>
        <AuditList
          url={scope === 'all' ? `/api/resto/companies/${company.id}/audit` : `/api/resto/outlets/${outletId}/audit`}
          showOutlet={scope === 'all'}
        />
      </TabsContent>
    </Tabs>

    <ReceiptSheet outletId={outletId} billId={receiptBillId} canRefund onClose={() => setReceiptBillId(null)} />
  </div>
}

/** Sales, transactions, voids, and audit log for supervisors and company admins (the server enforces it). */
export default function OutletReport() {
  return <OutletGate roles={['supervisor']} denied="Hanya supervisor dan admin perusahaan yang dapat membuka laporan penjualan.">
    {({ company, outlet }) => <View company={company} outlet={outlet} />}
  </OutletGate>
}
