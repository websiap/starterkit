/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Skeleton } from '@/ui/components/skeleton'
import { useMoney } from '@/features/ledger/app/ui'
import { formatQuantity } from '@/features/ledger/document-format'
import type { Item } from '@/features/items/contract'
import type { ItemMovements } from '../contract'
import { MovementList } from './StockMovements'

/** The "Stok" tab of an inventory item's drawer: what is on hand, its value and average, and the latest movements. */
export function ItemStockTab({ item }: { item: Item }) {
  const { format } = useMoney()
  const { data, isPending, error } = useQuery<ItemMovements>({ queryKey: [`/api/inventory/reports/movements?item=${item.id}&limit=50`] })
  const onHand = item.on_hand ?? 0
  const value = item.stock_value ?? 0
  const unit = item.unit_name ? ` ${item.unit_name}` : ''
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-lg border p-4">
        <p className="text-xs text-muted-foreground">Stok</p>
        <p className={`text-2xl font-semibold tabular-nums ${item.low_stock ? 'text-destructive' : ''}`}>{formatQuantity(onHand)}{unit}</p>
        <p className="text-xs text-muted-foreground">{item.reorder_point > 0 ? `${item.low_stock ? 'Menipis. ' : ''}Batas ${formatQuantity(item.reorder_point)}` : 'Tanpa batas stok menipis'}</p>
      </div>
      <div className="rounded-lg border p-4">
        <p className="text-xs text-muted-foreground">Harga rata-rata</p>
        <p className="text-2xl font-semibold tabular-nums">{onHand > 0 ? format(Math.round(value * 1000 / onHand)) : '—'}</p>
        <p className="text-xs text-muted-foreground">per satuan</p>
      </div>
      <div className="rounded-lg border p-4">
        <p className="text-xs text-muted-foreground">Nilai stok</p>
        <p className="text-2xl font-semibold tabular-nums">{format(value)}</p>
        <p className="text-xs text-muted-foreground">{item.inventory_account_name ?? ''}</p>
      </div>
    </div>
    <div className="flex items-center justify-between">
      <h3 className="text-sm font-semibold">Mutasi terbaru</h3>
      <Link className="text-sm hover:underline" to={`/app/reports/stock-movements?item=${item.id}`}>Mutasi lengkap</Link>
    </div>
    {isPending ? <Skeleton className="h-32 w-full" /> : error ? <p className="text-sm text-destructive">{error.message}</p> : <MovementList data={data} />}
  </div>
}
