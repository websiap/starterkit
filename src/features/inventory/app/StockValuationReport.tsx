/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '@/ui/components/button'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { EmptyState, PageHeader } from '@/ui/page'
import { ReportTable, reportCells, type ReportColumn, type ReportRow } from '@/ui/ReportTable'
import { ReportToolbar, useAsOfDate } from '@/features/ledger/app/report-ui'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import { formatQuantity } from '@/features/ledger/document-format'
import type { Valuation } from '../contract'

const COLUMNS: ReportColumn[] = [
  { id: 'quantity', header: 'Jumlah', width: '8rem' },
  { id: 'average', header: 'Harga rata-rata', width: '9rem' },
  { id: 'value', header: 'Nilai', width: '10rem' },
]

/** /app/reports/stock-valuation: what each inventory item holds at a date, by inventory account, checked against the ledger. */
export default function StockValuationReport() {
  const navigate = useNavigate()
  const { format } = useMoney()
  const asOf = useAsOfDate()
  const zero = asOf.params.get('zero') === '1'
  const { data, isPending, error, refetch } = useQuery<Valuation>({ queryKey: [`/api/inventory/reports/valuation?${asOf.query}${zero ? '&zero=1' : ''}`], placeholderData: (previous) => previous })

  const rows: ReportRow[] = data ? [
    ...data.groups.map((group): ReportRow => ({
      id: `account:${group.account_id}`, code: group.account_code, label: group.account_name, text: `${group.account_code} ${group.account_name}`, kind: 'group', values: { value: group.value },
      children: group.items.map((item) => ({ id: String(item.item_id), label: item.name, code: item.code ?? undefined, text: item.name,
        values: { quantity: item.quantity, average: item.average, value: item.value } })),
    })),
    ...(data.groups.length ? [{ id: 'total', label: 'Total persediaan', kind: 'total' as const, values: { value: data.value } }] : []),
  ] : []
  const show = (value: number, column: ReportColumn) => column.id === 'quantity' ? formatQuantity(value) : format(value)
  const difference = data ? data.ledger - data.value : 0

  return <div className="space-y-6">
    <PageHeader title="Valuasi persediaan" description="Jumlah, harga rata-rata, dan nilai stok tiap barang pada satu tanggal, dikelompokkan per akun persediaan dan dicocokkan dengan buku besar." />
    <ReportToolbar asOf={asOf} title="Valuasi persediaan" numeric={(column) => column > 0} cells={() => reportCells(COLUMNS, rows, show, 'Barang')}>
      <div className="flex items-center gap-2">
        <Switch id="valuation-zero" checked={zero} onCheckedChange={(on) => asOf.setParams((current) => { const next = new URLSearchParams(current); if (on) next.set('zero', '1'); else next.delete('zero'); return next }, { replace: true })} />
        <Label htmlFor="valuation-zero" className="font-normal">Barang tanpa stok</Label>
      </div>
    </ReportToolbar>
    {isPending && !data ? <Skeleton className="h-96 w-full" />
      : error ? <EmptyState title="Gagal memuat valuasi persediaan." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : <>
        <ReportTable columns={COLUMNS} rows={rows} format={show} labelHeader="Barang" empty="Belum ada stok pada tanggal ini."
          onCellClick={(row) => { if (/^\d+$/.test(row.id)) navigate(`/app/reports/stock-movements?item=${row.id}`) }} />
        {data!.groups.length > 0 && <div className="max-w-xl space-y-2 rounded-lg border p-4 text-sm" aria-label="Cocokkan dengan buku besar">
          <div className="flex justify-between"><span className="text-muted-foreground">Total nilai stok</span><span className="tabular-nums">{format(data!.value)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">Saldo akun persediaan di buku besar</span><span className="tabular-nums">{format(data!.ledger)}</span></div>
          <div className={difference === 0 ? 'flex justify-between font-medium' : 'flex justify-between font-medium text-destructive'}><span>Selisih</span><span className="tabular-nums">{difference === 0 ? 'Cocok' : format(difference)}</span></div>
          {data!.sources.length > 0 && <div className="space-y-1 border-t pt-2">
            <p className="text-xs text-muted-foreground">Selisih ini berasal dari catatan di akun persediaan yang bukan dari stok (dibuat sebelum stok dilacak). Hapus atau ubah catatannya, lalu isi sebagai stok awal atau penyesuaian stok.</p>
            {data!.sources.map((source) => {
              const link = sourceLink(source.source_type, source.source_id)
              return <div key={`${source.source_type}:${source.source_id}:${source.account_id}`} className="flex justify-between gap-3">
                <span>{link.href ? <Link className="hover:underline" to={link.href}>{source.number ?? link.label}</Link> : source.number ?? link.label} <span className="text-muted-foreground">· {formatDate(source.date)}</span></span>
                <span className="tabular-nums">{format(source.amount)}</span>
              </div>
            })}
          </div>}
        </div>}
      </>}
  </div>
}
