/** @jsxImportSource react */
import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { MapPin, Video } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { queryClient, request } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { EVENT_CATEGORIES, LIMITS, type EventDetail, type EventPatch, type EventSettings as Settings, type Location } from '../contract'
import { TIMEZONES, type Timezone } from '../recurrence'
import { EventWorkspace, useEvent } from './EventWorkspace'
import { errorMessage, toLocalInput, useCanManage } from './format'
import { CountInput } from './money'
import { CancelDatesDialog, ReopenDatesDialog, timesOf, useMove } from './schedule/DateChangeDialogs'
import { useLeave, useUnsavedForm } from './Unsaved'

/** `/app/acara/:id/pengaturan` (SPEC: "Pengaturan acara"). Price display and SEO come later. */
export default function EventSettingsPage() {
  return <EventWorkspace><EventSettings /></EventWorkspace>
}

const SECTIONS = [['detail', 'Detail acara'], ['lokasi', 'Lokasi'], ['jenis', 'Jenis acara'], ['checkout', 'Checkout'], ['pembayaran', 'Pembayaran'], ['harga', 'Tampilan harga'], ['seo', 'SEO'], ['bahaya', 'Zona bahaya']] as const

/** Whether a section is being saved: one at a time, because several of them write the same `settings`. */
const Saving = createContext<[boolean, (saving: boolean) => void]>([false, () => {}])

function EventSettings() {
  const event = useEvent()
  const canManage = useCanManage()
  const saving = useState(false)
  return <Saving.Provider value={saving}><div className="space-y-6">
    <div className="space-y-1"><h2 className="text-xl font-semibold">Pengaturan acara</h2><p className="text-sm text-muted-foreground">Detail, lokasi, dan jenis acara. Setiap bagian disimpan sendiri.</p></div>
    <nav aria-label="Bagian pengaturan" className="flex flex-wrap gap-2">
      {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="rounded-full border px-3 py-1 text-sm hover:bg-accent">{label}</a>)}
    </nav>
    {/* A Select opens on pointer down, which a disabled fieldset does not stop: each needs `disabled` too. */}
    <fieldset disabled={!canManage} className="min-w-0 space-y-6" key={event.id}>
      <DetailsSection event={event} />
      <LocationSection event={event} />
      <KindSection event={event} />
      <CheckoutSection event={event} />
      <PaymentSection event={event} />
      <PriceSection event={event} />
      <SeoSection event={event} />
      {canManage && <DangerSection event={event} />}
    </fieldset>
  </div></Saving.Provider>
}

function Section({ id, title, description, children, onSubmit, dirty, busy }: { id: string; title: string; description: string; children: ReactNode; onSubmit?: () => void; dirty?: boolean; busy?: boolean }) {
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit?.() }
  return <section id={id} className="scroll-mt-20 rounded-xl border bg-card">
    <form onSubmit={submit}>
      <div className="border-b p-5"><h3 className="font-semibold">{title}</h3><p className="text-sm text-muted-foreground">{description}</p></div>
      <div className="space-y-4 p-5">{children}</div>
      {onSubmit && <div className="flex justify-end border-t px-5 py-3"><Button type="submit" disabled={!dirty || busy}>Simpan</Button></div>}
    </form>
  </section>
}

const latest = (id: number) => queryClient.fetchQuery<EventDetail>({ queryKey: [`/api/acara/${id}`] })
/** A section of `settings`, which is saved whole: its changes over the values saved by now. */
const inSettings = async (event: EventDetail, changes: Partial<Settings>): Promise<EventPatch> => ({ settings: { ...(await latest(event.id)).settings, ...changes } })

/**
 * Form state for one section, saved with PATCH. Only the fields changed here are kept and sent: the rest follow the event,
 * so saving one section keeps the input of the others, and never puts an older value over a newer one.
 */
function useSection<T extends Record<string, unknown>>(event: EventDetail, initial: T, toPatch: (changes: Partial<T>, form: T) => EventPatch | Promise<EventPatch> = (changes) => changes as EventPatch) {
  const [edits, setEdits] = useState<Partial<T>>({})
  const [busy, setBusy] = useContext(Saving)
  const changesOf = (all: Partial<T>) => Object.fromEntries(Object.entries(all).filter(([key, value]) => value !== initial[key])) as Partial<T>
  const changes = changesOf(edits)
  const form: T = { ...initial, ...changes }
  const dirty = Object.keys(changes).length > 0
  useUnsavedForm(dirty, busy)
  const update = (patch: Partial<T>) => setEdits((all) => changesOf({ ...all, ...patch }))
  const set = <K extends keyof T>(key: K, value: T[K]) => update({ [key]: value } as unknown as Partial<T>)
  /** `through` may ask something first; it gets the save, and shows its errors. */
  async function save(through?: (send: (extra?: EventPatch) => Promise<void>) => Promise<void>) {
    const send = async (extra: EventPatch = {}) => {
      await request(`/api/admin/acara/${event.id}`, 'PATCH', { ...await toPatch(changes, form), ...extra })
      toast.success('Tersimpan.')
      // Show the saved values before letting go of the edits; what was typed meanwhile stays.
      await latest(event.id).catch(() => {})
      setEdits((all) => Object.fromEntries(Object.entries(all).filter(([key, value]) => value !== changes[key])) as Partial<T>)
    }
    setBusy(true)
    try { await (through ? through(send) : send()) }
    catch (failure) { toast.error(errorMessage(failure, 'Gagal menyimpan.')) }
    finally { setBusy(false) }
  }
  return { form, set, update, dirty, busy, save }
}

const Field = ({ label, htmlFor, hint, children }: { label: string; htmlFor?: string; hint?: ReactNode; children: ReactNode }) =>
  <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>

function DetailsSection({ event }: { event: EventDetail }) {
  const canManage = useCanManage()
  const single = event.kind === 'single'
  const { form, set, update, dirty, busy, save } = useSection(event, {
    title: event.title, slug: event.slug, category: event.category, description: event.description, timezone: event.timezone,
    starts_at: event.single_date ? toLocalInput(event.single_date.starts_at, event.timezone) : '',
    ends_at: event.single_date ? toLocalInput(event.single_date.ends_at, event.timezone) : '',
  }, ({ starts_at, ends_at, ...rest }, f) => ({ ...rest,
    // The times are read in the time zone, so they go together.
    ...(single && f.starts_at && (starts_at ?? ends_at ?? rest.timezone) !== undefined ? { starts_at: f.starts_at, ends_at: f.ends_at || null } : {}) }))
  // A recurring event has no time of its own: nothing to keep in fields that are gone.
  useEffect(() => { if (!single) update({ starts_at: '', ends_at: '' }) }, [single])

  const { run, dialog } = useMove(event, form.timezone)
  const date = event.single_date
  const submit = () => save(single && date && form.starts_at
    ? (send) => run([date.id], [{ from: date, to: timesOf(form.starts_at, form.ends_at, form.timezone) }], (move) => send(move && { move }))
    : undefined)

  return <><Section id="detail" title="Detail acara" description="Nama, alamat halaman, kategori, deskripsi, dan waktu." onSubmit={() => void submit()} dirty={dirty} busy={busy}>
    <Field label="Nama acara" htmlFor="title"><Input id="title" required maxLength={LIMITS.title} value={form.title} onChange={(e) => set('title', e.target.value)} /></Field>
    <Field label="Alamat halaman" htmlFor="slug" hint="Huruf kecil, angka, dan tanda hubung. Mengubahnya membuat tautan lama tidak berlaku.">
      <div className="flex items-center rounded-md border focus-within:ring-[3px] focus-within:ring-ring/50">
        <span className="pl-3 text-sm whitespace-nowrap text-muted-foreground">{location.host}/acara/</span>
        <input id="slug" className="h-9 w-full min-w-0 bg-transparent pr-3 text-sm outline-none" required maxLength={LIMITS.slug} value={form.slug}
          onChange={(e) => set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} />
      </div>
    </Field>
    <Field label="Kategori">
      <Select disabled={!canManage} value={form.category || 'none'} onValueChange={(v) => set('category', v === 'none' ? '' : v)}>
        <SelectTrigger className="w-full sm:w-64"><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="none">Tanpa kategori</SelectItem>{EVENT_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
      </Select>
    </Field>
    <Field label="Deskripsi" htmlFor="description" hint="Tampil di halaman acara. Baris kosong memisahkan paragraf.">
      <Textarea id="description" rows={8} maxLength={LIMITS.description} value={form.description} placeholder="Apa yang bisa diharapkan peserta?" onChange={(e) => set('description', e.target.value)} />
    </Field>
    <div className="grid gap-4 sm:grid-cols-2">
      {single && <>
        <Field label="Mulai" htmlFor="starts"><Input id="starts" type="datetime-local" required value={form.starts_at} onChange={(e) => set('starts_at', e.target.value)} /></Field>
        <Field label="Selesai" htmlFor="ends"><Input id="ends" type="datetime-local" value={form.ends_at} onChange={(e) => set('ends_at', e.target.value)} /></Field>
      </>}
      <Field label="Zona waktu" hint={single ? 'Waktu di atas dibaca dalam zona ini.' : 'Jadwal acara dibaca dalam zona ini.'}>
        <Select disabled={!canManage} value={form.timezone} onValueChange={(v) => set('timezone', v as Timezone)}>
          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>{(Object.keys(TIMEZONES) as Timezone[]).map((tz) => <SelectItem key={tz} value={tz}>{TIMEZONES[tz].label} ({tz.replace('Asia/', '')})</SelectItem>)}</SelectContent>
        </Select>
      </Field>
    </div>
    {event.cancelled && <p className="text-sm text-muted-foreground">Acara ini dibatalkan. Mengubah waktunya tidak membuka penjualan tiketnya lagi. Bukalah lagi di Zona bahaya.</p>}
  </Section>{dialog}</>
}

function LocationSection({ event }: { event: EventDetail }) {
  const canManage = useCanManage()
  const { data: locations = [] } = useQuery<Location[]>({ queryKey: ['/api/lokasi'] })
  const { form, set, update, dirty, busy, save } = useSection(event, {
    location_type: event.location_type, venue_name: event.venue_name, venue_address: event.venue_address, maps_url: event.maps_url, online_url: event.online_url, online_note: event.online_note,
  })
  const types = [{ value: 'venue', label: 'Di tempat', icon: MapPin }, { value: 'online', label: 'Online', icon: Video }] as const

  return <Section id="lokasi" title="Lokasi" description="Tempat acara, atau tautan untuk acara online." onSubmit={() => void save()} dirty={dirty} busy={busy}>
    <div role="radiogroup" aria-label="Jenis lokasi" className="grid grid-cols-2 gap-2 sm:w-96">
      {types.map((type) => <button key={type.value} type="button" role="radio" aria-checked={form.location_type === type.value} onClick={() => set('location_type', type.value)}
        className={cn('flex items-center gap-2 rounded-lg border p-3 text-sm', form.location_type === type.value ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-accent')}>
        <type.icon className="size-4" />{type.label}
      </button>)}
    </div>
    {form.location_type === 'venue' ? <>
      {locations.length > 0 && <Field label="Pakai lokasi tersimpan">
        <Select disabled={!canManage} value="" onValueChange={(id) => { const l = locations.find((x) => String(x.id) === id); if (l) update({ venue_name: l.name, venue_address: l.address, maps_url: l.maps_url }) }}>
          <SelectTrigger className="w-full sm:w-80"><SelectValue placeholder="Pilih lokasi…" /></SelectTrigger>
          <SelectContent>{locations.map((l) => <SelectItem key={l.id} value={String(l.id)}>{l.name}</SelectItem>)}</SelectContent>
        </Select>
      </Field>}
      <Field label="Nama tempat" htmlFor="venue"><Input id="venue" maxLength={LIMITS.venueName} value={form.venue_name} placeholder="Aula Serbaguna" onChange={(e) => set('venue_name', e.target.value)} /></Field>
      <Field label="Alamat" htmlFor="address"><Textarea id="address" rows={2} maxLength={LIMITS.address} value={form.venue_address} onChange={(e) => set('venue_address', e.target.value)} /></Field>
      <Field label="Tautan peta" htmlFor="maps" hint="Contoh: tautan bagikan dari Google Maps."><Input id="maps" type="url" maxLength={LIMITS.url} value={form.maps_url} placeholder="https://maps.app.goo.gl/…" onChange={(e) => set('maps_url', e.target.value)} /></Field>
    </> : <>
      <Field label="Tautan acara online" htmlFor="online" hint="Hanya tampil untuk peserta yang pesanannya sudah selesai."><Input id="online" type="url" maxLength={LIMITS.url} value={form.online_url} placeholder="https://zoom.us/j/…" onChange={(e) => set('online_url', e.target.value)} /></Field>
      <Field label="Petunjuk bergabung" htmlFor="note"><Textarea id="note" rows={3} maxLength={LIMITS.note} value={form.online_note} placeholder="Kode akses, cara masuk, dll." onChange={(e) => set('online_note', e.target.value)} /></Field>
    </>}
  </Section>
}

function KindSection({ event }: { event: EventDetail }) {
  const [asking, setAsking] = useState(false)
  const recurring = event.kind === 'recurring'
  return <Section id="jenis" title="Jenis acara" description={recurring ? 'Acara berulang: punya banyak tanggal, diatur di Jadwal.' : 'Acara sekali: satu tanggal, diatur di Detail acara.'}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm">{recurring ? `Saat ini berulang dengan ${event.date_count} jadwal.` : 'Saat ini berlangsung sekali.'}</p>
      <Button type="button" variant="outline" onClick={() => setAsking(true)}>{recurring ? 'Jadikan acara sekali' : 'Jadikan acara berulang'}</Button>
    </div>
    <ConfirmDialog open={asking} onOpenChange={setAsking} confirmLabel="Ubah jenis"
      title={recurring ? 'Jadikan acara sekali?' : 'Jadikan acara berulang?'}
      description={recurring ? 'Hanya bisa jika acara punya satu jadwal atau kurang.' : 'Tanggal yang ada menjadi jadwal pertama. Atur jadwal berikutnya di halaman Jadwal. Kalau waktunya baru Anda ubah di Detail acara, simpan dulu.'}
      onConfirm={async () => { await request(`/api/admin/acara/${event.id}`, 'PATCH', { kind: recurring ? 'single' : 'recurring' }); toast.success('Jenis acara diubah.') }} />
  </Section>
}

function DangerSection({ event }: { event: EventDetail }) {
  const leave = useLeave()
  const [asking, setAsking] = useState<'cancel' | 'reopen' | 'archive' | 'delete' | null>(null)
  const date = event.single_date
  return <Section id="bahaya" title="Zona bahaya" description="Tindakan yang sulit dibatalkan.">
    {event.kind === 'recurring' ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div><p className="text-sm font-medium">Batalkan tanggal acara</p><p className="text-sm text-muted-foreground">Acara berulang dibatalkan per tanggal. Di Jadwal, pilih satu atau beberapa tanggal, lalu tekan Batalkan.</p></div>
      <Button type="button" variant="outline" asChild><Link to={`/app/acara/${event.id}/jadwal`}>Buka Jadwal</Link></Button>
    </div> : date && (event.cancelled ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div><p className="text-sm font-medium">Buka lagi acara</p><p className="text-sm text-muted-foreground">Acara ini dibatalkan. Kalau dibuka lagi, tiketnya bisa dipesan lagi.</p></div>
      <Button type="button" variant="outline" onClick={() => setAsking('reopen')}>Buka lagi</Button>
    </div> : <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 p-3">
      <div><p className="text-sm font-medium">Batalkan acara</p><p className="text-sm text-muted-foreground">Menghentikan penjualan dan membatalkan semua pesanannya.</p></div>
      <Button type="button" variant="outline" className="text-destructive" onClick={() => setAsking('cancel')}>Batalkan acara</Button>
    </div>)}
    {asking === 'cancel' && date && <CancelDatesDialog event={event} ids={[date.id]} onClose={() => setAsking(null)} />}
    {asking === 'reopen' && date && <ReopenDatesDialog event={event} ids={[date.id]} onClose={() => setAsking(null)} />}
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div><p className="text-sm font-medium">Arsipkan acara</p><p className="text-sm text-muted-foreground">Menyembunyikan acara dari publik dan daftar acara aktif. Bisa dipulihkan.</p></div>
      <Button type="button" variant="outline" disabled={event.status === 'archived'} onClick={() => setAsking('archive')}>Arsipkan</Button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 p-3">
      <div><p className="text-sm font-medium">Hapus acara</p><p className="text-sm text-muted-foreground">Menghapus acara, jadwal, dan tiketnya secara permanen.</p></div>
      <Button type="button" variant="destructive" onClick={() => setAsking('delete')}>Hapus</Button>
    </div>
    <ConfirmDialog open={asking === 'archive'} onOpenChange={(o) => !o && setAsking(null)} title="Arsipkan acara?" confirmLabel="Arsipkan"
      description="Acara tidak lagi tampil untuk publik. Anda bisa memulihkannya sebagai draf dari tab Arsip."
      onConfirm={async () => { await request(`/api/admin/acara/${event.id}/status`, 'POST', { status: 'archived' }); toast.success('Acara diarsipkan.') }} />
    <ConfirmDialog open={asking === 'delete'} onOpenChange={(o) => !o && setAsking(null)} title={`Hapus “${event.title}”?`} confirmLabel="Hapus permanen" destructive
      description="Tindakan ini tidak bisa dibatalkan."
      onConfirm={async () => { await request(`/api/admin/acara/${event.id}`, 'DELETE'); toast.success('Acara dihapus.'); await leave('/app/acara') }} />
  </Section>
}

function CheckoutSection({ event }: { event: EventDetail }) {
  const { form, set, dirty, busy, save } = useSection(event, { order_timeout_minutes: event.settings.order_timeout_minutes as number | null }, (_, f) => inSettings(event, { order_timeout_minutes: f.order_timeout_minutes ?? 15 }))
  return <Section id="checkout" title="Checkout" description="Berapa lama tiket ditahan selama pembeli mengisi data dan membayar." onSubmit={() => void save()} dirty={dirty} busy={busy}>
    <Field label="Batas waktu pesanan (menit)" htmlFor="timeout" hint="5 sampai 60 menit. Disarankan setidaknya 15 menit. Pembayaran QRIS/VA menambah 15 menit sejak dibuat.">
      <CountInput id="timeout" className="w-32" value={form.order_timeout_minutes} onChange={(v) => set('order_timeout_minutes', v)} />
    </Field>
  </Section>
}

function PaymentSection({ event }: { event: EventDetail }) {
  const s = event.settings
  const { form, set, dirty, busy, save } = useSection(event, { duitku: s.duitku, transfer: s.transfer, transfer_instructions: s.transfer_instructions, transfer_hold_hours: s.transfer_hold_hours as number | null, unpaid_checkin: s.unpaid_checkin },
    (changes) => inSettings(event, { ...changes, ...('transfer_hold_hours' in changes ? { transfer_hold_hours: changes.transfer_hold_hours ?? 24 } : {}) } as Partial<Settings>))
  return <Section id="pembayaran" title="Pembayaran" description="Cara pembeli membayar tiket berbayar." onSubmit={() => void save()} dirty={dirty} busy={busy}>
    <Toggle label="Pembayaran online lewat Duitku" hint={event.duitku_ready ? 'QRIS, virtual account bank, dan e-wallet. Lunas otomatis.' : 'Duitku belum diatur. Isi kredensial di Sistem > Pengaturan > Pembayaran.'}
      checked={form.duitku} onChange={(v) => set('duitku', v)} warning={form.duitku && !event.duitku_ready} />
    <Toggle label="Transfer manual" hint="Pembeli transfer ke rekening Anda dan mendapat tiket bertanda belum lunas. Anda menandai pesanan lunas setelah uang masuk."
      checked={form.transfer} onChange={(v) => set('transfer', v)} />
    {form.transfer && <div className="space-y-4 border-l-2 pl-4">
      <Field label="Instruksi transfer untuk acara ini" htmlFor="instructions" hint="Kosongkan untuk memakai instruksi bawaan dari Pengaturan > Pembayaran. Pembeli diminta menulis kode pesanan di berita transfer.">
        <Textarea id="instructions" rows={3} maxLength={2000} value={form.transfer_instructions} placeholder="Bank Contoh 0000000000 a.n. Panitia Acara" onChange={(e) => set('transfer_instructions', e.target.value)} />
      </Field>
      <Field label="Tahan tiket selama (jam)" htmlFor="hold" hint="1 sampai 168 jam, tidak pernah melewati waktu mulai acara. Setelah itu pesanan yang belum lunas batal.">
        <CountInput id="hold" className="w-32" value={form.transfer_hold_hours} onChange={(v) => set('transfer_hold_hours', v)} />
      </Field>
      <Toggle label="Peserta dari pesanan belum lunas boleh check-in" hint="Petugas check-in diberi tahu bahwa pesanan belum lunas." checked={form.unpaid_checkin} onChange={(v) => set('unpaid_checkin', v)} />
    </div>}
  </Section>
}

function PriceSection({ event }: { event: EventDetail }) {
  const s = event.settings
  const { form, set, dirty, busy, save } = useSection(event, { price_display: s.price_display }, (changes) => inSettings(event, changes))
  const options = [
    { value: 'separate', label: 'Harga dasar', hint: 'Pajak & biaya ditambahkan dan dirinci saat checkout.' },
    { value: 'inclusive', label: 'Harga termasuk pajak & biaya', hint: 'Pembeli melihat harga akhir per tiket di halaman acara.' },
  ] as const
  return <Section id="harga" title="Tampilan harga" description="Cara harga tiket ditampilkan di halaman acara. Jumlah yang dibayar sama." onSubmit={() => void save()} dirty={dirty} busy={busy}>
    <div role="radiogroup" aria-label="Tampilan harga" className="grid gap-2 sm:grid-cols-2">{options.map((o) =>
      <button key={o.value} type="button" role="radio" aria-checked={form.price_display === o.value} onClick={() => set('price_display', o.value)}
        className={cn('rounded-lg border p-3 text-left', form.price_display === o.value ? 'border-primary bg-primary/5' : 'hover:bg-accent')}>
        <span className="block text-sm font-medium">{o.label}</span><span className="block text-sm text-muted-foreground">{o.hint}</span>
      </button>)}</div>
  </Section>
}

function SeoSection({ event }: { event: EventDetail }) {
  const s = event.settings
  const { form, set, dirty, busy, save } = useSection(event, { seo_title: s.seo_title, seo_description: s.seo_description, seo_index: s.seo_index }, (changes) => inSettings(event, changes))
  const title = form.seo_title || event.title
  const description = (form.seo_description || event.description).replace(/\s+/g, ' ').trim().slice(0, 200)
  return <Section id="seo" title="SEO" description="Tampilan acara di hasil pencarian dan saat tautannya dibagikan." onSubmit={() => void save()} dirty={dirty} busy={busy}>
    <Field label="Judul" htmlFor="seo-title" hint="Kosongkan untuk memakai nama acara. Maks. 70 karakter.">
      <Input id="seo-title" maxLength={70} placeholder={event.title} value={form.seo_title} onChange={(e) => set('seo_title', e.target.value)} />
    </Field>
    <Field label="Deskripsi" htmlFor="seo-description" hint="Kosongkan untuk memakai awal deskripsi acara. Maks. 200 karakter.">
      <Textarea id="seo-description" rows={2} maxLength={200} value={form.seo_description} onChange={(e) => set('seo_description', e.target.value)} />
    </Field>
    <div className="min-w-0 space-y-0.5 rounded-lg border p-3" aria-label="Contoh hasil pencarian">
      <p className="break-all text-sm text-muted-foreground sm:truncate">{location.host}/acara/{event.slug}</p>
      <p className="truncate font-medium text-primary">{title}</p>
      <p className="line-clamp-2 text-sm text-muted-foreground">{description || 'Belum ada deskripsi.'}</p>
    </div>
    <Toggle label="Izinkan mesin pencari" hint="Matikan agar acara tidak muncul di Google dan tidak masuk sitemap. Tautannya tetap bisa dibuka." checked={form.seo_index} onChange={(v) => set('seo_index', v)} />
  </Section>
}

function Toggle({ label, hint, checked, onChange, warning }: { label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void; warning?: boolean }) {
  return <label className="flex cursor-pointer items-start justify-between gap-4">
    <span className="space-y-0.5"><span className="block text-sm font-medium">{label}</span><span className={cn('block text-sm', warning ? 'text-warning' : 'text-muted-foreground')}>{hint}</span></span>
    <Switch checked={checked} onCheckedChange={onChange} />
  </label>
}
