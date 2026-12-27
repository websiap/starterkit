/** @jsxImportSource react */
// What the organizer sees before dates with orders move, are cancelled, or open again (SPEC: "Moving or cancelling a
// date"). Without orders, moving asks nothing.
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { request } from '@/ui/shared'
import { MAX_REASON, REFUND_DAYS, type DateImpact, type EventDetail, type FixedTime, type MoveInput } from '../../contract'
import { fromUtc, toUtc, type Timezone } from '../../recurrence'
import { errorMessage, formatDay, formatRange, formatTime } from '../format'
import { rupiah } from '../money'
import { useChanged, useUnsavedForm } from '../Unsaved'
import { FixedDialog } from './FixedDialog'

type Times = { starts_at: string; ends_at: string }
export type Move = { from: Times; to: Times }
type Saved = (move?: MoveInput) => Promise<unknown>

const impactUrl = (eventId: number, ids: number[]) => `/api/admin/acara/${eventId}/jadwal/dampak?ids=${ids.join(',')}`

/** `<input type="datetime-local">` values as UTC. Without an end, a date lasts two hours, as on the server. */
export function timesOf(starts: string, ends: string, timezone: Timezone): Times {
  const utc = (local: string) => toUtc(local.slice(0, 10), local.slice(11, 16), timezone)
  const start = utc(starts)
  return { starts_at: start, ends_at: ends ? utc(ends) : new Date(Date.parse(start) + 2 * 3_600_000).toISOString() }
}

/**
 * Saves a change of dates. When one of them has orders and gets a new time, `dialog` asks what the buyers are told first,
 * and `asking` is true: a form in a dialog of its own steps aside. `save` runs with the answers, or without when there is
 * nothing to ask. Its errors are shown here.
 */
export function useMove(event: EventDetail, timezone: Timezone = event.timezone) {
  const navigate = useNavigate()
  const [asked, setAsked] = useState<{ impact: DateImpact; moves: Move[]; save: Saved } | null>(null)
  async function run(ids: number[], moves: Move[], save: Saved) {
    const changed = moves.filter(({ from, to }) => from.starts_at !== to.starts_at || from.ends_at !== to.ends_at)
    try {
      const impact = changed.length ? await request<DateImpact>(impactUrl(event.id, ids)) : null
      if (impact && impact.orders > 0) setAsked({ impact, moves: changed, save })
      else await save()
    } catch (failure) { toast.error(errorMessage(failure, 'Gagal menyimpan.')) }
  }
  const dialog = asked && <MoveDialog impact={asked.impact} moves={asked.moves} timezone={timezone} onClose={() => setAsked(null)} onSave={async (move) => {
    await asked.save(move)
    if (move.notify) toldToast(asked.impact.unreachable.moved, event.id, navigate)
  }} />
  return { run, dialog, asking: asked !== null }
}

/** Some buyers cannot be emailed: where to find them. */
const toldToast = (unreachable: number, eventId: number, navigate: ReturnType<typeof useNavigate>) => {
  if (unreachable > 0) toast.warning(`${unreachable} pesanan perlu diberi tahu lewat WhatsApp.`, { duration: 10_000, action: { label: 'Lihat daftar', onClick: () => void navigate(`/app/acara/${eventId}`) } })
}

function MoveDialog({ impact, moves, timezone, onSave, onClose }: { impact: DateImpact; moves: Move[]; timezone: Timezone; onSave: (move: MoveInput) => Promise<void>; onClose: () => void }) {
  const latest = moves.map(({ to }) => to.starts_at).sort().at(-1)!
  const past = latest <= new Date().toISOString()
  const today = fromUtc(new Date().toISOString(), timezone).day
  const lastDay = fromUtc(latest, timezone).day
  const inAWeek = fromUtc(new Date(Date.now() + REFUND_DAYS * 86_400_000).toISOString(), timezone).day
  const [notify, setNotify] = useState(true)
  const [reason, setReason] = useState('')
  const [offer, setOffer] = useState(!past)
  const [until, setUntil] = useState(inAWeek < lastDay ? inAWeek : lastDay)
  const [busy, setBusy] = useState(false)
  const { ask, question } = useUnsavedForm(useChanged([notify, reason, offer, until]), busy)
  // The new time waits for this answer, so leaving the page asks also when nothing here was changed.
  useUnsavedForm(true, false)
  const close = () => ask(onClose)
  async function submit() {
    setBusy(true)
    try { await onSave({ notify, reason: notify ? reason : '', refund_until: notify && offer ? until : null }); onClose() }
    catch (failure) { toast.error(errorMessage(failure, 'Gagal menyimpan.')) }
    finally { setBusy(false) }
  }
  return <><FixedDialog title="Ubah jadwal yang sudah punya pesanan?" description={`${impact.orders} pesanan dengan ${impact.attendees} peserta ikut pindah. Tiket dan kode QR mereka tetap berlaku.`} busy={busy} onSubmit={submit} onClose={close}
    footer={<><Button type="button" variant="outline" disabled={busy} onClick={close}>Kembali</Button><Button type="submit" disabled={busy}>{notify ? 'Ubah jadwal dan beri tahu' : 'Ubah jadwal'}</Button></>}>
    <ul className="space-y-2 rounded-lg border p-3 text-sm">
      {moves.slice(0, 3).map(({ from, to }) => <li key={from.starts_at}><p className="text-muted-foreground line-through">{formatRange(from.starts_at, from.ends_at, timezone)}</p><p className="font-medium">{formatRange(to.starts_at, to.ends_at, timezone)}</p></li>)}
      {moves.length > 3 && <li className="text-muted-foreground">dan {moves.length - 3} tanggal lain</li>}
    </ul>
    <Toggle label="Beri tahu pembeli" hint="Matikan hanya untuk membetulkan salah ketik." checked={notify} onChange={setNotify} />
    {notify && <>
      <div className="space-y-2"><Label htmlFor="move-reason">Alasan</Label>
        <Textarea id="move-reason" required rows={2} maxLength={MAX_REASON} placeholder="Mis. Gedung dipakai acara lain" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-xs text-muted-foreground">Dibaca pembeli di email dan di halaman pesanan.</p></div>
      {!past && <Toggle label="Tawarkan refund" hint="Pembeli yang tidak bisa hadir membatalkan sendiri pesanannya. Tiketnya bisa dijual lagi, dan uangnya Anda kembalikan di luar aplikasi." checked={offer} onChange={setOffer} />}
      {!past && offer && <div className="space-y-2"><Label htmlFor="move-until">Hari terakhir meminta refund</Label>
        <Input id="move-until" type="date" required min={today} max={lastDay} className="w-full sm:w-48" value={until} onChange={(e) => setUntil(e.target.value)} /></div>}
      <Unreachable count={impact.unreachable.moved} total={impact.orders} />
    </>}
    <FixedTimes impact={impact} timezone={timezone} />
  </FixedDialog>{question}</>
}

const Toggle = ({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: (on: boolean) => void }) =>
  <label className="flex items-start justify-between gap-4 text-sm"><span><span className="font-medium">{label}</span><br /><span className="text-xs text-muted-foreground">{hint}</span></span><Switch checked={checked} onCheckedChange={onChange} /></label>

const Unreachable = ({ count, total }: { count: number; total: number }) => count === 0 ? null
  : <p className="text-sm">{count >= total ? 'Pembeli tidak bisa dikirimi email.' : `${count} pesanan tidak bisa dikirimi email.`} Setelah ini, daftarnya ada di dasbor acara, lengkap dengan pesan WhatsApp yang siap dikirim.</p>

/** What keeps its own time when a date moves. */
function FixedTimes({ impact, timezone }: { impact: DateImpact; timezone: Timezone }) {
  const at = (instant: string) => `${formatDay(instant, timezone)} ${formatTime(instant, timezone)}`
  const range = ({ from, to }: FixedTime) => from && to ? `${at(from)} – ${at(to)}` : from ? `mulai ${at(from)}` : `sampai ${at(to!)}`
  const groups = ([['Masa jual tiket', impact.fixed.tickets], ['Jam buka daftar check-in', impact.fixed.lists], ['Masa berlaku kode promo', impact.fixed.promos]] as const).filter(([, list]) => list.length > 0)
  return <Alert><AlertDescription className="space-y-2">
    {groups.length > 0 && <><p>Yang ini tidak ikut pindah. Periksa dan ubah sendiri bila perlu:</p>
      <ul className="list-disc space-y-1 pl-4">{groups.flatMap(([label, list]) => list.map((item) => <li key={`${label}:${item.name}`}>{label} {item.name}: {range(item)}</li>))}</ul></>}
    <p>Kalau deskripsi atau gambar acara menyebut tanggal lama, ubah juga.</p>
  </AlertDescription></Alert>
}

/** Cancels dates after showing what happens to their orders. For a one-off event, its only date: the event. */
export function CancelDatesDialog({ event, ids, onClose }: { event: EventDetail; ids: number[]; onClose: (done: boolean) => void }) {
  const navigate = useNavigate()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const { ask, question } = useUnsavedForm(reason !== '', busy)
  const close = () => ask(() => onClose(false))
  const { data: impact, error, isFetching, refetch } = useQuery<DateImpact>({ queryKey: [impactUrl(event.id, ids)], enabled: ids.length > 0, staleTime: 0, refetchOnWindowFocus: false })
  const ready = impact && !isFetching ? impact : null
  const others = ready ? ready.orders - ready.paid : 0
  const single = event.kind === 'single'
  const what = single ? 'acara ini' : ids.length === 1 ? 'tanggal ini' : `${ids.length} tanggal`
  const past = single && event.single_date !== null && event.single_date.ends_at < new Date().toISOString()
  const description = ids.length === 0 ? 'Semua tanggal yang dipilih sudah dibatalkan.' : error ? error.message : !ready ? 'Memeriksa pesanan…'
    : ready.orders === 0 ? single ? 'Belum ada pesanan. Tiketnya tidak lagi bisa dipesan, dan halaman acara menyebutkan pembatalannya. Anda bisa membukanya lagi nanti.' : 'Tanggal tidak lagi bisa dipesan. Anda bisa membukanya lagi nanti.'
      : `Ada ${ready.orders} pesanan dengan ${ready.attendees} peserta. Semua tiketnya tidak berlaku lagi.`
  async function cancel() {
    if (ids.length === 0) return onClose(false)
    if (!ready) return void toast.error('Pesanan masih diperiksa. Coba lagi sebentar.')
    if (ready.orders > 0 && !reason.trim()) return void toast.error('Tulis alasannya dulu. Pembeli akan membacanya.')
    setBusy(true)
    try {
      await request(`/api/admin/acara/${event.id}/jadwal/massal`, 'POST', { ids, change: { action: 'cancel', confirmed: true, reason } })
      toast.success(single ? 'Acara dibatalkan.' : ids.length === 1 ? 'Tanggal dibatalkan.' : `${ids.length} tanggal dibatalkan.`)
      toldToast(ready.unreachable.cancelled, event.id, navigate)
      onClose(true)
    } catch (failure) {
      // Someone may have ordered meanwhile: show the numbers as they are now.
      void refetch()
      toast.error(errorMessage(failure, 'Gagal menyimpan.'))
      setBusy(false)
    }
  }
  return <><FixedDialog alert title={`Batalkan ${what}?`} description={description} busy={busy} onSubmit={cancel} onClose={close}
    footer={<><Button type="button" variant="outline" disabled={busy} onClick={close}>Kembali</Button><Button type="submit" variant="destructive" disabled={busy}>{single ? 'Batalkan acara' : 'Batalkan tanggal'}</Button></>}>
    {ready && past && <p className="text-sm">Jadwal acara ini sudah lewat. Batalkan hanya kalau acaranya memang tidak jadi diadakan.</p>}
    {ready && ready.orders > 0 && <div className="space-y-4 text-sm">
      <ul className="list-disc space-y-1 pl-4">
        {ready.paid > 0 && <li>{ready.paid} pesanan sudah dibayar dan menjadi “Perlu refund”. Anda perlu mengembalikan {rupiah(ready.refund_total)} di luar aplikasi.</li>}
        {others > 0 && <li>{others} pesanan gratis atau belum dibayar langsung dibatalkan.</li>}
        {ready.reported > 0 && <li>{ready.reported} pembeli bilang sudah transfer, tetapi belum Anda tandai lunas. Periksa rekening Anda.</li>}
        {ready.checked_in > 0 && <li>{ready.checked_in} peserta sudah check-in. Pesanan mereka ikut dibatalkan.</li>}
      </ul>
      <div className="space-y-2"><Label htmlFor="cancel-reason">Alasan</Label>
        <Textarea id="cancel-reason" required rows={2} maxLength={MAX_REASON} placeholder="Mis. Pembicara sakit" value={reason} onChange={(e) => setReason(e.target.value)} />
        <p className="text-xs text-muted-foreground">Dibaca pembeli di email dan di halaman pesanan.</p></div>
      <div className="space-y-1 rounded-lg border p-3">
        <p><span className="font-medium">Bisa diubah lagi:</span> penjualan tiketnya bisa Anda buka lagi nanti.</p>
        <p><span className="font-medium">Tidak bisa dikembalikan:</span> pesanan yang sudah batal{ready.unreachable.cancelled < ready.orders ? ', dan email yang sudah terkirim ke pembeli' : ''}. Kalau dibuka lagi, pembeli perlu memesan lagi.</p>
      </div>
      <Unreachable count={ready.unreachable.cancelled} total={ready.orders} />
    </div>}
  </FixedDialog>{question}</>
}

export function ReopenDatesDialog({ event, ids, onClose }: { event: EventDetail; ids: number[]; onClose: (done: boolean) => void }) {
  const single = event.kind === 'single'
  return <ConfirmDialog open onOpenChange={(o) => { if (!o) onClose(false) }} confirmLabel="Buka lagi" cancelLabel="Kembali" title={single ? 'Buka lagi acara ini?' : ids.length === 1 ? 'Buka lagi tanggal ini?' : `Buka lagi ${ids.length} tanggal?`}
    description={`Tiketnya bisa dipesan lagi. Pesanan yang batal waktu ${single ? 'acaranya' : 'tanggalnya'} dibatalkan tidak ikut kembali: pembelinya perlu memesan lagi.`}
    onConfirm={async () => { await request(`/api/admin/acara/${event.id}/jadwal/massal`, 'POST', { ids, change: { action: 'reopen' } }); toast.success(single ? 'Acara dibuka lagi.' : 'Tanggal dibuka lagi untuk penjualan.'); onClose(true) }} />
}
