/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { ScrollText } from 'lucide-react'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import type { AuditRow } from '../contract'
import { useMe } from './me'

const EXTRA = ['action', 'cabang', 'user', 'from', 'to'] as const
const ANY = 'any'
const stamp = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

function Detail({ detail }: { detail: Record<string, unknown> }) {
  const entries = Object.entries(detail)
  if (entries.length === 0) return <span className="text-muted-foreground">–</span>
  return <span className="text-xs break-words wrap-anywhere text-muted-foreground">{entries.map(([key, value]) => `${key}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`).join(' · ')}</span>
}

const columns: Column<AuditRow>[] = [
  { id: 'at', header: 'Waktu', sortable: true, cell: row => <span className="whitespace-nowrap">{stamp.format(new Date(row.at))}</span> },
  { id: 'username', header: 'Pengguna', cell: row => row.username || '–' },
  { id: 'action', header: 'Aksi', cell: row => <span className="font-medium">{row.action}</span> },
  { id: 'branch', header: 'Cabang', cell: row => row.branchName ?? '–' },
  { id: 'detail', header: 'Rincian', className: 'max-w-96', cell: row => <Detail detail={row.detail} /> },
]

export default function Audit() {
  const { me, loading } = useMe()
  const table = useDataTable<AuditRow>({ endpoint: '/api/bimbel/audit', defaultSort: '-at', extra: EXTRA })
  const actions = useQuery<{ actions: string[] }>({ queryKey: ['/api/bimbel/audit/actions'], enabled: me?.role === 'pusat' })
  if (loading) return <Skeleton className="h-40 w-full" />
  if (me?.role !== 'pusat') return <EmptyState icon={ScrollText} title="Hanya untuk Admin Pusat" description="Log audit mencatat perubahan penting di semua cabang." />
  const { extra, setExtra } = table

  return (
    <div className="space-y-6">
      <PageHeader title="Log audit" description="Perubahan penting dan siapa yang melakukannya. Catatan tidak dapat diubah atau dihapus." />
      <div className="flex flex-wrap items-end gap-3">
        <Select value={extra.action || ANY} onValueChange={(value) => setExtra({ action: value === ANY ? '' : value })}>
          <SelectTrigger className="w-56" aria-label="Aksi"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ANY}>Semua aksi</SelectItem>{actions.data?.actions.map(action => <SelectItem key={action} value={action}>{action}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={extra.cabang || ANY} onValueChange={(value) => setExtra({ cabang: value === ANY ? '' : value })}>
          <SelectTrigger className="w-44" aria-label="Cabang"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ANY}>Semua cabang</SelectItem>{me.branches.map(branch => <SelectItem key={branch.id} value={String(branch.id)}>{branch.name}</SelectItem>)}</SelectContent>
        </Select>
        <Input className="w-40" placeholder="Username" aria-label="Username" defaultValue={extra.user} onBlur={(event) => setExtra({ user: event.target.value.trim() })} onKeyDown={(event) => { if (event.key === 'Enter') setExtra({ user: event.currentTarget.value.trim() }) }} />
        <Input type="date" className="w-40" aria-label="Dari tanggal" value={extra.from} onChange={(event) => setExtra({ from: event.target.value })} />
        <Input type="date" className="w-40" aria-label="Sampai tanggal" value={extra.to} onChange={(event) => setExtra({ to: event.target.value })} />
      </div>
      <DataTable table={table} columns={columns} rowKey={row => row.id} searchPlaceholder="Cari aksi atau rincian…" empty="Belum ada catatan." mobileCards />
    </div>
  )
}
