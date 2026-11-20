/** @jsxImportSource react */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { PackageX } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'
import { formatQuantity } from '@/features/ledger/document-format'
import type { ItemSummary } from '@/features/items/contract'

/** The home's low-stock card: inventory items at or below their reorder point. Nothing is shown when none is. */
export function StockCards() {
  const { data } = useQuery<{ items: ItemSummary[]; total: number }>({ queryKey: ['/api/items?stock=low&size=5&sort=on_hand'] })
  if (!data || data.total === 0) return null
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2 text-base"><PackageX className="size-4 text-destructive" />Stok menipis <span className="text-sm font-normal text-muted-foreground">({data.total} barang)</span></CardTitle></CardHeader>
    <CardContent>
      <ul className="divide-y text-sm">
        {data.items.map((item) => <li key={item.id} className="flex items-center justify-between gap-3 py-2">
          <Link className="truncate hover:underline" to={`/app/items?view=${item.id}`}>{item.name}</Link>
          <span className="whitespace-nowrap tabular-nums text-destructive">{formatQuantity(item.on_hand ?? 0)}{item.unit_name ? ` ${item.unit_name}` : ''} <span className="text-muted-foreground">/ {formatQuantity(item.reorder_point)}</span></span>
        </li>)}
      </ul>
      {data.total > data.items.length && <Link className="mt-2 inline-block text-sm hover:underline" to="/app/items?stock=low">Lihat semua</Link>}
    </CardContent>
  </Card>
}
