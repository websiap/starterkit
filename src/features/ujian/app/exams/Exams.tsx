/** @jsxImportSource react */
// `/app/ujian`: the exams this person may work on (SPEC 7).
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ClipboardList, Plus } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/ui/components/dialog'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { EmptyState, PageHeader } from '@/ui/page'
import { request } from '@/ui/shared'
import type { ExamSummary } from '../../contract'
import { useWords } from '../words'

export default function Exams() {
  const { data, error, refetch } = useQuery<{ exams: ExamSummary[] }>({ queryKey: ['/api/ujian/exams'] }), navigate = useNavigate(), [creating, setCreating] = useState(false), [query, setQuery] = useState('')
  const exams = data?.exams ?? [], text = query.trim().toLowerCase(), found = exams.filter(exam => !text || `${exam.title} ${exam.subject}`.toLowerCase().includes(text)), now = found.filter(exam => exam.status !== 'archived'), old = found.filter(exam => exam.status === 'archived')
  const row = (exam: ExamSummary) => <li key={exam.id}><Link to={`/app/ujian/${exam.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"><span className="min-w-48 flex-1"><span className="block font-medium break-words">{exam.title}</span><span className="text-sm text-muted-foreground">{[exam.subject, `${exam.questions} soal`, `${exam.minutes} menit`, !exam.own && `milik ${exam.owner || 'akun yang dihapus'}`].filter(Boolean).join(' · ')}</span></span><State exam={exam} /></Link></li>
  const add = <Button onClick={() => setCreating(true)}><Plus />Buat ujian</Button>
  return <div className="space-y-6">
    <PageHeader title="Ujian" description="Pilih soal, atur waktunya, terbitkan, lalu buat sesi." actions={exams.length > 0 && add} />
    {error ? <EmptyState title="Daftar ujian tidak bisa dimuat." description={error.message} action={<Button variant="outline" onClick={() => void refetch()}>Coba lagi</Button>} />
      : !data ? <div className="space-y-3"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
      : !exams.length ? <EmptyState icon={ClipboardList} title="Belum ada ujian." description="Buat ujian dari soal yang ada di bank soal." action={add} />
      : <>{exams.length > 8 && <Input className="max-w-sm bg-card" placeholder="Cari ujian" aria-label="Cari ujian" value={query} onChange={event => setQuery(event.target.value)} />}
        {now.length > 0 && <ul className="divide-y rounded-xl border bg-card">{now.map(row)}</ul>}{!found.length && <EmptyState title="Tidak ada ujian yang cocok." />}
        {old.length > 0 && <details className="space-y-2" open={!now.length || !!text}><summary className="cursor-pointer text-sm font-medium text-muted-foreground">Arsip ({old.length})</summary><ul className="divide-y rounded-xl border bg-card">{old.map(row)}</ul></details>}</>}
    {creating && <TitleDialog subjects={[...new Set(exams.map(exam => exam.subject).filter(Boolean))]} onClose={() => setCreating(false)} onSave={async value => { const { id } = await request<{ id: number }>('/api/ujian/exams', 'POST', value); navigate(`/app/ujian/${id}`) }} />}
  </div>
}
function State({ exam: { status, sessions, waiting } }: { exam: ExamSummary }) {
  if (status === 'draft') return <Badge variant="outline">Draf</Badge>
  if (status === 'archived') return <Badge variant="outline">Diarsipkan</Badge>
  if (waiting) return <Badge className="bg-warning text-warning-foreground">{waiting} perlu dikoreksi</Badge>
  return sessions.open ? <Badge className="bg-success text-success-foreground">{sessions.open} sesi berlangsung</Badge> : <Badge variant="secondary">{sessions.coming ? `${sessions.coming} sesi akan datang` : sessions.done ? `${sessions.done} sesi selesai` : 'Terbit'}</Badge>
}

/** The title and subject, for a new exam and for changing them. */
export function TitleDialog({ value: first = { title: '', subject: '' }, subjects = [], heading = 'Ujian baru', onClose, onSave }: { value?: { title: string; subject: string }; subjects?: string[]; heading?: string; onClose: () => void; onSave: (value: { title: string; subject: string }) => Promise<unknown> }) {
  const [value, setValue] = useState(first), [busy, setBusy] = useState(false), [error, setError] = useState(''), words = useWords()
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose() }}><DialogContent aria-describedby={undefined}><DialogHeader><DialogTitle>{heading}</DialogTitle><DialogDescription className="sr-only">Judul dan {words.subject.toLowerCase()}</DialogDescription></DialogHeader>
    <form id="exam-form" className="space-y-4" onSubmit={event => { event.preventDefault(); setBusy(true); void onSave(value).then(onClose, reason => { setError(reason instanceof Error ? reason.message : 'Gagal menyimpan.'); setBusy(false) }) }}>
      <div className="space-y-2"><Label htmlFor="exam-title">Judul</Label><Input id="exam-title" autoFocus maxLength={120} autoComplete="off" placeholder="Misalnya Ulangan harian aljabar" value={value.title} onChange={event => { setValue({ ...value, title: event.target.value }); setError('') }} />{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</div>
      <div className="space-y-2"><Label htmlFor="exam-subject">{words.subject} (boleh kosong)</Label><Input id="exam-subject" maxLength={60} list="exam-subjects" autoComplete="off" value={value.subject} onChange={event => setValue({ ...value, subject: event.target.value })} /><datalist id="exam-subjects">{subjects.map(subject => <option key={subject} value={subject} />)}</datalist></div></form>
    <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Batal</Button><Button type="submit" form="exam-form" disabled={busy}>Simpan</Button></DialogFooter></DialogContent></Dialog>
}
