/** @jsxImportSource react */
// Slide: what plays on the TV's main area. Order by drag and drop (or the arrow buttons), duration, schedule,
// exclusive (only exclusive slides play while one is due), full screen. A live preview plays the enabled slides.
import { useMemo, useState, type DragEvent, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { getPublicSettings } from '@/ui/site'
import { request } from '@/ui/shared'
import type { Books, MediaList, SlideInput, SlideRow, TickerRow } from '../contract'
import { ALWAYS, DEFAULT_DURATION_S, SLIDE_TYPES, type SlideType } from '../lib/slides'
import { MediaThumb } from './MediaLibrary'
import { displayConfig } from '../lib/config'
import TvPreview from './TvPreview'

const SLIDES = '/api/admin/mizwala/slides'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'
const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']
const EMPTY: SlideInput = { type: 'image', mediaId: null, ref: null, title: '', body: '', url: '', durationS: DEFAULT_DURATION_S, exclusive: false, fullscreen: false, enabled: true, schedule: ALWAYS }

function scheduleText(slide: SlideRow) {
  const s = slide.schedule
  const parts = [s.from || s.until ? `${s.from ?? '…'} s.d. ${s.until ?? '…'}` : '', s.days.length ? s.days.map(d => DAYS[d]).join(', ') : '', s.start ? `${s.start}–${s.end}` : '']
  return parts.filter(Boolean).join(' · ') || 'Setiap saat'
}
const INFO_TEXT: Partial<Record<SlideType, string>> = { quote: 'Kutipan bergantian', kajian: 'Empat kajian terdekat', officers: 'Imam dan muadzin hari ini', friday: 'Jumat terdekat', ramadhan: 'Petugas tarawih malam ini', qurban: 'Peserta dan slot tersedia' }
const describe = (slide: SlideRow, books: Books['books']) => slide.type === 'image' || slide.type === 'video' ? slide.mediaName ?? '(media terhapus)'
  : slide.type === 'text' ? slide.title || slide.body : slide.type === 'finance' ? books.find(b => b.id === slide.ref)?.name ?? 'Buku kas'
  : slide.type === 'ramadhan' && slide.ref ? `${INFO_TEXT.ramadhan} · ${books.find(b => b.id === slide.ref)?.name ?? 'buku infaq'}`
  : INFO_TEXT[slide.type] ?? slide.url

function SlideForm({ initial, editingId, media, books, onDone }: { initial: SlideInput; editingId: number | null; media: MediaList | undefined; books: Books['books']; onDone: () => void }) {
  const [form, setForm] = useState<SlideInput>(initial)
  const [busy, setBusy] = useState(false)
  const set = (patch: Partial<SlideInput>) => setForm(current => ({ ...current, ...patch }))
  const setSchedule = (patch: Partial<SlideInput['schedule']>) => setForm(current => ({ ...current, schedule: { ...current.schedule, ...patch } }))
  const choices = (media?.media ?? []).filter(item => item.ready && item.kind === form.type)
  const untilEnd = form.type === 'video' && form.durationS === null

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request(editingId ? `${SLIDES}/${editingId}` : SLIDES, editingId ? 'PATCH' : 'POST', form)
      toast.success(editingId ? 'Slide disimpan.' : 'Slide ditambahkan.')
      onDone()
    } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }

  return <form onSubmit={submit}><fieldset disabled={busy} className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2"><Label htmlFor="slide-type">Jenis</Label>
        <select id="slide-type" className={selectClass} value={form.type} onChange={event => { const type = event.target.value as SlideType; set({ type, mediaId: null, ref: type === 'finance' ? books[0]?.id ?? null : null, durationS: type === 'video' ? null : form.durationS ?? DEFAULT_DURATION_S }) }}>
          {Object.entries(SLIDE_TYPES).map(([value, type]) => <option key={value} value={value}>{type.label}</option>)}
        </select></div>
      <div className="space-y-2"><Label htmlFor="slide-duration">Durasi (detik)</Label>
        <Input id="slide-duration" type="number" min={5} max={600} disabled={untilEnd} value={form.durationS ?? ''} onChange={event => set({ durationS: event.target.value === '' ? DEFAULT_DURATION_S : Number(event.target.value) })} />
        {form.type === 'video' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={untilEnd} onChange={event => set({ durationS: event.target.checked ? null : DEFAULT_DURATION_S * 3 })} /> Putar sampai video selesai</label>}</div>
    </div>

    {(form.type === 'image' || form.type === 'video') && <div className="space-y-2">
      <p className="text-sm font-medium">{form.type === 'image' ? 'Gambar' : 'Video'}</p>
      {choices.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada {form.type === 'image' ? 'gambar' : 'video'}. Unggah dulu di <Link className="underline" to="/admin/mizwala/media">Media</Link>.</p> :
        <div role="radiogroup" aria-label="Pilih media" className="grid grid-cols-3 gap-2 sm:grid-cols-4">{choices.map(item => <button key={item.id} type="button" role="radio" aria-checked={form.mediaId === item.id} title={item.name}
          className={`overflow-hidden rounded-md border-2 text-left ${form.mediaId === item.id ? 'border-primary' : 'border-transparent'}`} onClick={() => set({ mediaId: item.id })}>
          <MediaThumb media={item} className="aspect-video w-full" /><span className="block truncate px-1 py-0.5 text-xs">{item.name}</span></button>)}</div>}
    </div>}

    {form.type === 'finance' && <div className="space-y-2"><Label htmlFor="slide-book">Buku kas</Label>
      {books.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada buku kas. Buat dulu di <Link className="underline" to="/admin/mizwala/info?tab=kas">Info masjid → Kas</Link>.</p> :
        <select id="slide-book" className={selectClass} value={form.ref ?? ''} onChange={event => set({ ref: Number(event.target.value) })}>{books.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</div>}

    {form.type === 'ramadhan' && <div className="space-y-2"><Label htmlFor="slide-infaq">Buku infaq Ramadhan (boleh kosong)</Label>
      <select id="slide-infaq" className={selectClass} value={form.ref ?? ''} onChange={event => set({ ref: event.target.value ? Number(event.target.value) : null })}>
        <option value="">Tanpa buku infaq</option>{books.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      <p className="text-sm text-muted-foreground">Petugas malam ini dari <Link className="underline" to="/admin/mizwala/musiman">Ramadhan &amp; qurban</Link>; buku infaq dibuat di <Link className="underline" to="/admin/mizwala/info?tab=kas">Info masjid → Kas</Link>.</p></div>}

    {form.type === 'qurban' && <p className="text-sm text-muted-foreground">Isinya diambil dari <Link className="underline" to="/admin/mizwala/musiman?tab=qurban">Ramadhan &amp; qurban</Link>. Bila belum ada hewan, slide dilewati.</p>}

    {(form.type === 'quote' || form.type === 'kajian' || form.type === 'officers' || form.type === 'friday') && <p className="text-sm text-muted-foreground">
      Isinya diambil dari <Link className="underline" to={`/admin/mizwala/info?tab=${{ quote: 'kutipan', kajian: 'kajian', officers: 'petugas', friday: 'petugas' }[form.type]}`}>Info masjid</Link>. Bila datanya kosong, slide dilewati.</p>}

    {form.type === 'text' && <div className="grid gap-4">
      <div className="space-y-2"><Label htmlFor="slide-title">Judul</Label><Input id="slide-title" maxLength={80} value={form.title} onChange={event => set({ title: event.target.value })} placeholder="Kerja bakti" /></div>
      <div className="space-y-2"><Label htmlFor="slide-body">Isi</Label><Textarea id="slide-body" maxLength={500} rows={4} value={form.body} onChange={event => set({ body: event.target.value })} placeholder="Ahad, 20 Desember, pukul 07.00. Mohon membawa alat kebersihan." /></div>
    </div>}

    {(form.type === 'youtube' || form.type === 'web') && <div className="space-y-2"><Label htmlFor="slide-url">{form.type === 'youtube' ? 'Tautan YouTube' : 'Alamat web (https://)'}</Label>
      <Input id="slide-url" type="url" required value={form.url} onChange={event => set({ url: event.target.value })} placeholder={form.type === 'youtube' ? 'https://youtu.be/…' : 'https://'} />
      <p className="text-xs text-muted-foreground">Hanya tampil saat TV online; dilewati saat offline.{form.type === 'web' ? ' Sebagian situs menolak ditampilkan di dalam halaman lain.' : ''}</p></div>}

    <fieldset className="space-y-3 rounded-md border p-4"><legend className="px-1 text-sm font-medium">Jadwal (kosongkan untuk setiap saat)</legend>
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1"><Label htmlFor="slide-from" className="text-xs">Mulai tanggal</Label><Input id="slide-from" type="date" value={form.schedule.from ?? ''} onChange={event => setSchedule({ from: event.target.value || null })} /></div>
        <div className="space-y-1"><Label htmlFor="slide-until" className="text-xs">Sampai tanggal</Label><Input id="slide-until" type="date" value={form.schedule.until ?? ''} onChange={event => setSchedule({ until: event.target.value || null })} /></div>
        <div className="space-y-1"><Label htmlFor="slide-start" className="text-xs">Dari jam</Label><Input id="slide-start" type="time" value={form.schedule.start ?? ''} onChange={event => setSchedule({ start: event.target.value || null })} /></div>
        <div className="space-y-1"><Label htmlFor="slide-end" className="text-xs">Sampai jam</Label><Input id="slide-end" type="time" value={form.schedule.end ?? ''} onChange={event => setSchedule({ end: event.target.value || null })} /></div>
      </div>
      <div className="flex flex-wrap gap-3" role="group" aria-label="Hari">{DAYS.map((day, index) => <label key={day} className="flex items-center gap-1.5 text-sm">
        <input type="checkbox" checked={form.schedule.days.includes(index)} onChange={event => setSchedule({ days: event.target.checked ? [...form.schedule.days, index].sort() : form.schedule.days.filter(d => d !== index) })} />{day}</label>)}</div>
    </fieldset>

    <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" checked={form.enabled} onChange={event => set({ enabled: event.target.checked })} /> Aktif</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={form.fullscreen} onChange={event => set({ fullscreen: event.target.checked })} /> Layar penuh (jadwal sholat disembunyikan; jam, hitung mundur, dan teks berjalan tetap)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={form.exclusive} onChange={event => set({ exclusive: event.target.checked })} /> Eksklusif (saat jadwalnya tiba, hanya slide eksklusif yang tampil)</label>
    </div>
    <div className="flex gap-2"><Button type="submit">{editingId ? 'Simpan slide' : 'Tambah slide'}</Button>{editingId && <Button type="button" variant="ghost" onClick={onDone}>Batal</Button>}</div>
  </fieldset></form>
}

export default function SlidesPage() {
  const { data } = useQuery<{ slides: SlideRow[] }>({ queryKey: [SLIDES] })
  const media = useQuery<MediaList>({ queryKey: ['/api/admin/mizwala/media'] }).data
  const books = useQuery<Books>({ queryKey: ['/api/admin/mizwala/info/books'] }).data?.books ?? []
  const tickerRows = useQuery<{ rows: TickerRow[] }>({ queryKey: ['/api/admin/mizwala/ticker'] }).data?.rows
  const [editing, setEditing] = useState<{ id: number | null; input: SlideInput; key: number }>({ id: null, input: EMPTY, key: 0 })
  const [dragged, setDragged] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const slides = data?.slides ?? []
  const previewSlides = useMemo(() => slides.filter(slide => slide.enabled), [slides])
  const ticker = useMemo(() => (tickerRows ?? []).filter(row => row.enabled).map(({ label, text }) => ({ label, text })), [tickerRows])
  const settings = useMemo(() => getPublicSettings() as Record<string, unknown>, [])

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true)
    try { await action(); if (done) toast.success(done) } catch (failure) { toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  const reorder = (ids: number[]) => run(() => request(`${SLIDES}/order`, 'PUT', { ids }))
  const move = (from: number, to: number) => { if (to < 0 || to >= slides.length) return; const ids = slides.map(s => s.id); const [id] = ids.splice(from, 1); ids.splice(to, 0, id); void reorder(ids) }
  const drop = (event: DragEvent, to: number) => { event.preventDefault(); const from = slides.findIndex(s => s.id === dragged); setDragged(null); if (from >= 0 && from !== to) move(from, to) }
  const startEdit = (slide: SlideRow) => { const { id, mediaName: _n, ...input } = slide; setEditing({ id, input, key: Date.now() }); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  const reset = () => setEditing({ id: null, input: EMPTY, key: Date.now() })

  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Slide</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Isi area utama layar TV, tampil bergantian sesuai urutan. Slide berhenti 15 menit sebelum waktu sholat dan diganti hitung mundur besar.</p>
      {displayConfig(settings).template === 'fokus' && <p role="status" className="mt-3 max-w-2xl rounded-md border bg-muted px-3 py-2 text-sm">Template Fokus tidak menampilkan slide. Slide di sini hanya tampil di TV yang memakai template lain; ganti di <Link className="underline" to="/admin/mizwala/tampilan">Tampilan layar</Link> atau per TV di <Link className="underline" to="/admin/mizwala/layar">Layar</Link>.</p>}</div>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(340px,42%)]">
      <div className="space-y-6">
        <Card><CardHeader><CardTitle>{editing.id ? 'Ubah slide' : 'Tambah slide'}</CardTitle></CardHeader>
          <CardContent><SlideForm key={editing.key} initial={editing.input} editingId={editing.id} media={media} books={books} onDone={reset} /></CardContent></Card>
        <Card><CardHeader><CardTitle>Urutan</CardTitle><CardDescription>Seret baris untuk mengubah urutan, atau pakai tombol panah.</CardDescription></CardHeader>
          <CardContent>
            <ol className="divide-y rounded-md border">{slides.length ? slides.map((slide, index) => <li key={slide.id} draggable onDragStart={() => setDragged(slide.id)} onDragOver={event => event.preventDefault()} onDrop={event => drop(event, index)}
              className={`flex flex-wrap items-center gap-3 px-3 py-2 text-sm ${dragged === slide.id ? 'opacity-50' : ''}`}>
              <span aria-hidden className="cursor-grab select-none text-muted-foreground">⋮⋮</span>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2"><strong>{index + 1}. {SLIDE_TYPES[slide.type].label.replace(/ \(.*\)$/, '')}</strong>
                  {!slide.enabled && <Badge variant="outline">Nonaktif</Badge>}{slide.exclusive && <Badge>Eksklusif</Badge>}{slide.fullscreen && <Badge variant="secondary">Layar penuh</Badge>}
                  {SLIDE_TYPES[slide.type].online && <Badge variant="outline">Butuh internet</Badge>}</div>
                <p className="truncate text-muted-foreground">{describe(slide, books)} · {slide.durationS === null ? 'sampai selesai' : `${slide.durationS} detik`} · {scheduleText(slide)}</p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" disabled={busy || index === 0} aria-label={`Naikkan slide ${index + 1}`} onClick={() => move(index, index - 1)}>↑</Button>
                <Button variant="ghost" size="sm" disabled={busy || index === slides.length - 1} aria-label={`Turunkan slide ${index + 1}`} onClick={() => move(index, index + 1)}>↓</Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => startEdit(slide)}>Ubah</Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => { if (window.confirm('Hapus slide ini?')) void run(() => request(`${SLIDES}/${slide.id}`, 'DELETE'), 'Slide dihapus.') }}>Hapus</Button>
              </div>
            </li>) : <li className="px-3 py-3 text-sm text-muted-foreground">Belum ada slide.</li>}</ol>
          </CardContent></Card>
      </div>
      <TvPreview settings={settings} ticker={ticker} slides={previewSlides} description="Memutar slide aktif yang sudah disimpan, sesuai urutan dan jadwalnya." />
    </div>
  </div>
}
