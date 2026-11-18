/** @jsxImportSource react */
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Pencil, RotateCcw, Trash2, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { StatCard } from '@/ui/StatCard'
import { cn } from '@/ui/utils'
import type { DateTicketRow, DateTicketSetting, EventStats } from '../../contract'
import type { ScheduleDate } from '../../dates'
import { EventWorkspace, attempt, useEvent } from '../EventWorkspace'
import { errorMessage, formatRange, useCanManage } from '../format'
import { CountInput, MoneyInput, rupiah } from '../money'
import { DateDialog } from './SchedulePage'

/** `/app/acara/:id/jadwal/:dateId`: one date's numbers, and which tickets it sells at what price. */
export default function DatePage() {
  return <EventWorkspace><DateDetail /></EventWorkspace>
}

function DateDetail() {
  const event = useEvent()
  const canManage = useCanManage()
  const navigate = useNavigate()
  const { dateId } = useParams()
  const { data: dates } = useQuery<ScheduleDate[]>({ queryKey: [`/api/acara/${event.id}/jadwal`] })
  const [editing, setEditing] = useState(false)
  const [asking, setAsking] = useState<'cancel' | 'delete' | null>(null)
  const date = dates?.find((d) => String(d.id) === dateId)
  const { data: stats } = useQuery<EventStats>({ queryKey: [`/api/acara/${event.id}/statistik?tanggal=${dateId}`], enabled: !!date })
  if (!dates) return <Skeleton className="h-64 w-full rounded-xl" />
  if (!date) return <Alert variant="destructive"><AlertDescription>Jadwal tidak ditemukan.</AlertDescription></Alert>
  const base = `/api/admin/acara/${event.id}/jadwal`

  return <div className="space-y-6">
    <div className="space-y-2">
      <Link to={`/app/acara/${event.id}/jadwal`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Jadwal</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><h2 className="text-xl font-semibold">{formatRange(date.starts_at, date.ends_at, event.timezone)}</h2>{date.status === 'cancelled' && <Badge variant="secondary">Dibatalkan</Badge>}</div>
          {date.label && <p className="text-sm text-muted-foreground">{date.label}</p>}
        </div>
        {canManage && <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditing(true)}><Pencil />Ubah</Button>
          {date.status === 'active'
            ? <Button variant="outline" onClick={() => setAsking('cancel')}><XCircle />Batalkan</Button>
            : <Button variant="outline" onClick={() => void attempt(() => request(`${base}/massal`, 'POST', { ids: [date.id], change: { action: 'reopen' } }), 'Tanggal dibuka lagi untuk penjualan.')}><RotateCcw />Buka lagi</Button>}
          {date.orders === 0 && <Button variant="outline" className="text-destructive" onClick={() => setAsking('delete')}><Trash2 />Hapus</Button>}
        </div>}
      </div>
    </div>

    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard label="Terjual" value={date.sold} />
      <StatCard label="Pesanan" value={date.orders} />
      <StatCard label="Kapasitas" value={date.capacity ?? 'Tanpa batas'} hint={date.capacity !== null ? `${Math.max(0, date.capacity - date.sold)} sisa` : undefined} />
      <StatCard label="Penjualan kotor" loading={!stats} value={rupiah(stats?.current.gross ?? 0)} hint={stats?.current.refunded ? `${rupiah(stats.current.refunded)} direfund` : undefined} />
      <StatCard label="Check-in" loading={!stats} value={`${stats?.checkin.checked_in ?? 0} dari ${stats?.checkin.attendees ?? 0}`}
        hint={stats?.checkin.attendees ? `${Math.round((stats.checkin.checked_in / stats.checkin.attendees) * 100)}% hadir` : undefined} />
    </div>

    <DateTickets eventId={event.id} dateId={date.id} canManage={canManage} />

    {editing && <DateDialog event={event} date={date} onClose={() => setEditing(false)} />}
    <ConfirmDialog open={asking === 'cancel'} onOpenChange={(o) => { if (!o) setAsking(null) }} destructive confirmLabel="Batalkan tanggal"
      title="Batalkan tanggal ini?" description={date.orders ? `Tanggal ini punya ${date.orders} pesanan. Pembelinya perlu dihubungi dan dananya dikembalikan.` : 'Tanggal tidak lagi bisa dipesan. Anda bisa membukanya lagi nanti.'}
      onConfirm={async () => { await request(`${base}/massal`, 'POST', { ids: [date.id], change: { action: 'cancel' } }); toast.success('Tanggal dibatalkan.') }} />
    <ConfirmDialog open={asking === 'delete'} onOpenChange={(o) => { if (!o) setAsking(null) }} destructive confirmLabel="Hapus"
      title="Hapus tanggal ini?" description="Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`${base}/${date.id}`, 'DELETE'); toast.success('Tanggal dihapus.'); await navigate(`/app/acara/${event.id}/jadwal`) }} />
  </div>
}

/** Which tickets this date sells, and its own price or quantity for each. */
function DateTickets({ eventId, dateId, canManage }: { eventId: number; dateId: number; canManage: boolean }) {
  const { data: rows, error } = useQuery<DateTicketRow[]>({ queryKey: [`/api/acara/${eventId}/jadwal/${dateId}/tiket`] })
  if (error) return <Alert variant="destructive"><AlertDescription>{error.message}</AlertDescription></Alert>
  if (!rows) return <Skeleton className="h-40 w-full rounded-xl" />
  return <DateTicketsForm key={JSON.stringify(rows)} eventId={eventId} dateId={dateId} rows={rows} canManage={canManage} />
}

function DateTicketsForm({ eventId, dateId, rows, canManage }: { eventId: number; dateId: number; rows: DateTicketRow[]; canManage: boolean }) {
  const initial: DateTicketSetting[] = rows.map(({ ticket_type_id, hidden, price, quantity }) => ({ ticket_type_id, hidden, price, quantity }))
  const [settings, setSettings] = useState(initial)
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(settings) !== JSON.stringify(initial)
  const update = (index: number, patch: Partial<DateTicketSetting>) => setSettings((list) => list.map((s, i) => i === index ? { ...s, ...patch } : s))

  async function save() {
    setBusy(true)
    try { await request(`/api/admin/acara/${eventId}/jadwal/${dateId}/tiket`, 'PUT', { settings }); toast.success('Tiket untuk tanggal ini disimpan.') }
    catch (failure) { toast.error(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  return <section className="rounded-xl border bg-card">
    <header className="border-b p-5"><h3 className="font-semibold">Tiket di tanggal ini</h3><p className="text-sm text-muted-foreground">Atur tiket yang dijual di tanggal ini, beserta harga atau jumlah khususnya. Kosongkan untuk memakai pengaturan tiket.</p></header>
    {rows.length === 0 ? <p className="p-5 text-sm text-muted-foreground">Acara ini belum punya tiket. <Link className="underline" to={`/app/acara/${eventId}/tiket`}>Tambah tiket</Link></p> : <>
      <div className="divide-y">{rows.map((row, index) => {
        const setting = settings[index]!
        return <div key={row.ticket_type_id} className={cn('grid items-center gap-3 px-5 py-3 sm:grid-cols-[minmax(0,1fr)_9rem_7rem_auto]', setting.hidden && 'opacity-60')}>
          <div><p className="text-sm font-medium">{row.name}</p><p className="text-xs text-muted-foreground">Bawaan: {row.price_type === 'paid' ? rupiah(row.base_price) : row.price_type === 'free' ? 'Gratis' : row.price_type === 'donation' ? 'Donasi' : 'Bertingkat'} · {row.base_quantity ?? 'tanpa batas'}</p></div>
          {row.price_type === 'paid' ? <MoneyInput aria-label={`Harga khusus ${row.name}`} placeholder="Harga bawaan" disabled={!canManage || setting.hidden} value={setting.price} onChange={(v) => update(index, { price: v })} /> : <span className="text-xs text-muted-foreground">Harga tetap</span>}
          <CountInput aria-label={`Jumlah khusus ${row.name}`} placeholder="Bawaan" disabled={!canManage || setting.hidden} value={setting.quantity} onChange={(v) => update(index, { quantity: v })} />
          <label className="flex items-center gap-2 text-sm"><Switch disabled={!canManage} checked={!setting.hidden} onCheckedChange={(on) => update(index, { hidden: !on })} />{setting.hidden ? 'Disembunyikan' : 'Dijual'}</label>
        </div>
      })}</div>
      {canManage && <div className="flex justify-end border-t px-5 py-3"><Button disabled={!dirty || busy} onClick={() => void save()}>Simpan</Button></div>}
    </>}
  </section>
}
