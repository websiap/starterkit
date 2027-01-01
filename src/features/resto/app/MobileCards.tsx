/** @jsxImportSource react */
import { useSyncExternalStore, type ReactNode } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'

const SMALL_SCREEN_QUERY = '(max-width: 639px)'

function subscribeSmallScreen(callback: () => void) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mql = window.matchMedia(SMALL_SCREEN_QUERY)
  mql.addEventListener('change', callback)
  return () => mql.removeEventListener('change', callback)
}

function getSmallScreenSnapshot() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia(SMALL_SCREEN_QUERY).matches
}

export function useIsSmallScreen() {
  return useSyncExternalStore(subscribeSmallScreen, getSmallScreenSnapshot, () => false)
}

export type CardField<T> = {
  id: string
  label: string
  className?: string
  /** Render label above a full-width value row on mobile (e.g. for role dropdown lists). */
  stacked?: boolean
  /** Hide this row on the mobile card when false (e.g. an empty optional reason). */
  show?: (row: T) => boolean
  cell: (row: T) => ReactNode
}

export type CardColumn<T> = {
  id: string
  header: ReactNode
  headerClassName?: string
  cellClassName?: string
  cell: (row: T) => ReactNode
}

/**
 * Shared responsive list for resto's hand-made tables: renders cards below `sm` (640 px)
 * and the exact desktop `<table>` from `sm` up. Only one view mounts at a time so IDs,
 * labels, and focus stops are never duplicated.
 */
export function ResponsiveTable<T>({
  rows,
  rowKey,
  columns,
  empty,
  cardTitle,
  cardSubtitle,
  actions,
  cardActions,
  cardFooter,
  cardFields,
  actionsHeader = 'Aksi',
  ariaLabel,
}: {
  rows: T[]
  rowKey: (row: T) => string | number
  columns: CardColumn<T>[]
  empty: ReactNode
  cardTitle: (row: T) => ReactNode
  cardSubtitle?: (row: T) => ReactNode
  /** Rendered in the desktop table's last cell and (unless `cardActions` or `cardFooter` is set) top-right of the mobile card. */
  actions?: (row: T) => ReactNode
  /** Overrides mobile card top-right actions when different from desktop. */
  cardActions?: (row: T) => ReactNode
  /** Mobile card bottom action row for wider text buttons. */
  cardFooter?: (row: T) => ReactNode
  cardFields: CardField<T>[]
  actionsHeader?: string
  ariaLabel?: string
}) {
  const isSmall = useIsSmallScreen()
  const hasDesktopActions = Boolean(actions)

  if (isSmall) {
    return <div data-slot="resto-mobile-cards" className="rounded-md border">
      {rows.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm break-words text-muted-foreground">{empty}</div>
      ) : (
        <ul role="list" className="divide-y" aria-label={ariaLabel}>
          {rows.map((row) => {
            const visibleFields = cardFields.filter((f) => (f.show ? f.show(row) : true))
            const topActions = cardActions ? cardActions(row) : !cardFooter ? actions?.(row) : undefined
            const footer = cardFooter?.(row)
            return <li key={rowKey(row)} data-slot="resto-mobile-card" className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-0.5 break-words text-sm">
                  {cardTitle(row)}
                  {cardSubtitle?.(row)}
                </div>
                {topActions && <div className="-mt-1 -mr-1.5 shrink-0">{topActions}</div>}
              </div>
              {visibleFields.length > 0 && (
                <dl className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] items-start gap-x-3 gap-y-2 text-sm">
                  {visibleFields.map((field) => field.stacked ? (
                    <div key={field.id} className="col-span-2 min-w-0 space-y-1.5 pt-1">
                      <dt className="text-xs text-muted-foreground">{field.label}</dt>
                      <dd className={`min-w-0 break-words [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:shrink [&_[data-slot=badge]]:whitespace-normal [&_[data-slot=badge]]:text-left [&_[data-slot=badge]]:leading-snug ${field.className ?? ''}`}>
                        {field.cell(row)}
                      </dd>
                    </div>
                  ) : (
                    <div key={field.id} className="contents">
                      <dt className="min-w-0 break-words pt-0.5 text-xs text-muted-foreground">{field.label}</dt>
                      <dd className={`min-w-0 break-words [&_[data-slot=badge]]:max-w-full [&_[data-slot=badge]]:shrink [&_[data-slot=badge]]:whitespace-normal [&_[data-slot=badge]]:text-left [&_[data-slot=badge]]:leading-snug ${field.className ?? ''}`}>
                        {field.cell(row)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {footer && <div className="flex flex-wrap items-center gap-2 pt-0.5">{footer}</div>}
            </li>
          })}
        </ul>
      )}
    </div>
  }

  return <Table aria-label={ariaLabel}>
    <TableHeader>
      <TableRow>
        {columns.map((col) => <TableHead key={col.id} className={col.headerClassName}>{col.header}</TableHead>)}
        {hasDesktopActions && <TableHead><span className="sr-only">{actionsHeader}</span></TableHead>}
      </TableRow>
    </TableHeader>
    <TableBody>
      {rows.length === 0 ? (
        <TableRow><TableCell colSpan={columns.length + (hasDesktopActions ? 1 : 0)} className="whitespace-normal py-6 text-center text-muted-foreground">{empty}</TableCell></TableRow>
      ) : rows.map((row) => (
        <TableRow key={rowKey(row)}>
          {columns.map((col) => <TableCell key={col.id} className={col.cellClassName}>{col.cell(row)}</TableCell>)}
          {hasDesktopActions && <TableCell className="text-right">{actions?.(row)}</TableCell>}
        </TableRow>
      ))}
    </TableBody>
  </Table>
}
