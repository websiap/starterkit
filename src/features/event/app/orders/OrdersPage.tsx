/** @jsxImportSource react */
import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { Copy, Download, ListPlus, Plus, ShoppingCart } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/components/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState } from '@/ui/page'
import type { EventDetail, OrderSummary, TicketCategory } from '../../contract'
import type { ScheduleDate } from '../../dates'
import { AttendeeSheet } from '../attendees/AttendeeSheet'
import { EventWorkspace, useEvent } from '../EventWorkspace'
import { formatDay, formatShortDay, formatTime, useCanManage } from '../format'
import { rupiah } from '../money'
import { BulkOrderSheet } from './BulkOrderSheet'
import { ManualOrderSheet } from './ManualOrderSheet'
import { copyText, OrderSheet } from './OrderSheet'
import { ORDER_STATUS_OPTIONS, OrderStatusBadge } from './status'

/** `/app/acara/:id/pesanan` (SPEC: "Pesanan"). */
export default function OrdersPage() {
  return <EventWorkspace><Orders /></EventWorkspace>
}

const FACET_IDS = ['status', 'tiket', 'refund', 'source'] as const
const EXTRA = ['tanggal'] as const
const WAITING = new Set(['reserved', 'awaiting_payment', 'awaiting_transfer'])

function Orders() {
  const event = useEvent()
  const canManage = useCanManage()
  const table = useDataTable<OrderSummary>({ endpoint: `/api/acara/${event.id}/pesanan`, facets: FACET_IDS, defaultSort: '-created_at', extra: EXTRA,
    // Payments arrive by themselves: refresh while some order on screen waits for one.
    refresh: (page) => page?.items.some((o) => WAITING.has(o.status)) ? 15_000 : false })
  const { data: categories } = useQuery<TicketCategory[]>({ queryKey: [`/api/acara/${event.id}/tiket`] })
  // A link in an email opens its order: `?buka=12`.
  const [params] = useSearchParams()
  const [orderId, setOrderId] = useState<number | null>(() => Number(params.get('buka')) || null)
  const [attendeeId, setAttendeeId] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [bulk, setBulk] = useState(false)

  const facets: Facet[] = useMemo(() => [
    { id: 'status', title: 'Status', options: ORDER_STATUS_OPTIONS },
    { id: 'tiket', title: 'Tiket', options: (categories ?? []).flatMap((c) => c.tickets).map((t) => ({ value: String(t.id), label: t.name })) },
    { id: 'refund', title: 'Refund', options: [{ value: 'none', label: 'Tanpa refund' }, { value: 'partial', label: 'Refund sebagian' }, { value: 'full', label: 'Refund penuh' }] },
    { id: 'source', title: 'Sumber', options: [{ value: 'online', label: 'Online' }, { value: 'manual', label: 'Manual' }] },
  ], [categories])
  const columns = useMemo(() => orderColumns(event, setOrderId), [event])
  const empty = table.data?.total === 0 && !table.state.q && Object.values(table.state.filters).every((v) => v.length === 0) && !table.extra.tanggal

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="space-y-1"><h2 className="text-xl font-semibold">Pesanan</h2><p className="text-sm text-muted-foreground">Semua pesanan acara ini: cek pembayaran, batalkan, catat refund, atau buat pesanan manual.</p></div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" asChild><a href={`/api/acara/${event.id}/pesanan/ekspor${table.query ? `?${table.query}` : ''}`} download><Download />Ekspor CSV</a></Button>
        {canManage && <Button variant="outline" onClick={() => setBulk(true)}><ListPlus />Tambah massal</Button>}
        {canManage && <Button onClick={() => setCreating(true)}><Plus />Buat pesanan manual</Button>}
      </div>
    </div>
    {event.kind === 'recurring' && <DateFilter event={event} value={table.extra.tanggal ?? ''} onChange={(tanggal) => table.setExtra({ tanggal })} />}
    {empty ? <EmptyState icon={ShoppingCart} title="Belum ada pesanan" description="Pesanan muncul di sini begitu pembeli memesan dari halaman acara, atau saat Anda membuatnya sendiri."
      action={canManage && <Button onClick={() => setCreating(true)}><Plus />Buat pesanan manual</Button>} />
      : <DataTable table={table} columns={columns} facets={facets} rowKey={(o) => o.id} searchPlaceholder="Cari nama, email, atau no. pesanan…" empty="Belum ada pesanan." mobileCards />}

    <OrderSheet event={event} orderId={orderId} onOpenChange={(open) => { if (!open) setOrderId(null) }} onOpenAttendee={(id) => { setOrderId(null); setAttendeeId(id) }} />
    <AttendeeSheet event={event} attendeeId={attendeeId} onClose={() => setAttendeeId(null)} onOpenOrder={(id) => { setAttendeeId(null); setOrderId(id) }} />
    {bulk && <BulkOrderSheet event={event} onClose={() => setBulk(false)} />}
    {creating && <ManualOrderSheet event={event} mode="order" onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); setOrderId(id) }} />}
  </div>
}

function orderColumns(event: EventDetail, open: (id: number) => void): Column<OrderSummary>[] {
  const tz = event.timezone
  return [
    { id: 'name', header: 'Pelanggan', sortable: true, className: 'max-w-64', cell: (o) => <div className="min-w-0">
      <p className="break-words font-medium sm:truncate">{o.name || <span className="text-muted-foreground">Belum diisi</span>}</p>
      {o.email && <p className="flex items-start gap-1 text-xs text-muted-foreground sm:items-center"><span className="min-w-0 break-all sm:truncate">{o.email}</span>
        <button type="button" className="shrink-0 rounded p-0.5 hover:bg-accent" aria-label={`Salin email ${o.email}`} onClick={() => void copyText(o.email, 'Email disalin.')}><Copy className="size-3" /></button></p>}
    </div> },
    { id: 'created_at', header: 'Pesanan', sortable: true, cell: (o) => <div>
      <button type="button" className="font-mono font-medium hover:underline" onClick={() => open(o.id)}>{o.code}</button>
      <p className="text-xs text-muted-foreground">{o.units} item · {formatShortDay(o.created_at, tz)}, {formatTime(o.created_at, tz)}</p>
    </div> },
    ...(event.kind === 'recurring' ? [{ id: 'date', header: 'Jadwal', sortable: true, cell: (o: OrderSummary) => <span className="text-sm">{formatShortDay(o.date_starts_at, tz)}, {formatTime(o.date_starts_at, tz)}</span> }] : []),
    { id: 'total', header: 'Jumlah', sortable: true, className: 'text-right', cell: (o) => <AmountPopover order={o} /> },
    { id: 'status', header: 'Status', cell: (o) => <OrderStatusBadge order={o} timezone={tz} /> },
    { id: 'source', header: 'Sumber', cell: (o) => <span className="text-sm text-muted-foreground">{o.source === 'manual' ? 'Manual' : 'Online'}</span> },
  ]
}

/** The total, with its breakdown on click. */
function AmountPopover({ order }: { order: OrderSummary }) {
  const rows: [string, number][] = [['Subtotal', order.subtotal], ['Diskon', -order.discount], ['Pajak', order.tax], ['Biaya', order.fee], ['Total', order.total], ...(order.refunded ? [['Direfund', -order.refunded] as [string, number]] : [])]
  return <Popover>
    <PopoverTrigger asChild><button type="button" className="tabular-nums underline decoration-dotted underline-offset-4" aria-label={`Rincian jumlah ${order.code}`}>{rupiah(order.total)}</button></PopoverTrigger>
    <PopoverContent align="end" className="w-56 text-sm">
      <dl className="space-y-1">{rows.map(([label, value]) => <div key={label} className={label === 'Total' ? 'flex justify-between border-t pt-1 font-semibold' : 'flex justify-between'}>
        <dt>{label}</dt><dd className="tabular-nums">{value < 0 ? `−${rupiah(-value)}` : rupiah(value)}</dd>
      </div>)}</dl>
    </PopoverContent>
  </Popover>
}

/** Recurring events: narrow the list to one date. */
export function DateFilter({ event, value, onChange }: { event: EventDetail; value: string; onChange: (value: string) => void }) {
  const { data: dates } = useQuery<ScheduleDate[]>({ queryKey: [`/api/acara/${event.id}/jadwal`] })
  return <div className="flex items-center gap-2">
    <span className="text-sm text-muted-foreground">Jadwal</span>
    <Select value={value || 'all'} onValueChange={(v) => onChange(v === 'all' ? '' : v)}>
      <SelectTrigger className="w-72" aria-label="Filter jadwal"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value="all">Semua jadwal</SelectItem>
        {(dates ?? []).filter((d) => d.orders > 0 || String(d.id) === value).map((d) => <SelectItem key={d.id} value={String(d.id)}>{formatDay(d.starts_at, event.timezone)}, {formatTime(d.starts_at, event.timezone)}{d.label ? ` · ${d.label}` : ''}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>
}
