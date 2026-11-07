/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { NOTE_LIMITS, type Note, type NoteInput } from '@/features/notes/contract'
import { useQuery } from '@tanstack/react-query'
import { request, useUnsaved } from '@/ui/shared'
import Missing from '@/ui/Missing'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'

const empty: NoteInput = { title: '', content: '', status: 'draft' }
const fields = (note: Note): NoteInput => ({ title: note.title, content: note.content, status: note.status })

/** `/app/notes/new` and `/app/notes/:id/edit`. */
export default function NoteRoute() {
  const { id } = useParams()
  if (!id) return <NoteEditor key="new" />
  return <ExistingNote key={id} id={id} />
}

function ExistingNote({ id }: { id: string }) {
  // The form reads `data` only once, so never show a cached copy that a refetch could not update.
  const { data, error: failure } = useQuery<Note>({ queryKey: [`/api/notes/${id}`], gcTime: 0, refetchOnWindowFocus: false })
  const error = failure?.message
  if (error) return error === 'Catatan tidak ditemukan.' || error === 'ID tidak valid.' ? <Missing /> : <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>
  return data ? <NoteEditor note={data} /> : <p role="status">Memuat catatan…</p>
}

function NoteEditor({ note }: { note?: Note }) {
  const initial = note ? fields(note) : empty
  const [form, setForm] = useState(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(note)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const bypass = useUnsaved(dirty, busy)
  const navigate = useNavigate()

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await request<Note>(saved ? `/api/notes/${saved.id}` : '/api/notes', saved ? 'PUT' : 'POST', form)
      setForm(fields(result)); setBaseline(fields(result)); setSaved(result)
      if (!saved) { bypass.current = true; await navigate(`/app/notes/${result.id}/edit`, { replace: true }) }
      else setNotice(result.status === 'published' ? 'Tersimpan dan terbit.' : 'Draf tersimpan.')
    } catch (error) { setError(error instanceof Error ? error.message : 'Gagal menyimpan catatan.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div><p className="mb-2 text-xs font-semibold tracking-widest text-muted-foreground">CATATAN / {saved ? 'EDIT' : 'BARU'}</p><h1 className="text-3xl font-semibold tracking-tight">{saved ? 'Sunting catatan.' : 'Catatan baru.'}</h1></div>
      <Button variant="ghost" asChild><Link to="/app/notes">← Semua catatan</Link></Button>
    </div>
    {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
    {notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    <Card><CardContent><form onSubmit={save}><fieldset disabled={busy} className="space-y-6">
      <div className="space-y-2"><Label htmlFor="title">Judul</Label><Input id="title" autoFocus required maxLength={NOTE_LIMITS.title} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></div>
      <div className="space-y-2"><Label htmlFor="content">Isi</Label><Textarea id="content" className="min-h-[320px] resize-y leading-relaxed" required maxLength={NOTE_LIMITS.content} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} aria-describedby="content-help" /><p id="content-help" className="text-xs text-muted-foreground">Teks biasa; baris baru dipertahankan. {form.content.length.toLocaleString('id-ID')} / {NOTE_LIMITS.content.toLocaleString('id-ID')} karakter.</p></div>
      <div className="space-y-2"><Label htmlFor="status">Status</Label><select id="status" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-72" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as NoteInput['status'] })}><option value="draft">Draf — hanya Anda</option><option value="published">Terbit — siapa saja dengan tautan</option></select></div>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit">{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        {saved?.status === 'published' && <Button variant="outline" asChild><a href={`/notes/${saved.id}`} target="_blank" rel="noreferrer">Lihat halaman publik ↗</a></Button>}
        {dirty && <span className="text-xs text-amber-700" role="status">Ada perubahan belum disimpan</span>}
      </div>
    </fieldset></form></CardContent></Card>
  </div>
}
