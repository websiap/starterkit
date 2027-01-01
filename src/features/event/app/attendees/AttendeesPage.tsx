/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, ListPlus, UserPlus, Users } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState } from '@/ui/page'
import type { AttendeeSummary, EventDetail, TicketCategory } from '../../contract'
import { EventWorkspace, useEvent } from '../EventWorkspace'
import { formatShortDay, formatTime, useCanManage } from '../format'
import { BulkOrderSheet } from '../orders/BulkOrderSheet'
import { ManualOrderSheet } from '../orders/ManualOrderSheet'
import { OrderSheet } from '../orders/OrderSheet'
import { DateFilter } from '../orders/OrdersPage'
import { ATTENDEE_STATUS_OPTIONS, AttendeeStatusBadge } from '../orders/status'
import { AttendeeSheet } from './AttendeeSheet'

/** `/app/acara/:id/peserta` (SPEC: "Peserta"). */
export default function AttendeesPage() {
  return <EventWorkspace><Attendees /></EventWorkspace>
}

const FACET_IDS = ['status', 'tiket', 'checkin'] as const
const EXTRA = ['tanggal'] as const

function Attendees() {
  const event = useEvent()
  const canManage = useCanManage()
  const table = useDataTable<AttendeeSummary>({ endpoint: `/api/acara/${event.id}/peserta`, facets: FACET_IDS, defaultSort: '-created_at', extra: EXTRA })
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  const [attendeeId, setAttendeeId] = useState<number | null>(null)
  const [orderId, setOrderId] = useState<number | null>(null)
  const [adding, setAdding] = useState(false)
  const [bulk, setBulk] = useState(false)

  const facets: Facet[] = useMemo(() => [
    { id: 'status', title: 'Status', options: ATTENDEE_STATUS_OPTIONS },
    { id: 'tiket', title: 'Tiket', options: (categories ?? []).flatMap((c) => c.tickets).filter((t) => t.kind === 'ticket').map((t) => ({ value: String(t.id), label: t.name })) },
    { id: 'checkin', title: 'Check-in', options: [{ value: 'in', label: 'Sudah masuk' }, { value: 'none', label: 'Belum masuk' }] },
  ], [categories])
  const columns = useMemo(() => attendeeColumns(event, setAttendeeId, setOrderId), [event])
  const empty = table.data?.total === 0 && !table.state.q && Object.values(table.state.filters).every((v) => v.length === 0) && !table.extra.tanggal

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Peserta</h2><p className="text-sm text-muted-foreground">Setiap tiket adalah satu peserta. Ubah nama, ganti tiket, atau batalkan dari sini.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild><a href={`/api/acara/${event.id}/peserta/ekspor${table.query ? `?${table.query}` : ''}`} download><Download />Ekspor CSV</a></Button>
        {canManage && <Button variant="outline" onClick={() => setBulk(true)}><ListPlus />Tambah massal</Button>}
        {canManage && <Button onClick={() => setAdding(true)}><UserPlus />Tambah peserta</Button>}
      </div>
    </div>
    {event.kind === 'recurring' && <DateFilter event={event} value={table.extra.tanggal ?? ''} onChange={(tanggal) => table.setExtra({ tanggal })} />}
    {empty ? <EmptyState icon={Users} title="Belum ada peserta" description="Peserta muncul di sini setelah pembeli mengisi data pesanan, atau saat Anda menambahkannya sendiri."
      action={canManage && <Button onClick={() => setAdding(true)}><UserPlus />Tambah peserta</Button>} />
      : <DataTable table={table} columns={columns} facets={facets} rowKey={(a) => a.id} searchPlaceholder="Cari nama, email, atau no. pesanan…" empty="Belum ada peserta."
        mobileCards={(a) => <AttendeeCard attendee={a} event={event} onOpenAttendee={setAttendeeId} onOpenOrder={setOrderId} />} />}

    <AttendeeSheet event={event} attendeeId={attendeeId} onClose={() => setAttendeeId(null)} onOpenOrder={(id) => { setAttendeeId(null); setOrderId(id) }} />
    <OrderSheet event={event} orderId={orderId} onOpenChange={(open) => { if (!open) setOrderId(null) }} onOpenAttendee={(id) => { setOrderId(null); setAttendeeId(id) }} />
    {bulk && <BulkOrderSheet event={event} onClose={() => setBulk(false)} />}
    {adding && <ManualOrderSheet event={event} mode="attendee" onClose={() => setAdding(false)} onCreated={(id) => { setAdding(false); setOrderId(id) }} />}
  </div>
}

function attendeeColumns(event: EventDetail, openAttendee: (id: number) => void, openOrder: (id: number) => void): Column<AttendeeSummary>[] {
  const tz = event.timezone
  return [
    { id: 'name', header: 'Peserta', sortable: true, className: 'max-w-64', cell: (a) => <div className="min-w-0">
      <button type="button" className="block max-w-full truncate text-left font-medium hover:underline" onClick={() => openAttendee(a.id)}>{a.name}</button>
      {a.email && <p className="truncate text-xs text-muted-foreground">{a.email}</p>}
    </div> },
    { id: 'ticket', header: 'Pesanan & tiket', sortable: true, cell: (a) => <div>
      <p className="text-sm">{a.ticket}</p>
      <p className="text-xs text-muted-foreground"><button type="button" className="font-mono hover:underline" onClick={() => openOrder(a.order_id)}>{a.order_code}</button>
        {event.kind === 'recurring' && ` · ${formatShortDay(a.date_starts_at, tz)}, ${formatTime(a.date_starts_at, tz)}`}</p>
    </div> },
    { id: 'status', header: 'Status', cell: (a) => <AttendeeStatusBadge status={a.status} /> },
    { id: 'checked_in_at', header: 'Check-in', sortable: true, cell: (a) => a.checked_in_at
      ? <span className="text-sm">{formatShortDay(a.checked_in_at, tz)}, {formatTime(a.checked_in_at, tz)}</span> : <span className="text-sm text-muted-foreground">Belum</span> },
    { id: 'created_at', header: 'Terdaftar', sortable: true, cell: (a) => <span className="text-sm text-muted-foreground">{formatShortDay(a.created_at, tz)}</span> },
  ]
}

function AttendeeCard({ attendee: a, event, onOpenAttendee, onOpenOrder }: {
  attendee: AttendeeSummary
  event: EventDetail
  onOpenAttendee: (id: number) => void
  onOpenOrder: (id: number) => void
}) {
  const tz = event.timezone
  const blocked = !a.checked_in_at && a.status !== 'active'
  return <div className="space-y-3 p-4">
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1 space-y-0.5">
        <button type="button" className="block max-w-full break-words text-left text-sm font-medium hover:underline" onClick={() => onOpenAttendee(a.id)}>{a.name}</button>
        {a.email && <p className="break-all text-xs text-muted-foreground">{a.email}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right">
        {a.checked_in_at
          ? <>
            <Badge variant="success">Sudah masuk</Badge>
            <span className="text-xs text-muted-foreground">{formatShortDay(a.checked_in_at, tz)}, {formatTime(a.checked_in_at, tz)}</span>
          </>
          : blocked
            ? <AttendeeStatusBadge status={a.status} />
            : <Badge variant="outline">Belum masuk</Badge>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {!blocked && <AttendeeStatusBadge status={a.status} />}
      <span className="min-w-0 break-words text-sm">{a.ticket}</span>
    </div>
    <dl className="grid grid-cols-[minmax(0,5.5rem)_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
      <dt className="text-xs text-muted-foreground">Pesanan</dt>
      <dd className="min-w-0 break-words text-xs text-muted-foreground">
        <button type="button" className="font-mono font-medium text-foreground hover:underline" onClick={() => onOpenOrder(a.order_id)}>{a.order_code}</button>
        {event.kind === 'recurring' && ` · ${formatShortDay(a.date_starts_at, tz)}, ${formatTime(a.date_starts_at, tz)}`}
      </dd>
      <dt className="text-xs text-muted-foreground">Terdaftar</dt>
      <dd className="min-w-0 text-xs text-muted-foreground">{formatShortDay(a.created_at, tz)}</dd>
    </dl>
  </div>
}
