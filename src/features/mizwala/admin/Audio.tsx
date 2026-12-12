/** @jsxImportSource react */
// Audio: the adzan files, and playlists (murottal, tarhim) that end just before adzan, start after sholat, or start at a
// fixed time. Every TV downloads the files and plays them by its own clock, so they play without internet too.
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { AudioScheduleInput, AudioScheduleRow, AudioSettings, Media, MediaList } from '../contract'
import { AUDIO_MODES, AUDIO_OFFSET_MAX, duration, type AdzanAudio, type AudioMode } from '../lib/audio'
import { WEEKDAYS } from '../lib/info'
import { hhmm, OBLIGATORY, PRAYER_LABELS } from '../lib/prayer'

const AUDIO = '/api/admin/mizwala/audio'
const selectClass = 'h-9 w-full rounded-md border border-input bg-background px-3 text-sm'
const EMPTY: AudioScheduleInput = { name: '', mode: 'before', prayers: ['subuh'], atMin: null, offsetMin: 0, days: [], items: [], catchUp: true, enabled: true }

const fail = (error: unknown) => toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.')

/** "Selesai tepat saat adzan Subuh, Maghrib · setiap hari". */
export function scheduleSummary(s: Pick<AudioScheduleInput, 'mode' | 'prayers' | 'atMin' | 'offsetMin' | 'days'>): string {
  const prayers = s.prayers.map(p => PRAYER_LABELS[p]).join(', ')
  const when = s.mode === 'before' ? `Selesai ${s.offsetMin ? `${s.offsetMin} menit sebelum` : 'tepat saat'} adzan ${prayers}`
    : s.mode === 'after' ? `Mulai ${s.offsetMin ? `${s.offsetMin} menit ` : ''}setelah sholat ${prayers} selesai`
      : `Mulai pukul ${s.atMin === null ? '…' : hhmm(s.atMin)}`
  return `${when} · ${s.days.length ? s.days.map(d => WEEKDAYS[d]).join(', ') : 'setiap hari'}`
}

const fileLabel = (m: Media) => `${m.name}${m.durationS ? ` (${duration(m.durationS)})` : ' (durasi tidak diketahui)'}`

function AdzanCard({ adzan, files }: { adzan: AdzanAudio; files: Media[] }) {
  const [form, setForm] = useState(adzan)
  const [busy, setBusy] = useState(false)
  const dirty = form.subuh !== adzan.subuh || form.other !== adzan.other
  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await request(`${AUDIO}/adzan`, 'PUT', form); toast.success('File adzan disimpan.') } catch (error) { fail(error) } finally { setBusy(false) }
  }
  const picker = (id: string, label: string, slot: keyof AdzanAudio) => <div className="space-y-1"><Label htmlFor={id}>{label}</Label>
    <select id={id} className={selectClass} value={form[slot] ?? ''} onChange={e => setForm(f => ({ ...f, [slot]: e.target.value || null }))}>
      <option value="">Tanpa suara adzan</option>{files.map(m => <option key={m.id} value={m.id}>{fileLabel(m)}</option>)}</select></div>
  return <Card><CardHeader><CardTitle>Adzan</CardTitle>
    <CardDescription>Diputar di awal fase Adzan. Lama fase adzan mengikuti panjang file, ditambah 10 detik. Coba di TV lewat Fase ibadah → Uji di TV → Adzan.</CardDescription></CardHeader>
    <CardContent><form onSubmit={save}><fieldset disabled={busy} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">{picker('adzan-subuh', 'Adzan Subuh', 'subuh')}{picker('adzan-other', 'Adzan Dzuhur, Ashar, Maghrib, Isya (dan Jumat)', 'other')}</div>
      <Button type="submit" disabled={!dirty}>Simpan adzan</Button>
    </fieldset></form></CardContent></Card>
}

function ScheduleForm({ initial, editingId, files, onDone }: { initial: AudioScheduleInput; editingId: number | null; files: Media[]; onDone: () => void }) {
  const [form, setForm] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [pick, setPick] = useState('')
  const set = (patch: Partial<AudioScheduleInput>) => setForm(f => ({ ...f, ...patch }))
  const byId = new Map(files.map(m => [m.id, m]))
  const total = form.items.every(id => byId.get(id)?.durationS) ? form.items.reduce((sum, id) => sum + byId.get(id)!.durationS!, 0) : null
  const move = (from: number, to: number) => { if (to < 0 || to >= form.items.length) return; const items = [...form.items]; const [id] = items.splice(from, 1); items.splice(to, 0, id); set({ items }) }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request(editingId ? `${AUDIO}/schedules/${editingId}` : `${AUDIO}/schedules`, editingId ? 'PATCH' : 'POST', form)
      toast.success(editingId ? 'Jadwal audio disimpan.' : 'Jadwal audio ditambahkan.')
      onDone()
    } catch (error) { fail(error) } finally { setBusy(false) }
  }

  return <form onSubmit={submit}><fieldset disabled={busy} className="space-y-4">
    <div className="space-y-1"><Label htmlFor="audio-name">Nama</Label><Input id="audio-name" required maxLength={60} value={form.name} onChange={e => set({ name: e.target.value })} placeholder="Murottal sebelum Subuh" /></div>
    <div className="space-y-2"><p className="text-sm font-medium">Kapan</p>
      <div role="radiogroup" aria-label="Kapan" className="flex flex-wrap gap-4 text-sm">{(Object.keys(AUDIO_MODES) as AudioMode[]).map(mode => <label key={mode} className="flex items-center gap-2">
        <input type="radio" name="audio-mode" checked={form.mode === mode} onChange={() => set({ mode, prayers: mode === 'fixed' ? [] : form.prayers.length ? form.prayers : ['subuh'], atMin: mode === 'fixed' ? form.atMin ?? 4 * 60 : null })} />{AUDIO_MODES[mode]}</label>)}</div></div>
    {form.mode === 'fixed' ? <div className="space-y-1"><Label htmlFor="audio-at">Jam mulai</Label>
      <Input id="audio-at" type="time" required className="w-36" value={form.atMin === null ? '' : hhmm(form.atMin)} onChange={e => { const [h, m] = e.target.value.split(':').map(Number); set({ atMin: Number.isInteger(h) && Number.isInteger(m) ? h * 60 + m : null }) }} /></div>
      : <>
        <div className="space-y-2"><p className="text-sm font-medium">Sholat</p><div className="flex flex-wrap gap-4 text-sm">{OBLIGATORY.map(p => <label key={p} className="flex items-center gap-2">
          <input type="checkbox" checked={form.prayers.includes(p)} onChange={e => set({ prayers: e.target.checked ? OBLIGATORY.filter(q => q === p || form.prayers.includes(q)) : form.prayers.filter(q => q !== p) })} />{PRAYER_LABELS[p]}</label>)}</div></div>
        <div className="flex flex-wrap items-center gap-2 text-sm"><Label htmlFor="audio-offset">{form.mode === 'before' ? 'Selesai' : 'Mulai'}</Label>
          <Input id="audio-offset" type="number" min={0} max={AUDIO_OFFSET_MAX} className="w-20" value={form.offsetMin} onChange={e => set({ offsetMin: Math.max(0, Math.min(AUDIO_OFFSET_MAX, Math.round(Number(e.target.value) || 0))) })} />
          <span>{form.mode === 'before' ? 'menit sebelum adzan (0 = tepat saat adzan)' : 'menit setelah sholat selesai (akhir fase Sholat)'}</span></div>
      </>}
    <div className="space-y-2"><p className="text-sm font-medium">Hari <span className="font-normal text-muted-foreground">(tidak dipilih = setiap hari)</span></p>
      <div className="flex flex-wrap gap-4 text-sm">{WEEKDAYS.map((day, index) => <label key={day} className="flex items-center gap-2">
        <input type="checkbox" checked={form.days.includes(index)} onChange={e => set({ days: e.target.checked ? [...form.days, index].sort() : form.days.filter(d => d !== index) })} />{day}</label>)}</div></div>
    <div className="space-y-2"><p className="text-sm font-medium">Daftar putar</p>
      {files.length === 0 ? <p className="text-sm text-muted-foreground">Unggah file MP3 atau M4A di <Link className="underline" to="/admin/mizwala/media">Media</Link> dulu.</p> : <div className="flex gap-2">
        <select aria-label="File audio" className={selectClass} value={pick} onChange={e => setPick(e.target.value)}>
          <option value="">Pilih file…</option>{files.map(m => <option key={m.id} value={m.id} disabled={!m.durationS}>{fileLabel(m)}</option>)}</select>
        <Button type="button" variant="outline" disabled={!pick} onClick={() => { set({ items: [...form.items, pick] }); setPick('') }}>Tambah</Button></div>}
      {form.items.length > 0 && <ol className="divide-y rounded-md border text-sm">{form.items.map((id, index) => <li key={`${id}-${index}`} className="flex items-center gap-2 px-3 py-1.5">
        <span className="flex-1">{index + 1}. {byId.get(id)?.name ?? '(file terhapus)'}</span><span className="text-muted-foreground">{byId.get(id)?.durationS ? duration(byId.get(id)!.durationS!) : ''}</span>
        <Button type="button" variant="ghost" size="sm" aria-label="Naikkan" disabled={index === 0} onClick={() => move(index, index - 1)}>↑</Button>
        <Button type="button" variant="ghost" size="sm" aria-label="Turunkan" disabled={index === form.items.length - 1} onClick={() => move(index, index + 1)}>↓</Button>
        <Button type="button" variant="ghost" size="sm" aria-label="Keluarkan" onClick={() => set({ items: form.items.filter((_, i) => i !== index) })}>✕</Button></li>)}
        <li className="px-3 py-1.5 text-muted-foreground">Total {total === null ? 'tidak diketahui' : duration(total)}</li></ol>}</div>
    <div className="space-y-2 text-sm">
      <label className="flex items-center gap-2"><input type="checkbox" checked={form.catchUp} onChange={e => set({ catchUp: e.target.checked })} /> Bila TV baru menyala di tengah jadwal, putar dari posisi yang seharusnya</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={form.enabled} onChange={e => set({ enabled: e.target.checked })} /> Aktif</label>
    </div>
    <p className="text-sm text-muted-foreground">{scheduleSummary(form)}. Audio berhenti saat adzan, iqomah, khutbah, dan sholat.</p>
    <div className="flex gap-2"><Button type="submit">{editingId ? 'Simpan jadwal' : 'Tambah jadwal'}</Button>{editingId && <Button type="button" variant="ghost" onClick={onDone}>Batal</Button>}</div>
  </fieldset></form>
}

export default function Audio() {
  const data = useQuery<AudioSettings>({ queryKey: [AUDIO] }).data
  const files = (useQuery<MediaList>({ queryKey: ['/api/admin/mizwala/media'] }).data?.media ?? []).filter(m => m.ready && m.kind === 'audio')
  const [editing, setEditing] = useState<{ id: number | null; input: AudioScheduleInput; key: number }>({ id: null, input: EMPTY, key: 0 })
  const reset = () => setEditing({ id: null, input: EMPTY, key: Date.now() })
  const edit = (row: AudioScheduleRow) => { const { id, itemNames: _n, totalS: _t, ...input } = row; setEditing({ id, input, key: Date.now() }); window.scrollTo({ top: 0, behavior: 'smooth' }) }

  async function stop() {
    try {
      const { screens } = await request<{ screens: number }>(`${AUDIO}/stop`, 'POST')
      if (screens) toast.success(`Audio dihentikan di ${screens} layar.`)
      else toast.error('Tidak ada layar yang sedang online.')
    } catch (error) { fail(error) }
  }

  return <div className="space-y-6">
    <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">MIZWALA</p><h1 className="text-3xl font-semibold tracking-tight">Audio</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Suara adzan, dan murottal atau tarhim yang selesai tepat sebelum adzan. TV mengunduh filenya dan memutar sesuai jamnya sendiri, jadi tetap jalan tanpa internet. Aktifkan izin suara otomatis (autoplay) di aplikasi kiosk TV.</p></div>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(300px,36%)]">
      <div className="space-y-6">
        {data && <AdzanCard key={`${data.adzan.subuh}-${data.adzan.other}`} adzan={data.adzan} files={files} />}
        <Card><CardHeader><CardTitle>{editing.id ? 'Ubah jadwal audio' : 'Tambah jadwal audio'}</CardTitle>
          <CardDescription>Contoh: murottal yang selesai tepat saat adzan Subuh, atau kajian rekaman setiap Ahad pukul 05.30.</CardDescription></CardHeader>
          <CardContent><ScheduleForm key={editing.key} initial={editing.input} editingId={editing.id} files={files} onDone={reset} /></CardContent></Card>
      </div>
      <div className="space-y-6">
        <Card><CardHeader><CardTitle>Jadwal audio</CardTitle><CardDescription>Bila dua jadwal bersamaan, yang lebih atas yang diputar.</CardDescription></CardHeader>
          <CardContent><ul className="divide-y rounded-md border text-sm">{data?.schedules.length ? data.schedules.map(row => <li key={row.id} className={`space-y-1 px-3 py-2 ${row.enabled ? '' : 'text-muted-foreground'}`}>
            <div className="flex items-center gap-2"><strong className="flex-1">{row.name}{!row.enabled && ' (nonaktif)'}</strong>
              <Button variant="ghost" size="sm" onClick={() => edit(row)}>Ubah</Button>
              <Button variant="ghost" size="sm" onClick={() => { if (window.confirm(`Hapus jadwal audio "${row.name}"?`)) void request(`${AUDIO}/schedules/${row.id}`, 'DELETE').then(() => { if (editing.id === row.id) reset() }).catch(fail) }}>Hapus</Button></div>
            <p className="text-muted-foreground">{scheduleSummary(row)}</p>
            <p className="text-muted-foreground">{row.items.length} file · {row.totalS === null ? 'durasi tidak diketahui (tidak akan diputar)' : duration(row.totalS)}</p>
          </li>) : <li className="px-3 py-3 text-muted-foreground">{data ? 'Belum ada jadwal audio.' : 'Memuat…'}</li>}</ul></CardContent></Card>
        <Card><CardHeader><CardTitle>Hentikan audio</CardTitle><CardDescription>Menghentikan suara yang sedang diputar di semua TV yang online. Jadwal berikutnya tetap berjalan.</CardDescription></CardHeader>
          <CardContent><Button variant="outline" onClick={() => void stop()}>Hentikan audio di TV</Button></CardContent></Card>
      </div>
    </div>
  </div>
}
