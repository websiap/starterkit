/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Note } from '@/features/notes/contract'
import { date, request, useRequest } from '@/ui/shared'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card } from '@/ui/components/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'

export default function NoteList() {
  const { data: notes, error: loadError, reload } = useRequest<Note[]>('/api/notes')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function remove(note: Note) {
    if (busy || !window.confirm(`Hapus “${note.title}” secara permanen?`)) return
    setBusy(true); setError(''); setNotice('')
    try { await request(`/api/notes/${note.id}`, 'DELETE'); reload(); setNotice('Catatan dihapus.') }
    catch (error) { setError(error instanceof Error ? error.message : 'Gagal menghapus catatan.') }
    finally { setBusy(false) }
  }

  return <div className="space-y-8">
    <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-2"><p className="text-xs font-semibold tracking-[0.2em] text-primary">CATATAN</p><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Catatan saya.</h1><p className="text-muted-foreground">Hanya Anda yang melihat catatan ini. Catatan terbit dapat dibaca siapa saja lewat tautannya.</p></div>
      <Button asChild><Link to="/app/notes/new">＋ Catatan baru</Link></Button>
    </div>
    {(error || loadError) && <Alert variant="destructive" role="alert"><AlertDescription>{error || loadError}</AlertDescription></Alert>}
    {notice && <Alert role="status"><AlertDescription>{notice}</AlertDescription></Alert>}
    {!notes ? !loadError && <p role="status">Memuat catatan…</p>
      : !notes.length ? <Card className="items-center gap-3 px-6 py-16 text-center"><h2 className="text-lg font-semibold">Belum ada catatan.</h2><p className="text-sm text-muted-foreground">Mulai dari satu ide kecil.</p><Button asChild><Link to="/app/notes/new">Tulis catatan pertama</Link></Button></Card>
      : <Card className="gap-0 overflow-hidden py-0"><Table aria-label="Daftar catatan"><TableHeader><TableRow><TableHead className="pl-5" scope="col">JUDUL</TableHead><TableHead scope="col">STATUS</TableHead><TableHead scope="col">DIPERBARUI</TableHead><TableHead scope="col"><span className="sr-only">Aksi</span></TableHead></TableRow></TableHeader>
        <TableBody>{notes.map((note) => <TableRow key={note.id}>
          <TableCell className="max-w-80 py-4 pl-5"><Link className="block truncate font-medium hover:text-primary hover:underline" to={`/app/notes/${note.id}/edit`}>{note.title}</Link></TableCell>
          <TableCell><Badge variant={note.status === 'published' ? 'default' : 'secondary'}>{note.status === 'published' ? 'Terbit' : 'Draf'}</Badge></TableCell>
          <TableCell className="text-xs text-muted-foreground">{date.format(new Date(note.updated_at))}</TableCell>
          <TableCell><div className="flex items-center justify-end gap-1">
            {note.status === 'published' && <Button variant="ghost" size="sm" asChild><a href={`/notes/${note.id}`} target="_blank" rel="noreferrer" aria-label={`Lihat ${note.title}`}>Lihat ↗</a></Button>}
            <Button variant="ghost" size="sm" asChild><Link to={`/app/notes/${note.id}/edit`} aria-label={`Edit ${note.title}`}>Edit</Link></Button>
            <Button variant="ghost" size="sm" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy} onClick={() => remove(note)} aria-label={`Hapus ${note.title}`}>Hapus</Button>
          </div></TableCell>
        </TableRow>)}</TableBody></Table></Card>}
  </div>
}
