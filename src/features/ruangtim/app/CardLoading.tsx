/** @jsxImportSource react */
import { useEffect } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { Button } from '@/ui/components/button'
import type { CardSummary } from '../contract-tasks'
import { cardNavigation } from './navigation'

/** Summary is display-only: permissions and edit controls wait for card detail. */
export function CardLoading({ summary, onClose, neighbours, onOpen }: {
  summary?: CardSummary
  onClose: () => void
  neighbours?: { previous: number | null; next: number | null }
  onOpen?: (id: number) => void
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.target instanceof Element) || event.target.closest('input, textarea, select, [contenteditable="true"]')) return
      if (document.querySelector('[role="dialog"][data-state="open"], [data-radix-popper-content-wrapper]')) return
      const action = cardNavigation(event.key, neighbours)
      if (action === 'close') { event.preventDefault(); onClose() }
      else if (action && onOpen) { event.preventDefault(); onOpen(action) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onOpen, neighbours])
  return <aside data-slot="card-loading" role="dialog" aria-modal="false" aria-label={summary?.name ?? 'Tugas'} aria-busy="true"
    className="fixed inset-0 z-40 flex flex-col bg-background md:inset-y-0 md:right-0 md:left-auto md:w-[min(640px,100vw)] md:border-l md:shadow-2xl">
    <header className="flex items-center gap-1 border-b px-3 py-2">
      {onOpen && <><Button variant="ghost" size="icon" aria-label="Tugas sebelumnya (↑)" disabled={!neighbours?.previous} onClick={() => neighbours?.previous && onOpen(neighbours.previous)}><ChevronUp /></Button>
        <Button variant="ghost" size="icon" aria-label="Tugas berikutnya (↓)" disabled={!neighbours?.next} onClick={() => neighbours?.next && onOpen(neighbours.next)}><ChevronDown /></Button></>}
      <Button variant="ghost" size="icon" className="ml-auto" aria-label="Tutup (Esc)" onClick={onClose}><X /></Button>
    </header>
    <div className="flex flex-col gap-4 overflow-y-auto p-4 md:p-6">
      {summary && <>
        <h2 className="text-xl font-semibold break-words">{summary.name}</h2>
        <div className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
          {summary.checklist.total > 0 && <span>Ceklis {summary.checklist.completed}/{summary.checklist.total}</span>}
          <span>{summary.members.length} anggota</span><span>{summary.comments} komentar</span>
        </div>
      </>}
      <p role="status" className="text-sm text-muted-foreground">Memuat rincian tugas…</p>
      <div aria-hidden="true" className="flex flex-col gap-4"><div className="h-24 rounded-md bg-muted" /><div className="h-40 rounded-md bg-muted" /></div>
    </div>
  </aside>
}
