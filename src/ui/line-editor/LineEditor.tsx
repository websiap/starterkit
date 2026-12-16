/** @jsxImportSource react */
import { useEffect, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { parsePaste } from '@/ui/paste/parse'
import { useIsMobile } from '@/ui/use-mobile'
import { cn } from '@/ui/utils'
import { t } from '@/locale'

/** A row needs a stable `key` (made by `newRow`), so React keeps each row's inputs while rows move. */
export type LineRow = { key: string }

export type LineColumn<T extends LineRow> = {
  id: string
  header: ReactNode
  /** A CSS grid track: `minmax(14rem, 2fr)`, `8rem` (default `minmax(8rem, 1fr)`). */
  width?: string
  align?: 'left' | 'right'
  /** The cell's editor. `update` merges a patch into the row. */
  cell: (row: T, update: (patch: Partial<T>) => void, index: number) => ReactNode
  /** The label on a phone, where each row is a card (default: `header` when it is text). */
  label?: string
  /** Leave the column out of the card on a phone (a running number, say). */
  hideOnCard?: boolean
  /** On a phone, span the card's full width (descriptions, pickers). */
  wideOnCard?: boolean
}

export type PasteTarget = { row: number; column: number }

const FOCUSABLE = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]):not([tabindex="-1"])'

/**
 * Editable rows of a document (journal lines, invoice items). Each cell holds whatever editor its column gives (a
 * Combobox, a NumberInput). Tab moves through the cells in reading order; Enter moves down the column and adds a row
 * at the end; Ctrl/⌘+Backspace removes the row; Alt+↑/↓ or the handle moves it. Pasting text with several cells or
 * lines calls `onPasteRows` with the parsed cells and where the paste landed, so the page fills the rows. Below the
 * `md` breakpoint each row is a card. At least `minRows` rows are always shown (empty ones are added).
 */
export function LineEditor<T extends LineRow>({ rows, onChange, columns, newRow, minRows = 1, onPasteRows, footer, numbered = true, addLabel = t('Tambah baris'), invalid, className }: {
  rows: T[]
  onChange: (rows: T[]) => void
  columns: LineColumn<T>[]
  newRow: () => T
  minRows?: number
  onPasteRows?: (cells: string[][], at: PasteTarget) => void
  /** Under the rows, aligned right (totals). */
  footer?: ReactNode
  numbered?: boolean
  addLabel?: string
  /** Row keys to outline in red (a server error on that line). */
  invalid?: ReadonlySet<string>
  className?: string
}) {
  const mobile = useIsMobile()
  const grid = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)

  // Pad to minRows once (in an effect, so the new rows keep their keys across renders).
  useEffect(() => {
    if (rows.length < minRows) onChange([...rows, ...Array.from({ length: minRows - rows.length }, newRow)])
  }, [rows.length, minRows])
  const shown = rows
  const commit = (next: T[]) => onChange(next)
  const update = (index: number) => (patch: Partial<T>) => commit(shown.map((row, i) => i === index ? { ...row, ...patch } : row))
  const remove = (index: number) => {
    const next = shown.filter((_, i) => i !== index)
    commit(next.length >= minRows ? next : [...next, ...Array.from({ length: minRows - next.length }, newRow)])
  }
  const move = (from: number, to: number) => {
    if (to < 0 || to >= shown.length || from === to) return
    const next = [...shown]
    const [row] = next.splice(from, 1)
    next.splice(to, 0, row!)
    commit(next)
  }

  function focusCell(row: number, column: number) {
    requestAnimationFrame(() => {
      grid.current?.querySelector<HTMLElement>(`[data-cell="${row}:${column}"]`)?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    })
  }

  function cellOf(target: EventTarget | null): PasteTarget | null {
    const cell = (target as HTMLElement | null)?.closest<HTMLElement>('[data-cell]')
    if (!cell) return null
    const [row, column] = cell.dataset.cell!.split(':').map(Number)
    return { row: row!, column: column! }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented) return // a cell's own editor used the key (an open picker)
    const at = cellOf(event.target)
    if (!at) return
    const tag = (event.target as HTMLElement).tagName
    if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && tag !== 'TEXTAREA') {
      event.preventDefault()
      if (at.row === shown.length - 1) commit([...shown, newRow()])
      focusCell(at.row + 1, at.column)
    } else if (event.key === 'Backspace' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      remove(at.row)
      focusCell(Math.max(0, Math.min(at.row, shown.length - 2)), at.column)
    } else if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault()
      const to = at.row + (event.key === 'ArrowUp' ? -1 : 1)
      move(at.row, to)
      focusCell(Math.max(0, Math.min(shown.length - 1, to)), at.column)
    }
  }

  function onPaste(event: ClipboardEvent<HTMLDivElement>) {
    if (!onPasteRows) return
    const text = event.clipboardData.getData('text/plain')
    if (!/[\t\n]/.test(text.replace(/\r?\n$/, ''))) return // one value: let the field take it
    const at = cellOf(event.target)
    if (!at) return
    event.preventDefault()
    const cells = parsePaste(text)
    if (cells.length) onPasteRows(cells, at)
  }

  function onDrop(event: DragEvent, index: number) {
    event.preventDefault()
    if (dragging !== null) move(dragging, index)
    setDragging(null)
  }

  const add = () => { commit([...shown, newRow()]); focusCell(shown.length, 0) }

  if (mobile) {
    return <div ref={grid} onKeyDown={onKeyDown} onPaste={onPaste} className={cn('space-y-3', className)}>
      {shown.map((row, index) => <div key={row.key} className={cn('space-y-3 rounded-lg border p-3', invalid?.has(row.key) && 'border-destructive')}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{t('Baris {number}', { number: index + 1 })}</span>
          <div className="flex gap-1">
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('Naikkan')} disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp /></Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t('Hapus baris')} onClick={() => remove(index)}><Trash2 /></Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {columns.map((column, c) => column.hideOnCard ? null : <label key={column.id} data-cell={`${index}:${c}`} className={cn('min-w-0 space-y-1', column.wideOnCard && 'col-span-2')}>
            <span className="text-xs text-muted-foreground">{column.label ?? (typeof column.header === 'string' ? column.header : column.id)}</span>
            {column.cell(row, update(index), index)}
          </label>)}
        </div>
      </div>)}
      <Button type="button" variant="outline" className="w-full" onClick={add}><Plus />{addLabel}</Button>
      {footer && <div className="flex justify-end">{footer}</div>}
    </div>
  }

  const template = [numbered ? '2.5rem' : '1.5rem', ...columns.map((column) => column.width ?? 'minmax(8rem, 1fr)'), '2.5rem'].join(' ')
  return <div className={cn('space-y-3', className)}>
    <div className="overflow-x-auto rounded-lg border">
      <div ref={grid} role="grid" aria-rowcount={shown.length} onKeyDown={onKeyDown} onPaste={onPaste} className="min-w-fit">
        <div role="row" className="grid items-center gap-2 border-b bg-muted/50 px-2 py-2 text-xs font-medium text-muted-foreground" style={{ gridTemplateColumns: template }}>
          <div role="columnheader" className="text-center">{numbered ? '#' : ''}</div>
          {columns.map((column) => <div key={column.id} role="columnheader" className={cn(column.align === 'right' && 'text-right')}>{column.header}</div>)}
          <div role="columnheader"><span className="sr-only">{t('Aksi')}</span></div>
        </div>
        {shown.map((row, index) => <div key={row.key} role="row" draggable={dragging === index}
          onDragOver={(event) => { if (dragging !== null) event.preventDefault() }} onDrop={(event) => onDrop(event, index)} onDragEnd={() => setDragging(null)}
          className={cn('group grid items-start gap-2 border-b px-2 py-1.5 last:border-b-0', dragging === index && 'opacity-50', invalid?.has(row.key) && 'bg-destructive/5 outline outline-1 -outline-offset-1 outline-destructive')}
          style={{ gridTemplateColumns: template }}>
          <div className="flex h-9 items-center justify-center text-xs text-muted-foreground">
            <span className="cursor-grab" title={t('Seret untuk memindah (Alt+↑/↓)')} onMouseDown={() => setDragging(index)} onMouseUp={() => setDragging(null)}>
              {numbered && <span className="group-hover:hidden">{index + 1}</span>}
              <GripVertical className={cn('size-4', numbered && 'hidden group-hover:block')} />
            </span>
          </div>
          {columns.map((column, c) => <div key={column.id} role="gridcell" data-cell={`${index}:${c}`} className={cn('min-w-0', column.align === 'right' && 'text-right')}>
            {column.cell(row, update(index), index)}
          </div>)}
          <div className="flex h-9 items-center justify-center">
            <Button type="button" size="icon-sm" variant="ghost" tabIndex={-1} aria-label={t('Hapus baris (Ctrl+Backspace)')} onClick={() => remove(index)}
              className="text-muted-foreground opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100"><Trash2 /></Button>
          </div>
        </div>)}
      </div>
    </div>
    <div className="flex flex-wrap items-start justify-between gap-4">
      <Button type="button" variant="outline" size="sm" onClick={add}><Plus />{addLabel}</Button>
      {footer}
    </div>
  </div>
}

/** A short random key for a new row. */
export function rowKey(): string {
  return Math.random().toString(36).slice(2, 10)
}
