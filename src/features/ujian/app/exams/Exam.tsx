/** @jsxImportSource react */
// `/app/ujian/<id>`: one exam with its questions, settings, and sessions (SPEC 7).
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ArchiveRestore, ClipboardList, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request, type Workspace } from '@/ui/shared'
import type { ExamPage } from '../../contract'
import { failed } from '../bank/Ask'
import { Results } from '../results/Results'
import { TitleDialog } from './Exams'
import { Questions } from './Questions'
import { Sessions } from './Sessions'
import { Settings } from './Settings'

export default function Exam() {
  const { exam } = useParams(), { data, error } = useQuery<ExamPage>({ queryKey: [`/api/ujian/exams/${exam}`] })
  if (error && !data) return <EmptyState icon={ClipboardList} title={error.message} description="Ujian ini mungkin sudah dihapus, atau milik pengajar lain." />
  return data ? <Page key={data.exam.id} page={data} /> : <div className="space-y-3"><Skeleton className="h-10 w-64" /><Skeleton className="h-64" /></div>
}

const TABS = ['soal', 'pengaturan', 'sesi', 'hasil'] as const
function Page({ page }: { page: ExamPage }) {
  const { exam, items, sessions } = page, draft = exam.status === 'draft', path = `/api/ujian/exams/${exam.id}`, navigate = useNavigate(), { user } = useOutletContext<Workspace>()
  const [params, setParams] = useSearchParams(), results = !draft && page.attempts > 0, asked = TABS.find(name => name === params.get('bagian'))
  // Once every session is over, what somebody comes for is the results.
  const tab = asked && (asked !== 'hasil' || results) ? asked : draft ? 'soal' : results && sessions.every(session => session.phase === 'done') ? 'hasil' : 'sesi', go = (name: string) => setParams({ bagian: name }, { replace: true })
  const [dialog, setDialog] = useState<'title' | 'publish' | 'draft' | 'delete' | null>(null), [form, setForm] = useState(false), [typed, setTyped] = useState(''), [makeup, setMakeup] = useState<number | null>(null)
  const off = items.filter(item => !item.usable).length, close = (open: boolean) => { if (!open) { setDialog(null); setTyped('') } }
  const archive = (on: boolean) => void request(`${path}/archive`, 'POST', { on }).then(() => toast.success(on ? 'Ujian diarsipkan.' : 'Ujian dikeluarkan dari arsip.'), failed)
  const publish = () => { if (!items.length) return toast.error('Tambahkan paling sedikit satu soal.'); if (off) return toast.error(`${off} soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian.`); setDialog('publish') }
  const status = { draft: 'Draf', published: 'Sudah diterbitkan', archived: 'Diarsipkan' }[exam.status]
  return <div className="space-y-5">
    <PageHeader back={{ to: '/app/ujian', label: 'Semua ujian' }} title={<span className="break-words">{exam.title}</span>} description={[status, exam.subject, `${items.length} soal`, `${exam.settings.minutes} menit`, !page.own && `milik ${page.owner || 'akun yang dihapus'}`].filter(Boolean).join(' · ')} actions={<>
      {draft && <Button variant={items.length ? 'default' : 'outline'} onClick={publish}>Terbitkan</Button>}
      {exam.status === 'published' && tab === 'sesi' && sessions.length > 0 && <Button onClick={() => setForm(true)}><Plus />Buat sesi</Button>}
      <RowActions label="Pilihan ujian" actions={[{ label: 'Ubah judul', icon: Pencil, onSelect: () => setDialog('title') }, { label: 'Kembalikan ke draf', icon: Undo2, hidden: exam.status !== 'published' || page.attempts > 0, onSelect: () => setDialog('draft') },
        { label: 'Arsipkan', icon: Archive, hidden: exam.status !== 'published', onSelect: () => archive(true) }, { label: 'Keluarkan dari arsip', icon: ArchiveRestore, hidden: exam.status !== 'archived', onSelect: () => archive(false) }]}
        danger={[{ label: 'Hapus', icon: Trash2, hidden: page.attempts > 0 && user.role !== 'admin', onSelect: () => setDialog('delete') }]} /></>} />
    <Tabs value={tab} onValueChange={go} className="gap-5"><TabsList className="h-10 w-full sm:w-fit"><TabsTrigger value="soal" className="sm:px-5">Soal <span className="opacity-60">{items.length}</span></TabsTrigger><TabsTrigger value="pengaturan" className="sm:px-5">Pengaturan</TabsTrigger><TabsTrigger value="sesi" className="sm:px-5">Sesi{sessions.length > 0 && <span className="opacity-60">{sessions.length}</span>}</TabsTrigger>{results && <TabsTrigger value="hasil" className="sm:px-5">Hasil{page.waiting > 0 && <span className="size-2 rounded-full bg-warning"><span className="sr-only">, ada uraian yang menunggu koreksi</span></span>}</TabsTrigger>}</TabsList>
      <TabsContent value="soal" className="space-y-4"><Questions page={page} /></TabsContent>
      <TabsContent value="pengaturan" className="space-y-4"><Settings exam={exam} /></TabsContent>
      <TabsContent value="sesi" className="space-y-6"><Sessions key={makeup ?? 0} page={page} creating={form} onCreate={open => { setForm(open); setMakeup(null) }} makeup={sessions.find(session => session.id === makeup)} /></TabsContent>
      {results && <TabsContent value="hasil" className="space-y-6"><Results page={page} onMakeup={session => { setMakeup(session); go('sesi') }} /></TabsContent>}</Tabs>
    {dialog === 'title' && <TitleDialog heading="Ubah judul" value={{ title: exam.title, subject: exam.subject }} onClose={() => setDialog(null)} onSave={value => request(path, 'PUT', value)} />}
    <ConfirmDialog open={dialog === 'publish'} onOpenChange={close} title="Terbitkan ujian?" description={`${items.length} soal, ${exam.settings.minutes} menit. Setelah terbit, soalnya tidak bisa diubah, dan kamu bisa membuat sesi.`} confirmLabel="Terbitkan" onConfirm={async () => { await request(`${path}/publish`, 'POST', {}); go('sesi'); toast.success('Ujian diterbitkan.') }} />
    <ConfirmDialog open={dialog === 'draft'} onOpenChange={close} title="Kembalikan ke draf?" description="Soal dan pengaturannya bisa diubah lagi. Isinya diambil dari bank soal seperti sekarang, dan ujian perlu diterbitkan ulang." confirmLabel="Kembalikan" onConfirm={async () => { await request(`${path}/unpublish`, 'POST', {}); go('soal'); toast.success('Ujian kembali jadi draf.') }} />
    <ConfirmDialog open={dialog === 'delete'} onOpenChange={close} destructive title="Hapus ujian?" description={page.attempts ? `${page.attempts} hasil pengerjaan ikut terhapus dan tidak bisa dikembalikan. Kalau hanya ingin merapikan daftar, arsipkan saja.` : `${sessions.length ? `${sessions.length} sesinya ikut dihapus. ` : ''}Soal di bank tidak ikut terhapus.`} confirmLabel="Hapus" onConfirm={async () => { await request(`${path}/delete`, 'POST', { title: typed }); toast.success('Ujian dihapus.'); navigate('/app/ujian') }}>
      {page.attempts > 0 && <div className="space-y-2"><Label htmlFor="delete-title">Tulis judulnya untuk menghapus: {exam.title}</Label><Input id="delete-title" autoComplete="off" value={typed} onChange={event => setTyped(event.target.value)} /></div>}</ConfirmDialog>
  </div>
}
