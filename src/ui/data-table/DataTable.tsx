/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, PlusCircle, Search } from 'lucide-react'
import { PAGE_SIZES } from '@/features/list/contract'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import type { DataTableState } from './use-data-table'
import { t } from '@/locale'

export type Column<T> = {
  id: string
  header: ReactNode
  /** The id doubles as the server's sort key. */
  sortable?: boolean
  className?: string
  cell: (row: T) => ReactNode
}
export type Facet = { id: string; title: string; options: { value: string; label: string }[] }

function SortHeader({ column, active, descending, onSort }: { column: Column<unknown>; active: boolean; descending: boolean; onSort: () => void }) {
  const Icon = !active ? ChevronsUpDown : descending ? ArrowDown : ArrowUp
  return <Button variant="ghost" size="sm" className="-ml-2.5 h-8 data-[active=true]:text-foreground" data-active={active} onClick={onSort}>
    {column.header}<Icon className="size-3.5" />
  </Button>
}

function FacetFilter({ facet, selected, onChange }: { facet: Facet; selected: string[]; onChange: (values: string[]) => void }) {
  const labels = facet.options.filter((option) => selected.includes(option.value))
  return <Popover>
    <PopoverTrigger asChild>
      <Button variant="outline" size="sm" className="h-9 border-dashed"><PlusCircle />{facet.title}
        {labels.length > 0 && <>
          <span className="mx-1 h-4 w-px bg-border" />
          {labels.length > 2 ? <Badge variant="secondary">{t('{count} dipilih', { count: labels.length })}</Badge> : labels.map((option) => <Badge key={option.value} variant="secondary">{option.label}</Badge>)}
        </>}
      </Button>
    </PopoverTrigger>
    <PopoverContent align="start" className="w-48 p-1">
      {facet.options.map((option) => {
        const id = `facet-${facet.id}-${option.value}`
        const checked = selected.includes(option.value)
        return <label key={option.value} htmlFor={id} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground">
          <Checkbox id={id} checked={checked} onCheckedChange={() => onChange(checked ? selected.filter((value) => value !== option.value) : [...selected, option.value])} />{option.label}
        </label>
      })}
      {selected.length > 0 && <Button variant="ghost" size="sm" className="mt-1 w-full justify-center" onClick={() => onChange([])}>{t('Hapus filter')}</Button>}
    </PopoverContent>
  </Popover>
}

/**
 * Search box that waits for a pause in typing before it touches the URL. What the person types is never rewritten by the
 * URL: the trimmed text that comes back as `value` is our own echo (a trailing space or a letter typed since would be lost),
 * so only a different `value` (Reset, Back) replaces the text.
 */
function SearchBox({ value, placeholder, onSearch }: { value: string; placeholder: string; onSearch: (q: string) => void }) {
  const [text, setText] = useState(value)
  const sent = useRef(value)
  const search = useRef(onSearch)
  useEffect(() => { search.current = onSearch })
  useEffect(() => {
    if (value === sent.current) return
    sent.current = value
    setText(value)
  }, [value])
  useEffect(() => {
    const q = text.trim()
    if (q === sent.current) return
    const timer = setTimeout(() => { sent.current = q; search.current(q) }, 300)
    return () => clearTimeout(timer)
  }, [text])
  return <div className="relative w-full sm:w-64">
    <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
    <Input type="search" className="h-9 pl-8" value={text} placeholder={placeholder} aria-label={placeholder} onChange={(event) => setText(event.target.value)} />
  </div>
}

type Props<T> = {
  table: DataTableState<T>
  columns: Column<T>[]
  rowKey: (row: T) => string | number
  facets?: Facet[]
  /** Extra filter controls rendered beside the search box and facets. */
  toolbar?: ReactNode
  searchPlaceholder: string
  /** Last cell of each row, e.g. the ⋯ menu. */
  actions?: (row: T) => ReactNode
  empty?: string
  /** Shown instead of the table when there are no rows and no active search or filter (reuse `<EmptyState />`). */
  emptyState?: ReactNode
}

export function DataTable<T>({ table, columns, rowKey, facets = [], toolbar, searchPlaceholder, actions, empty = t('Tidak ada data.'), emptyState }: Props<T>) {
  const { state, effectiveSort, data, loading, error, update } = table
  // A new search box per reset: text typed but not sent yet goes too.
  const [resets, setResets] = useState(0)
  const total = data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / state.size))
  const filtered = state.q !== '' || Object.values(state.filters).some((values) => values.length > 0)

  // A shared link or a deletion can leave the URL past the last page.
  useEffect(() => { if (data && !loading && data.items.length === 0 && total > 0 && state.page > pages) update({ page: pages }) }, [data, loading, total, state.page, pages, update])

  const sortKey = effectiveSort.replace(/^-/, '')
  const descending = effectiveSort.startsWith('-')
  const from = total === 0 ? 0 : (state.page - 1) * state.size + 1
  const to = Math.min(total, state.page * state.size)

  const showEmptyState = Boolean(emptyState && data && data.items.length === 0 && !filtered)

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-2">
      <SearchBox key={resets} value={state.q} placeholder={searchPlaceholder} onSearch={(q) => update({ q })} />
      {facets.map((facet) => <FacetFilter key={facet.id} facet={facet} selected={state.filters[facet.id] ?? []} onChange={(values) => update({ filters: { ...state.filters, [facet.id]: values } })} />)}
      {toolbar}
      {filtered && <Button variant="ghost" size="sm" onClick={() => { setResets((count) => count + 1); update({ q: '', filters: Object.fromEntries(Object.keys(state.filters).map((id) => [id, []])) }) }}>{t('Atur ulang')}</Button>}
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {showEmptyState ? emptyState : <div className={`rounded-md border transition-opacity ${data && loading ? 'opacity-60' : ''}`} aria-busy={loading}>
      <Table>
        <TableHeader><TableRow>
          {columns.map((column) => <TableHead key={column.id} className={column.className} aria-sort={column.sortable && sortKey === column.id ? (descending ? 'descending' : 'ascending') : undefined}>
            {column.sortable
              ? <SortHeader column={column as Column<unknown>} active={sortKey === column.id} descending={descending} onSort={() => update({ sort: sortKey === column.id && !descending ? `-${column.id}` : column.id })} />
              : column.header}
          </TableHead>)}
          {actions && <TableHead className="w-10"><span className="sr-only">{t('Aksi')}</span></TableHead>}
        </TableRow></TableHeader>
        <TableBody>
          {!data && !error && Array.from({ length: 5 }, (_, i) => <TableRow key={i}>{columns.concat(actions ? [{ id: 'actions' } as Column<T>] : []).map((column) => <TableCell key={column.id}><Skeleton className="h-5 w-full max-w-40" /></TableCell>)}</TableRow>)}
          {data?.items.map((row) => <TableRow key={rowKey(row)}>
            {columns.map((column) => <TableCell key={column.id} className={column.className}>{column.cell(row)}</TableCell>)}
            {actions && <TableCell className="text-right">{actions(row)}</TableCell>}
          </TableRow>)}
          {data && data.items.length === 0 && <TableRow><TableCell colSpan={columns.length + (actions ? 1 : 0)} className="h-24 text-center text-muted-foreground">{filtered ? t('Tidak ada hasil yang cocok.') : empty}</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>}
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
      <div className="flex items-center gap-2">
        <label htmlFor="page-size">{t('Baris per halaman')}</label>
        <Select value={String(state.size)} onValueChange={(size) => update({ size: Number(size) })}>
          <SelectTrigger id="page-size" size="sm" className="w-[4.5rem]"><SelectValue /></SelectTrigger>
          <SelectContent>{[...PAGE_SIZES, ...(PAGE_SIZES.includes(state.size as never) ? [] : [state.size])].map((size) => <SelectItem key={size} value={String(size)}>{size}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-3">
        <span aria-live="polite">{t('{from}–{to} dari {total}', { from, to, total })}</span>
        <div className="flex gap-1">
          <Button variant="outline" size="icon" className="size-8" aria-label={t('Halaman sebelumnya')} disabled={state.page <= 1} onClick={() => update({ page: state.page - 1 })}><ChevronLeft /></Button>
          <Button variant="outline" size="icon" className="size-8" aria-label={t('Halaman berikutnya')} disabled={state.page >= pages} onClick={() => update({ page: state.page + 1 })}><ChevronRight /></Button>
        </div>
      </div>
    </div>
  </div>
}
