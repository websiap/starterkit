/** @jsxImportSource react */
import { Link } from 'react-router-dom'
import { formatQuantity } from '@/features/ledger/document-format'
import { formatDate, sourceLink, useMoney } from '@/features/ledger/app/ui'
import type { ReportColumn, ReportRow } from '@/ui/ReportTable'
import type { ItemMovements, StockMovement } from '../contract'

const SOURCE_LABEL: Record<string, string> = { bill: 'Tagihan', vendor_credit: 'Nota kredit pemasok', invoice: 'Faktur', sales_receipt: 'Kuitansi', credit_note: 'Nota kredit', adjustment: 'Penyesuaian stok', opening: 'Stok awal' }
const SOURCE_PATH: Record<string, string> = { bill: '/app/bills', vendor_credit: '/app/vendor-credits', invoice: '/app/invoices', sales_receipt: '/app/receipts', credit_note: '/app/credit-notes', adjustment: '/app/stock-adjustments' }

export const sourceLabel = (movement: Pick<StockMovement, 'source_type' | 'number'>) => `${SOURCE_LABEL[movement.source_type] ?? movement.source_type}${movement.number ? ` ${movement.number}` : ''}`
/** Where the document of a movement opens (null for opening stock). */
export const sourceHref = (movement: Pick<StockMovement, 'source_type' | 'source_id'>) => SOURCE_PATH[movement.source_type] ? `${SOURCE_PATH[movement.source_type]}?view=${movement.source_id}` : movement.source_type === 'opening' ? '/app/opening-balances' : sourceLink(movement.source_type, movement.source_id).href

/** The signed value a movement added to the stock. A revaluation has a value and no quantity. */
export const signedValue = (movement: Pick<StockMovement, 'direction' | 'total_cost'>) => (movement.direction === 'in' ? movement.total_cost : -movement.total_cost)

export const MOVEMENT_COLUMNS: ReportColumn[] = [
  { id: 'in', header: 'Masuk', width: '7rem' },
  { id: 'out', header: 'Keluar', width: '7rem' },
  { id: 'balance', header: 'Saldo jumlah', width: '8rem' },
  { id: 'value', header: 'Nilai', width: '9rem' },
  { id: 'value_after', header: 'Saldo nilai', width: '9.5rem' },
]

/** One item's movements as report rows: the opening balance, each movement, and the closing balance. */
export function movementRows(data: ItemMovements): ReportRow[] {
  const last = data.rows.at(-1)
  return [
    { id: 'opening', label: 'Saldo sebelum periode', kind: 'row', clickable: false, values: { balance: data.opening_qty, value_after: data.opening_value } },
    ...data.rows.map((m): ReportRow => ({
      id: `m${m.id}`, label: <span><span className="text-muted-foreground tabular-nums">{formatDate(m.date)}</span> · {sourceLabel(m)}</span>, text: `${m.date} ${sourceLabel(m)}`, clickable: false,
      values: { in: m.direction === 'in' && m.quantity > 0 ? m.quantity : null, out: m.direction === 'out' && m.quantity > 0 ? m.quantity : null, balance: m.qty_after, value: signedValue(m), value_after: m.value_after },
    })),
    { id: 'closing', label: 'Saldo akhir', kind: 'total', values: { balance: last?.qty_after ?? data.opening_qty, value_after: last?.value_after ?? data.opening_value } },
  ]
}

export const movementFormat = (format: (value: number) => string) => (value: number, column: ReportColumn) => (['in', 'out', 'balance'].includes(column.id) ? formatQuantity(value) : format(value))

/** A compact list of movements for a drawer: date, document, quantity change, and balance after. */
export function MovementList({ data }: { data: ItemMovements }) {
  const { format } = useMoney()
  if (data.rows.length === 0) return <p className="text-sm text-muted-foreground">Belum ada mutasi stok.</p>
  return <div className="space-y-2">
    <ul className="divide-y rounded-lg border text-sm">
      {[...data.rows].reverse().map((m) => {
        const href = sourceHref(m)
        return <li key={m.id} className="flex items-center justify-between gap-3 px-3 py-2">
          <div className="min-w-0">
            <p className="truncate">{href ? <Link className="hover:underline" to={href}>{sourceLabel(m)}</Link> : sourceLabel(m)}</p>
            <p className="text-xs text-muted-foreground">{formatDate(m.date)} · saldo {formatQuantity(m.qty_after)}</p>
          </div>
          <div className="text-right tabular-nums">
            <p className={m.direction === 'in' ? 'text-foreground' : 'text-muted-foreground'}>{m.quantity > 0 ? `${m.direction === 'in' ? '+' : '−'}${formatQuantity(m.quantity)}` : 'nilai'}</p>
            <p className="text-xs text-muted-foreground">{signedValue(m) > 0 ? '+' : signedValue(m) < 0 ? '−' : ''}{format(Math.abs(signedValue(m)))}</p>
          </div>
        </li>
      })}
    </ul>
    {data.truncated && <p className="text-xs text-muted-foreground">Menampilkan mutasi terbaru saja. Buka laporan Mutasi barang untuk selengkapnya.</p>}
  </div>
}
