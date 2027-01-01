/** @jsxImportSource react */
// Pelanggan (`/admin/customer?type=`; Berdu's `/admin/customers` redirects): tabs Semua / Bisa Login / Tamu / Manual, search, Total Belanja.
import { affiliateOpen, allowed, pointsOn, pointsOpen, useAffiliateState, usePointsState } from '../access-client'
import { Link } from 'react-router-dom'
import { Eye, Pencil, Plus } from 'lucide-react'
import { CUSTOMER_TABS, CUSTOMER_TYPE_LABELS, type CustomerSummary } from '@/features/shopkit/customer'
import { rupiah } from '@/features/shopkit/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { ExportMenu } from './ExportMenu'
import { CUSTOMER_LINKS, SectionNav } from './SectionNav'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })
const columns: Column<CustomerSummary>[] = [
  { id: 'name', header: 'Pelanggan', sortable: true, className: 'max-w-80', cell: (c) => <div className="min-w-0">
    <Link className="block break-words font-medium hover:text-primary hover:underline sm:truncate" to={`/admin/customer/${c.code}/detail`}>{c.name}</Link>
    <p className="break-words text-xs text-muted-foreground sm:truncate">{[c.email, c.phone].filter(Boolean).join(' · ') || '–'}</p>
  </div> },
  { id: 'type', header: 'Tipe', cell: (c) => <Badge variant={c.type === 'login' ? 'default' : 'secondary'}>{CUSTOMER_TYPE_LABELS[c.type]}</Badge> },
  { id: 'order_count', header: 'Order', sortable: true, cell: (c) => <span className="tabular-nums">{c.order_count}</span> },
  { id: 'total_spent', header: 'Total Belanja', sortable: true, cell: (c) => <span className="tabular-nums sm:whitespace-nowrap">{rupiah(c.total_spent)}</span> },
  { id: 'created_at', header: 'Terdaftar', sortable: true, cell: (c) => <span className="text-muted-foreground sm:whitespace-nowrap">{date.format(new Date(c.created_at))}</span> },
]

export default function CustomerList() {
  usePointsState()
  useAffiliateState()
  const table = useDataTable<CustomerSummary>({ endpoint: '/api/admin/shopkit/customers', facets: [], defaultSort: '-created_at', extra: ['type'] as const })
  const type = table.extra.type ?? ''
  const exportFiles = [
    { kind: 'customers', label: 'Semua pelanggan' },
    ...(pointsOn() ? [{ kind: 'points', label: 'Riwayat Poin' }] : []),
  ]
  return <div className="space-y-6">
    <PageHeader title="Pelanggan" description="Pembeli yang pernah checkout (Tamu), yang punya akun (Bisa Login), dan yang ditambahkan staf (Manual)."
      actions={<><ExportMenu files={exportFiles} />{allowed('customer.edit') && <Button asChild><Link to="/admin/customer/new"><Plus />Tambah Pelanggan</Link></Button>}</>} />
    {(pointsOpen() || affiliateOpen()) && <SectionNav links={CUSTOMER_LINKS} label="Pelanggan" />}
    <div role="tablist" aria-label="Tipe pelanggan" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
      {CUSTOMER_TABS.map((t) => <Button key={t.value} role="tab" aria-selected={type === t.value} size="sm" className="shrink-0"
        variant={type === t.value ? 'secondary' : 'ghost'} onClick={() => table.setExtra({ type: t.value })}>{t.label}</Button>)}
    </div>
    <DataTable table={table} columns={columns} rowKey={(c) => c.id} mobileCards searchPlaceholder="Cari nama, email, telepon, tag…" empty="Belum ada pelanggan di sini."
      actions={(c) => <RowActions label={`Aksi untuk ${c.name}`} actions={[
        { label: 'Lihat detail', icon: Eye, to: `/admin/customer/${c.code}/detail` }, { label: 'Edit', icon: Pencil, hidden: !allowed('customer.edit'), to: `/admin/customer/${c.code}/edit` }]} />} />
  </div>
}
