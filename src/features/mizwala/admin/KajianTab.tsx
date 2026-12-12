/** @jsxImportSource react */
// Kajian: talks with speaker, date, time, place, and an optional poster, shown on "Jadwal kajian" slides.
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { KajianInput, MediaList } from '../contract'
import { longDate, type Kajian } from '../lib/info'
import { MediaThumb } from './MediaLibrary'

const KAJIAN = '/api/admin/mizwala/info/kajian'
const EMPTY: KajianInput = { title: '', speaker: '', date: '', time: '', place: '', mediaId: null }

export default function KajianTab() {
  const list = useQuery<{ kajian: Kajian[] }>({ queryKey: [KAJIAN] }).data?.kajian
  const images = (useQuery<MediaList>({ queryKey: ['/api/admin/mizwala/media'] }).data?.media ?? []).filter(m => m.ready && m.kind === 'image')
  const [form, setForm] = useState<KajianInput>(EMPTY)
  const [editing, setEditing] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const now = new Date().toLocaleDateString('sv')
  const set = (patch: Partial<KajianInput>) => setForm(f => ({ ...f, ...patch }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      await request(editing ? `${KAJIAN}/${editing}` : KAJIAN, editing ? 'PATCH' : 'POST', form)
      toast.success(editing ? 'Kajian disimpan.' : 'Kajian ditambahkan.')
      setForm(EMPTY); setEditing(null)
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <Card><CardHeader><CardTitle>{editing ? 'Ubah kajian' : 'Tambah kajian'}</CardTitle>
      <CardDescription>Slide "Jadwal kajian" menampilkan empat kajian terdekat. Bila hanya satu dan ada posternya, posternya yang tampil.</CardDescription></CardHeader>
      <CardContent><form onSubmit={submit}><fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1"><Label htmlFor="kajian-title">Judul</Label><Input id="kajian-title" required maxLength={80} value={form.title} onChange={e => set({ title: e.target.value })} placeholder="Tafsir Jalalain" /></div>
          <div className="space-y-1"><Label htmlFor="kajian-speaker">Pemateri</Label><Input id="kajian-speaker" maxLength={60} value={form.speaker} onChange={e => set({ speaker: e.target.value })} placeholder="Ust. Ahmad" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="kajian-date">Tanggal</Label><Input id="kajian-date" type="date" required value={form.date} onChange={e => set({ date: e.target.value })} /></div>
            <div className="space-y-1"><Label htmlFor="kajian-time">Jam</Label><Input id="kajian-time" type="time" value={form.time} onChange={e => set({ time: e.target.value })} /></div>
          </div>
          <div className="space-y-1"><Label htmlFor="kajian-place">Tempat</Label><Input id="kajian-place" maxLength={60} value={form.place} onChange={e => set({ place: e.target.value })} placeholder="Ruang utama" /></div>
        </div>
        <div className="space-y-2"><p className="text-sm font-medium">Poster (opsional)</p>
          {images.length === 0 ? <p className="text-sm text-muted-foreground">Unggah gambar di <Link className="underline" to="/admin/mizwala/media">Media</Link> untuk memakai poster.</p> :
            <div role="radiogroup" aria-label="Poster" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              <button type="button" role="radio" aria-checked={!form.mediaId} className={`grid aspect-video place-items-center rounded-md border-2 text-xs ${!form.mediaId ? 'border-primary' : 'border-dashed'}`} onClick={() => set({ mediaId: null })}>Tanpa poster</button>
              {images.map(item => <button key={item.id} type="button" role="radio" aria-checked={form.mediaId === item.id} title={item.name} className={`overflow-hidden rounded-md border-2 ${form.mediaId === item.id ? 'border-primary' : 'border-transparent'}`} onClick={() => set({ mediaId: item.id })}>
                <MediaThumb media={item} className="aspect-video w-full" /></button>)}
            </div>}</div>
        <div className="flex gap-2"><Button type="submit">{editing ? 'Simpan kajian' : 'Tambah kajian'}</Button>{editing && <Button type="button" variant="ghost" onClick={() => { setForm(EMPTY); setEditing(null) }}>Batal</Button>}</div>
      </fieldset></form></CardContent></Card>

    <ul className="divide-y rounded-md border text-sm">{list?.length ? list.map(k => <li key={k.id} className={`flex flex-wrap items-center gap-3 px-3 py-2 ${k.date < now ? 'text-muted-foreground' : ''}`}>
      <span className="w-56">{longDate(k.date)}{k.time && `, ${k.time}`}</span>
      <span className="flex-1"><strong>{k.title}</strong>{k.speaker && ` · ${k.speaker}`}{k.place && ` · ${k.place}`}{k.mediaId && ' · poster'}</span>
      <Button variant="ghost" size="sm" onClick={() => { const { id, ...input } = k; setForm(input); setEditing(id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>Ubah</Button>
      <Button variant="ghost" size="sm" onClick={() => { if (window.confirm(`Hapus kajian "${k.title}"?`)) void request(`${KAJIAN}/${k.id}`, 'DELETE').catch(e => toast.error(e.message)) }}>Hapus</Button>
    </li>) : <li className="px-3 py-3 text-muted-foreground">{list ? 'Belum ada kajian.' : 'Memuat…'}</li>}</ul>
  </div>
}
