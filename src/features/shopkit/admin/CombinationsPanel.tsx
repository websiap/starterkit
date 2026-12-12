/** @jsxImportSource react */
import { AlertTriangle } from 'lucide-react'
import { formatNumber, priceRange, rupiah } from '@/features/shopkit/format'
import { summarize } from '@/features/shopkit/pricing'
import { previewRules, type Draft } from '@/features/shopkit/product-form'
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/card'

const MISSING = { price: 'tanpa harga', stock: 'tanpa stok', weight: 'tanpa berat' } as const

/** "Lihat seluruh kombinasi": what each combination resolves to now, and the combinations no rule covers. */
export function CombinationsPanel({ draft }: { draft: Draft }) {
  const summary = summarize(previewRules(draft))
  const gaps = (Object.keys(MISSING) as (keyof typeof MISSING)[]).filter((kind) => summary.uncovered[kind] > 0)
  return <Card className="gap-3 py-4">
    <CardHeader className="px-4"><CardTitle className="text-sm">Kombinasi ({summary.combos.length})</CardTitle>
      <p className="text-sm tabular-nums">{summary.priceRange ? priceRange(...summary.priceRange) : 'Belum ada harga'}</p>
    </CardHeader>
    <CardContent className="space-y-3 px-4">
      {gaps.length > 0 && <div role="status" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        <span>{gaps.map((kind) => `${summary.uncovered[kind]} kombinasi ${MISSING[kind]}`).join(', ')}. Tambahkan aturan yang cocok.</span>
      </div>}
      {summary.combos.length > 0 && <div className="max-h-96 overflow-auto rounded-md border">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-muted text-left text-muted-foreground"><tr>
            {draft.groups.length > 0 && <th className="px-2 py-1.5 font-medium">Variasi</th>}
            <th className="px-2 py-1.5 text-right font-medium">Harga</th>
            {draft.trackStock && <th className="px-2 py-1.5 text-right font-medium">Stok</th>}
            <th className="px-2 py-1.5 text-right font-medium">Berat</th>
          </tr></thead>
          <tbody>{summary.combos.map((c) => <tr key={c.combo.join('-') || 'one'} className="border-t">
            {draft.groups.length > 0 && <td className="px-2 py-1.5">{c.label}</td>}
            <td className={`px-2 py-1.5 text-right tabular-nums ${c.price === null ? 'text-destructive' : ''}`}>{c.price === null ? '–' : rupiah(c.price)}</td>
            {draft.trackStock && <td className={`px-2 py-1.5 text-right tabular-nums ${c.stockRule === null ? 'text-destructive' : ''}`}>{c.stock === null ? '–' : formatNumber(c.stock)}</td>}
            <td className={`px-2 py-1.5 text-right tabular-nums ${c.grams === null ? 'text-destructive' : ''}`}>{c.grams === null ? '–' : `${formatNumber(c.grams)} g`}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </CardContent>
  </Card>
}
