/** @jsxImportSource react */
import type { ReactNode } from 'react'
import { DetailDrawer, type useViewParam } from '@/ui/DetailDrawer'

/**
 * A list page's record in the starter's drawer, opened by `?view=<id>`; ↑ ↓ (J / K) step through the rows on screen.
 * Shared by Transaksi (receipts), Verifikasi transfer (requests), Beasiswa, and Data sekolah (years).
 */
export function ListDrawer({ view, rows, title, subtitle, status, actions, loading, error, wide, children }: {
  view: ReturnType<typeof useViewParam>
  rows: { id: number }[]
  title: ReactNode
  subtitle?: ReactNode
  status?: ReactNode
  actions?: ReactNode
  loading: boolean
  error?: string
  /** A wider drawer, for a table. */
  wide?: boolean
  children: ReactNode
}) {
  const index = rows.findIndex(row => String(row.id) === view.id)
  const step = (by: number) => { const row = rows[index + by]; return index >= 0 && row ? () => view.open(row.id) : undefined }
  return (
    <DetailDrawer open={view.id !== null} onOpenChange={(open) => { if (!open) view.close() }} title={title} subtitle={subtitle} status={status} actions={actions}
      wide={wide} loading={loading} error={!loading && !children ? error ?? 'Tidak ditemukan.' : null} onPrevious={step(-1)} onNext={step(1)}>
      {children}
    </DetailDrawer>
  )
}
