/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Ban, CheckCircle2, Pencil, Trash2 } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DetailDrawer, DetailItem, DetailList } from '@/ui/DetailDrawer'
import { RowActions } from '@/ui/RowActions'
import { useMoney } from '@/features/ledger/app/ui'
import { ItemStockTab } from '@/features/inventory/app/ItemStockTab'
import { ITEM_KINDS, type Item } from '../contract'

/** One item: what it is, how it is sold and bought, and its accounts. */
export function ItemDrawer({ id, onClose, onEdit, onToggle, onDelete, onPrevious, onNext }: {
  id: number | null
  onClose: () => void
  onEdit: (item: Item) => void
  onToggle: (item: Item) => void
  onDelete: (item: Item) => void
  onPrevious?: () => void
  onNext?: () => void
}) {
  const { format } = useMoney()
  const { data, isPending, error, refetch } = useQuery<Item>({ queryKey: [`/api/items/${id}`], enabled: id !== null })
  const item = data && data.id === id ? data : undefined

  return <DetailDrawer open={id !== null} onOpenChange={(open) => { if (!open) onClose() }} wide
    loading={id !== null && isPending} error={error?.message} onRetry={() => void refetch()} onPrevious={onPrevious} onNext={onNext}
    title={item?.name ?? ''} subtitle={item ? [ITEM_KINDS[item.kind].label, item.code, item.category_name].filter(Boolean).join(' · ') : undefined}
    status={item && !item.active && <Badge variant="outline">Nonaktif</Badge>}
    actions={item && <>
      <Button size="sm" variant="outline" onClick={() => onEdit(item)}><Pencil />Ubah</Button>
      <RowActions label={`Aksi untuk ${item.name}`} actions={[{ label: item.active ? 'Nonaktifkan' : 'Aktifkan', icon: item.active ? Ban : CheckCircle2, onSelect: () => onToggle(item) }]}
        danger={[{ label: item.used > 0 ? 'Hapus (sudah dipakai transaksi)' : 'Hapus', icon: Trash2, onSelect: () => onDelete(item), disabled: item.used > 0 }]} />
    </>}
    tabs={item ? [{ id: 'detail', label: 'Detail', content: <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border p-4">
          <p className="text-xs text-muted-foreground">Harga jual</p>
          <p className="text-2xl font-semibold tabular-nums">{item.sellable ? format(item.sell_price) : '—'}</p>
          <p className="text-xs text-muted-foreground">{item.sellable ? item.sell_tax_name ?? 'Tanpa pajak' : 'Tidak dijual'}</p>
        </div>
        <div className="rounded-lg border p-4">
          <p className="text-xs text-muted-foreground">Harga beli</p>
          <p className="text-2xl font-semibold tabular-nums">{item.purchasable ? format(item.cost_price) : '—'}</p>
          <p className="text-xs text-muted-foreground">{item.purchasable ? item.purchase_tax_name ?? 'Tanpa pajak' : 'Tidak dibeli'}</p>
        </div>
      </div>
      <DetailList>
        <DetailItem label="Jenis">{ITEM_KINDS[item.kind].label}</DetailItem>
        <DetailItem label="Kode"><span className="font-mono">{item.code ?? '—'}</span></DetailItem>
        <DetailItem label="Kategori">{item.category_name ?? '—'}</DetailItem>
        <DetailItem label="Satuan">{item.unit_name ?? '—'}</DetailItem>
        <DetailItem label="Akun penjualan">{item.sell_account_name ?? '—'}</DetailItem>
        <DetailItem label="Akun pembelian">{item.cost_account_name ?? '—'}</DetailItem>
        <DetailItem label="Deskripsi penjualan" wide><span className="whitespace-pre-line">{item.sell_description || '—'}</span></DetailItem>
        <DetailItem label="Deskripsi pembelian" wide><span className="whitespace-pre-line">{item.purchase_description || '—'}</span></DetailItem>
        {item.kind === 'inventory' && <DetailItem label="Akun persediaan">{item.inventory_account_name ?? '—'}</DetailItem>}
        {item.kind === 'inventory' && <DetailItem label="Akun harga pokok">{item.cogs_account_name ?? '—'}</DetailItem>}
      </DetailList>
    </div> }, ...(item.kind === 'inventory' ? [{ id: 'stock', label: 'Stok', content: <ItemStockTab item={item} /> }] : [])] : undefined} />
}
