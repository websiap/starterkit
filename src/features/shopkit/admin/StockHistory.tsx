/** @jsxImportSource react */
import { AdminLink } from './RequireAccess'
import { STOCK_REASONS, type StockHistoryRow } from '@/features/shopkit/contract'
import { formatNumber } from '@/features/shopkit/format'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { usePublicSettings } from '@/ui/site'
import { cn } from '@/ui/utils'
import { REPORT_LINKS, SectionNav } from './SectionNav'

const time = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

/** Laporan > Riwayat Stok (`/admin/report/stock`), newest first. */
export default function StockHistory() {
  const table = useDataTable<StockHistoryRow>({ endpoint: '/api/admin/shopkit/stock-history', defaultSort: '-id' })
  const variationsOn = usePublicSettings()['shopkit.variations'] !== false
  const columns: Column<StockHistoryRow>[] = [
    { id: 'at', header: 'Waktu', cell: (row) => <span className="text-muted-foreground sm:whitespace-nowrap">{time.format(new Date(row.at))}</span> },
    { id: 'product', header: 'Produk', className: 'max-w-72', cell: (row) => <div className="min-w-0">
      {row.product_code
        ? <AdminLink className="block break-words font-medium hover:text-primary hover:underline sm:truncate" to={`/admin/product/edit/${row.product_code}`}>{row.product_name}</AdminLink>
        : <span className="block break-words font-medium sm:truncate">{row.product_name} <span className="font-normal text-muted-foreground">(dihapus)</span></span>}
      {(variationsOn || row.rule !== '*') && <p className="break-words text-xs text-muted-foreground sm:truncate">{row.rule === '*' ? 'Semua variasi' : row.rule}</p>}
    </div> },
    { id: 'change', header: 'Perubahan', cell: (row) => <span className={cn('tabular-nums font-medium', row.change > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive')}>{row.change > 0 ? '+' : ''}{formatNumber(row.change)}</span> },
    { id: 'final', header: 'Stok akhir', cell: (row) => <span className="tabular-nums">{formatNumber(row.final)}</span> },
    { id: 'reason', header: 'Keterangan', cell: (row) => <span>{STOCK_REASONS[row.reason] ?? row.reason}{row.ref ? ` · ${row.ref}` : ''}{row.actor ? <span className="text-muted-foreground"> · {row.actor}</span> : null}</span> },
  ]
  return <div className="space-y-6">
    <PageHeader title="Riwayat Stok" description="Setiap perubahan stok: siapa, kapan, dan mengapa." />
    <SectionNav links={REPORT_LINKS} label="Laporan" />
    <DataTable table={table} columns={columns} rowKey={(row) => row.id} mobileCards searchPlaceholder="Cari nama produk…" empty="Belum ada perubahan stok." />
  </div>
}
