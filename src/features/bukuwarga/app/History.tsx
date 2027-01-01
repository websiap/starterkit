/** @jsxImportSource react */
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import type { AuditRow } from '../contract'

const when = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const columns: Column<AuditRow>[] = [
  { id: 'at', header: 'Waktu', sortable: true, cell: row => <span className="whitespace-nowrap text-muted-foreground">{when.format(new Date(row.at))}</span> },
  { id: 'action', header: 'Perubahan', cell: row => <div><div className="font-medium">{row.action}</div><div className="text-xs text-muted-foreground">{row.subject}</div></div> },
  { id: 'before', header: 'Sebelum', className: 'max-w-60 whitespace-normal', cell: row => row.before || '–' },
  { id: 'after', header: 'Sesudah', className: 'max-w-60 whitespace-normal', cell: row => row.after || '–' },
  { id: 'by', header: 'Oleh', cell: row => row.by },
]

export default function History() {
  const table = useDataTable<AuditRow>({ endpoint: '/api/bukuwarga/history', defaultSort: '-at' })
  return <div className="space-y-6">
    <PageHeader title="Riwayat" description="Pembatalan, perubahan tarif, tutup bulan, dan keputusan penting. Riwayat tidak bisa diubah." />
    <DataTable mobileCards table={table} columns={columns} rowKey={row => row.id} searchPlaceholder="Cari riwayat…" empty="Belum ada perubahan yang tercatat." />
  </div>
}
