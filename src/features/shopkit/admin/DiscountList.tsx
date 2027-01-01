/** @jsxImportSource react */
// Diskon (`/admin/discount`): kupon (with a code) and automatic discounts, their period, usage, and status.
import { allowed } from '../access-client'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { StoredDiscount } from '@/features/shopkit/discount-form'
import { DISCOUNT_TYPE_LABELS } from '@/features/shopkit/discounts'
import { formatNumber, rupiah } from '@/features/shopkit/format'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'

const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' })

/** "10% (maks. Rp20.000)", "Rp5.000 per produk", "Gratis Ongkir". */
export function discountValue(d: Pick<StoredDiscount, 'type' | 'value' | 'maxAmount'>): string {
  const max = d.maxAmount ? ` (maks. ${rupiah(d.maxAmount)})` : ''
  switch (d.type) {
    case 'amount': return rupiah(d.value)
    case 'percent': return `${d.value}%${max}`
    case 'per_item': return `${rupiah(d.value)} per produk`
    case 'free_product': return 'Produk gratis'
    case 'free_shipping': return `Gratis Ongkir${max}`
    case 'shipping_amount': return `Ongkir −${rupiah(d.value)}`
    case 'shipping_percent': return `Ongkir −${d.value}%${max}`
  }
}

export function discountStatus(d: StoredDiscount, now: number): { label: string; variant: 'default' | 'secondary' | 'outline' } {
  if (!d.active) return { label: 'Nonaktif', variant: 'outline' }
  if (d.startsAt !== null && now < d.startsAt) return { label: 'Terjadwal', variant: 'secondary' }
  if (d.endsAt !== null && now >= d.endsAt) return { label: 'Berakhir', variant: 'outline' }
  if (d.maxUses !== null && d.uses >= d.maxUses) return { label: 'Kuota habis', variant: 'outline' }
  return { label: 'Aktif', variant: 'default' }
}

export default function DiscountList() {
  const table = useDataTable<StoredDiscount>({ endpoint: '/api/admin/shopkit/discounts', facets: [], defaultSort: '-created_at' })
  const [deleting, setDeleting] = useState<StoredDiscount | null>(null)
  const now = Date.now()
  const columns: Column<StoredDiscount>[] = [
    { id: 'name', header: 'Diskon', sortable: true, className: 'max-w-80', cell: (d) => <div className="min-w-0">
      <Link className="block break-words font-medium hover:text-primary hover:underline sm:truncate" to={`/admin/discount/edit/${d.publicId}`}>{d.name}</Link>
      <p className="break-words text-xs text-muted-foreground sm:truncate">{d.code ? <>Kupon <span className="font-mono">{d.code}</span></> : 'Otomatis'} · {DISCOUNT_TYPE_LABELS[d.type]}</p>
    </div> },
    { id: 'value', header: 'Nilai', cell: (d) => <span className="sm:whitespace-nowrap">{discountValue(d)}</span> },
    { id: 'period', header: 'Periode', cell: (d) => <span className="text-xs text-muted-foreground sm:whitespace-nowrap">
      {d.startsAt === null && d.endsAt === null ? 'Selalu' : `${d.startsAt === null ? '…' : date.format(d.startsAt)} – ${d.endsAt === null ? '…' : date.format(d.endsAt)}`}</span> },
    { id: 'uses', header: 'Dipakai', cell: (d) => <span className="tabular-nums">{formatNumber(d.uses)}{d.maxUses !== null && ` / ${formatNumber(d.maxUses)}`}</span> },
    { id: 'status', header: 'Status', cell: (d) => { const s = discountStatus(d, now); return <Badge variant={s.variant}>{s.label}</Badge> } },
  ]
  return <div className="space-y-6">
    <PageHeader title="Diskon" description="Kupon dengan kode, dan diskon otomatis yang berlaku sendiri saat syaratnya terpenuhi."
      actions={allowed('discount.edit') && <Button asChild><Link to="/admin/discount/new"><Plus />Tambah Diskon</Link></Button>} />
    <DataTable table={table} columns={columns} rowKey={(d) => d.id} mobileCards searchPlaceholder="Cari nama, kode kupon, tag…" empty="Belum ada diskon."
      actions={(d) => <RowActions label={`Aksi untuk ${d.name}`} actions={[{ label: allowed('discount.edit') ? 'Edit' : 'Lihat', icon: Pencil, to: `/admin/discount/edit/${d.publicId}` }]}
        danger={[{ label: 'Hapus', icon: Trash2, hidden: !allowed('discount.delete'), onSelect: () => setDeleting(d) }]} />} />
    <ConfirmDialog open={!!deleting} onOpenChange={(open) => { if (!open) setDeleting(null) }} destructive confirmLabel="Hapus"
      title={`Hapus diskon ${deleting?.name ?? ''}?`} description="Pesanan yang sudah memakainya tetap menyimpan nama dan potongannya."
      onConfirm={async () => { await request(`/api/admin/shopkit/discounts/${deleting!.publicId}`, 'DELETE'); toast.success('Diskon dihapus.') }} />
  </div>
}
