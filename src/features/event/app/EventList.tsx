/** @jsxImportSource react */
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, CalendarDays, Copy, MapPin, Plus, Repeat, Search, Settings2, Ticket, Trash2, Video } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import type { EventDetail, EventSummary, EventTab } from '../contract'
import { CreateEventDialog } from './CreateEventDialog'
import { errorMessage, EventStatusBadge, formatDay, formatTime, useCanManage } from './format'
import { TIMEZONES } from '../recurrence'

const TABS: { id: EventTab; label: string; empty: string }[] = [
  { id: 'mendatang', label: 'Mendatang', empty: 'Belum ada acara mendatang' },
  { id: 'berakhir', label: 'Berakhir', empty: 'Belum ada acara yang berakhir' },
  { id: 'arsip', label: 'Arsip', empty: 'Belum ada acara yang diarsipkan' },
]

/** The event list (SPEC: "Event list"): tabs, search, cards, and the create dialog. */
export default function EventList() {
  const canManage = useCanManage()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.id === params.get('tab')) ?? TABS[0]!
  const q = params.get('q') ?? ''
  const [search, setSearch] = useState(q)
  const [creating, setCreating] = useState(params.get('buat') === '1')
  const [removing, setRemoving] = useState<EventSummary | null>(null)
  const query = new URLSearchParams({ tab: tab.id, ...(q ? { q } : {}) })
  const { data, error } = useQuery<EventSummary[]>({ queryKey: [`/api/acara?${query}`] })

  useEffect(() => {
    if (search.trim() === q) return
    const timer = setTimeout(() => setParams((p) => { const next = new URLSearchParams(p); if (search.trim()) next.set('q', search.trim()); else next.delete('q'); return next }, { replace: true }), 300)
    return () => clearTimeout(timer)
  }, [search, q, setParams])

  async function act(path: string, body: unknown, success: string) {
    try { return await request<EventDetail>(path, 'POST', body).then((r) => { toast.success(success); return r }) }
    catch (failure) { toast.error(errorMessage(failure)) }
  }

  return <div className="space-y-6">
    <PageHeader title="Acara" description="Semua acara Anda: yang akan datang, yang sudah berakhir, dan arsip."
      actions={canManage && <Button onClick={() => setCreating(true)}><Plus />Buat acara</Button>} />

    <div className="flex flex-wrap items-center justify-between gap-3">
      <Tabs value={tab.id} onValueChange={(value) => setParams(value === 'mendatang' ? (q ? { q } : {}) : { tab: value, ...(q ? { q } : {}) })}>
        <TabsList>{TABS.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}</TabsList>
      </Tabs>
      <div className="relative w-full sm:w-64">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" className="h-9 pl-8" value={search} placeholder="Cari nama acara…" aria-label="Cari nama acara" onChange={(e) => setSearch(e.target.value)} />
      </div>
    </div>

    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error.message}</AlertDescription></Alert>}
    {!data && !error && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div>}
    {data && data.length === 0 && <EmptyState icon={CalendarDays} title={q ? 'Tidak ada acara yang cocok.' : tab.empty}
      description={q ? 'Coba kata kunci lain.' : 'Acara yang Anda buat akan tampil di sini.'}
      action={canManage && tab.id === 'mendatang' && !q && <Button onClick={() => setCreating(true)}><Plus />Buat acara</Button>} />}
    {data && data.length > 0 && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {data.map((event) => <EventCard key={event.id} event={event} actions={<RowActions label={`Aksi untuk ${event.title}`}
        actions={[
          { label: 'Kelola acara', icon: Settings2, to: `/app/acara/${event.id}` },
          { label: 'Duplikat', icon: Copy, hidden: !canManage, onSelect: () => void act(`/api/admin/acara/${event.id}/duplikat`, undefined, 'Acara diduplikat sebagai draf.').then((copy) => copy && navigate(`/app/acara/${copy.id}`)) },
          { label: 'Arsipkan', icon: Archive, hidden: !canManage || event.status === 'archived', onSelect: () => void act(`/api/admin/acara/${event.id}/status`, { status: 'archived' }, 'Acara diarsipkan.') },
          { label: 'Pulihkan sebagai draf', icon: ArchiveRestore, hidden: !canManage || event.status !== 'archived', onSelect: () => void act(`/api/admin/acara/${event.id}/status`, { status: 'draft' }, 'Acara dipulihkan sebagai draf.') },
        ]}
        danger={canManage ? [{ label: 'Hapus acara', icon: Trash2, onSelect: () => setRemoving(event) }] : []} />} />)}
    </div>}

    <CreateEventDialog open={creating} onOpenChange={setCreating} />
    <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
      title={`Hapus “${removing?.title ?? ''}”?`} description="Acara, jadwal, dan tiketnya dihapus permanen. Untuk menyembunyikannya saja, arsipkan."
      onConfirm={async () => { if (removing) { await request(`/api/admin/acara/${removing.id}`, 'DELETE'); toast.success('Acara dihapus.') } }} />
  </div>
}

function EventCard({ event, actions }: { event: EventSummary; actions: ReactNode }) {
  const when = event.next_starts_at
    ? `${formatDay(event.next_starts_at, event.timezone)} · ${formatTime(event.next_starts_at, event.timezone)} ${TIMEZONES[event.timezone].label}`
    : 'Belum ada tanggal'
  return <div className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md">
    <div className="flex h-24 items-end bg-gradient-to-br from-primary/25 via-primary/10 to-accent p-3">
      <EventStatusBadge event={event} />
    </div>
    <div className="flex flex-1 flex-col gap-3 p-4">
      <div className="flex items-start justify-between gap-2">
        <Link to={`/app/acara/${event.id}`} className="font-semibold leading-snug after:absolute after:inset-0 hover:underline">{event.title}</Link>
        <div className="relative z-10 -mt-1 -mr-2">{actions}</div>
      </div>
      <div className="space-y-1.5 text-sm text-muted-foreground">
        <p className="flex items-center gap-2"><CalendarDays className="size-4 shrink-0" />{when}</p>
        {event.kind === 'recurring' && <p className="flex items-center gap-2"><Repeat className="size-4 shrink-0" />Berulang · {event.date_count} jadwal</p>}
        <p className="flex items-center gap-2">{event.location_type === 'online' ? <><Video className="size-4 shrink-0" />Online</> : <><MapPin className="size-4 shrink-0" />{event.venue_name || 'Lokasi belum diisi'}</>}</p>
        <p className="flex items-center gap-2"><Ticket className="size-4 shrink-0" />{event.ticket_count === 0 ? 'Belum ada tiket' : `${event.ticket_count} jenis tiket`}</p>
      </div>
    </div>
  </div>
}
