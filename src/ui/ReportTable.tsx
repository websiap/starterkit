/** @jsxImportSource react */
import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

export type ReportColumn = {
  id: string
  header: ReactNode
  /** Text for copying (default: `header` when it is text). */
  label?: string
  /** CSS width of the column (amount columns default to 9rem). */
  width?: string
}

export type ReportRow = {
  id: string
  label: ReactNode
  /** Text for copying (default: `label` when it is text). */
  text?: string
  /** Shown in muted text before the label (an account code). */
  code?: string
  /** Amount per column id; missing or null is left blank. */
  values?: Record<string, number | null | undefined>
  /** `group` rows hold `children` and, expanded, end with a "Total …" line carrying their values. */
  kind?: 'group' | 'row' | 'total' | 'note'
  children?: ReportRow[]
  /** A group starts collapsed. */
  collapsed?: boolean
  /** Whether clicking this row's amounts does something (default: every row with a value, when onCellClick is set). */
  clickable?: boolean
}

/**
 * A financial statement: rows nested by depth, groups that collapse to their total, "Total …" lines, a grand total,
 * amounts right-aligned with tabular digits. The header and the first column stay in view while scrolling. Clicking
 * an amount calls `onCellClick` (drill down to the ledger). `format` writes the amounts (negatives in parentheses,
 * as statements usually do, is the caller's choice).
 */
export function ReportTable({ columns, rows, format, onCellClick, labelHeader = t('Akun'), totalPrefix = t('Total'), empty = t('Tidak ada data untuk periode ini.'), className }: {
  columns: ReportColumn[]
  rows: ReportRow[]
  format: (value: number, column: ReportColumn) => string
  onCellClick?: (row: ReportRow, column: ReportColumn) => void
  labelHeader?: ReactNode
  totalPrefix?: string
  empty?: ReactNode
  className?: string
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const isOpen = (row: ReportRow) => open[row.id] ?? !row.collapsed

  function line(row: ReportRow, depth: number, options: { total?: boolean; group?: boolean } = {}): ReactNode {
    const strong = options.total || row.kind === 'total'
    const values = options.group && isOpen(row) ? undefined : row.values
    const clickable = !!onCellClick && row.clickable !== false && !options.group
    return <tr key={`${row.id}${options.total ? ':total' : ''}`} className={cn('border-b last:border-b-0', row.kind === 'total' && 'border-t-2 border-t-foreground/30 bg-muted/40', options.total && 'border-t')}>
      <th scope="row" className={cn('sticky left-0 z-[1] bg-background py-2 pr-4 text-left font-normal', row.kind === 'total' && 'bg-muted/40', strong && 'font-semibold', options.group && 'font-medium')}
        style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {options.group && <button type="button" className="rounded p-0.5 text-muted-foreground hover:text-foreground print:hidden" aria-expanded={isOpen(row)}
            aria-label={isOpen(row) ? t('Lipat') : t('Buka')} onClick={() => setOpen({ ...open, [row.id]: !isOpen(row) })}>
            {isOpen(row) ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>}
          {row.code && !options.total && <span className="text-muted-foreground tabular-nums whitespace-nowrap">{row.code}</span>}
          <span className="truncate">{options.total ? `${totalPrefix} ${row.text ?? (typeof row.label === 'string' ? row.label : '')}` : row.label}</span>
        </span>
      </th>
      {columns.map((column) => {
        const value = values?.[column.id]
        const text = value === null || value === undefined ? '' : format(value, column)
        return <td key={column.id} className={cn('px-3 py-2 text-right whitespace-nowrap tabular-nums', strong && 'font-semibold', value !== null && value !== undefined && value < 0 && 'text-destructive')}>
          {text && clickable && (row.kind !== 'group' || options.total)
            ? <button type="button" onClick={() => onCellClick!(row, column)} className="rounded hover:text-primary hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">{text}</button>
            : text}
        </td>
      })}
    </tr>
  }

  function render(list: ReportRow[], depth: number): ReactNode[] {
    return list.flatMap((row): ReactNode[] => {
      if (row.kind === 'note') return [<tr key={row.id}><td colSpan={columns.length + 1} className="px-3 py-2 text-xs text-muted-foreground" style={{ paddingLeft: `${0.75 + depth * 1.25}rem` }}>{row.label}</td></tr>]
      if (row.kind !== 'group') return [line(row, depth)]
      if (!isOpen(row)) return [line(row, depth, { group: true })]
      return [line(row, depth, { group: true }), ...render(row.children ?? [], depth + 1), ...(row.values ? [line(row, depth, { total: true })] : [])]
    })
  }

  if (!rows.length) return <div className={cn('rounded-lg border border-dashed px-6 py-12 text-center text-sm text-muted-foreground', className)}>{empty}</div>

  return <div className={cn('overflow-x-auto rounded-lg border print:overflow-visible print:border-0', className)}>
    <table className="w-full border-collapse text-sm">
      <colgroup>
        <col />
        {columns.map((column) => <col key={column.id} style={{ width: column.width ?? '9rem' }} />)}
      </colgroup>
      <thead className="sticky top-0 z-[2] bg-muted/70 text-xs text-muted-foreground backdrop-blur print:static">
        <tr className="border-b">
          <th scope="col" className="sticky left-0 bg-muted/70 px-3 py-2 text-left font-medium">{labelHeader}</th>
          {columns.map((column) => <th key={column.id} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">{column.header}</th>)}
        </tr>
      </thead>
      <tbody>{render(rows, 0)}</tbody>
    </table>
  </div>
}

/** The statement as cells for CopyTsv: indentation as leading spaces, group totals included, amounts formatted. */
export function reportCells(columns: ReportColumn[], rows: ReportRow[], format: (value: number, column: ReportColumn) => string, labelHeader = t('Akun'), totalPrefix = t('Total')): string[][] {
  const text = (row: ReportRow) => row.text ?? (typeof row.label === 'string' ? row.label : row.id)
  const cells: string[][] = [[labelHeader, ...columns.map((column) => column.label ?? (typeof column.header === 'string' ? column.header : column.id))]]
  const amounts = (row: ReportRow) => columns.map((column) => {
    const value = row.values?.[column.id]
    return value === null || value === undefined ? '' : format(value, column)
  })
  const walk = (list: ReportRow[], depth: number) => {
    for (const row of list) {
      const indent = '  '.repeat(depth)
      if (row.kind === 'note') continue
      if (row.kind === 'group') {
        cells.push([indent + text(row), ...columns.map(() => '')])
        walk(row.children ?? [], depth + 1)
        if (row.values) cells.push([`${indent}${totalPrefix} ${text(row)}`, ...amounts(row)])
      } else cells.push([indent + (row.code ? `${row.code} ` : '') + text(row), ...amounts(row)])
    }
  }
  walk(rows, 0)
  return cells
}
