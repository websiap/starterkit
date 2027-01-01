/** @jsxImportSource react */
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Archive, ClipboardPaste, GraduationCap, IdCard, Pause, Pencil, Play, Plus, RotateCcw, Tags, UserCheck, UserMinus, Users, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { gradeLabel, type Student, type StudentChange, type StudentStatus } from '../contract'
import { AssignDialog } from './AssignDialog'
import { useBranch } from './branch'
import { ExitDialog } from './EndDialogs'
import { ImportStudents } from './ImportStudents'
import { GRADE_OPTIONS, STATUS_LABEL, STATUS_VARIANT, notify } from './labels'
import { PauseDialog, ResumeDialog } from './Pauses'
import { PromotionDialog } from './PromotionDialog'
import { StudentForm } from './StudentForm'

const FACETS: Facet[] = [
  { id: 'level', title: 'Jenjang', options: ['tk', 'sd', 'smp', 'sma'].map(value => ({ value, label: value.toUpperCase() })) },
  { id: 'grade', title: 'Kelas', options: GRADE_OPTIONS },
  { id: 'status', title: 'Status', options: (Object.keys(STATUS_LABEL) as StudentStatus[]).map(value => ({ value, label: STATUS_LABEL[value] })) },
]
const FACET_IDS = FACETS.map(facet => facet.id)
const EXTRA = ['cabang', 'guru', 'arsip'] as const
const ALL = '_all'

export default function Students() {
  const { me, pusat, branchId } = useBranch()
  const table = useDataTable<Student>({ endpoint: '/api/bimbel/students', facets: FACET_IDS, defaultSort: 'name', extra: EXTRA })
  const [form, setForm] = useState<{ student?: Student } | null>(null)
  const [assigning, setAssigning] = useState<Student | null>(null)
  const [importing, setImporting] = useState(false)
  const [promotion, setPromotion] = useState(false)
  const [pending, setPending] = useState<{ student: Student; kind: 'keluar' | 'archive' | 'cuti' | 'kembali' } | null>(null)

  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={Users} title="Halaman ini bukan untuk Anda" description="Guru melihat siswanya di Siswa saya." />
  const archived = table.extra.arsip === '1'
  const writable = branchId !== null

  async function change(student: Student, path: string, body: unknown, done: string) {
    const result = await request<StudentChange>(`/api/bimbel/students/${student.id}/${path}`, 'POST', body)
    toast.success(done)
    notify(result.notices, toast)
  }
  const columns: Column<Student>[] = [
    { id: 'name', header: 'Nama', sortable: true, className: 'min-w-40', cell: s => <Link className="font-medium hover:text-primary hover:underline" to={`/app/siswa/${s.id}`}>{s.name}</Link> },
    { id: 'grade', header: 'Kelas', sortable: true, cell: s => <span className="whitespace-nowrap">{gradeLabel(s.grade)} <Badge variant="outline" className="ml-1">{s.level}</Badge></span> },
    { id: 'teacher', header: 'Guru', cell: s => s.teacherName ?? <span className="text-muted-foreground">Belum ada</span> },
    { id: 'parent', header: 'Orang tua', cell: s => <div><div>{s.parentName}</div><div className="text-xs text-muted-foreground">{s.parentPhone}</div></div> },
    ...(pusat && !branchId ? [{ id: 'branch', header: 'Cabang', cell: (s: Student) => s.branchName } satisfies Column<Student>] : []),
    { id: 'status', header: 'Status', sortable: true, cell: s => <span className="inline-flex flex-wrap gap-1"><Badge variant={STATUS_VARIANT[s.status]}>{STATUS_LABEL[s.status]}</Badge>{s.status === 'aktif' && s.pausedPrograms > 0 && <Badge variant="secondary">{s.pausedPrograms} program cuti</Badge>}</span> },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Siswa" description={branchId ? 'Siswa cabang ini.' : 'Siswa semua cabang. Pilih satu cabang untuk menambah atau mengimpor.'}
        actions={<>
          {!pusat && <Button asChild variant="outline"><Link to="/app/program/harga"><Tags />Harga baru</Link></Button>}
          <Button variant="outline" onClick={() => setPromotion(true)} disabled={!writable}><GraduationCap />Kenaikan kelas</Button>
          <Button variant="outline" onClick={() => setImporting(true)} disabled={!writable}><ClipboardPaste />Impor</Button>
          <Button onClick={() => setForm({})} disabled={!writable}><Plus />Siswa baru</Button>
        </>} />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={archived ? 'arsip' : 'aktif'} onValueChange={(value) => table.setExtra({ arsip: value === 'arsip' ? '1' : '' })}>
          <TabsList><TabsTrigger value="aktif">Siswa</TabsTrigger><TabsTrigger value="arsip">Arsip</TabsTrigger></TabsList>
        </Tabs>
        <Select value={table.extra.guru || ALL} onValueChange={(value) => table.setExtra({ guru: value === ALL ? '' : value })}>
          <SelectTrigger className="w-48" aria-label="Guru"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua siswa</SelectItem>
            <SelectItem value="none">Belum ada guru</SelectItem>
            <SelectItem value="any">Sudah ada guru</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <DataTable table={table} columns={columns} facets={FACETS} rowKey={s => s.id} searchPlaceholder="Cari nama siswa…" mobileCards
        empty={archived ? 'Belum ada siswa yang diarsipkan.' : 'Belum ada siswa. Daftarkan yang pertama atau impor dari spreadsheet.'}
        actions={s => <RowActions label={`Aksi untuk ${s.name}`}
          actions={[
            { label: 'Kartu siswa', icon: IdCard, to: `/app/siswa/${s.id}` },
            { label: 'Ubah data', icon: Pencil, onSelect: () => setForm({ student: s }) },
            { label: s.teacherId ? 'Ganti guru' : 'Tugaskan guru', icon: UserCheck, onSelect: () => setAssigning(s), hidden: s.status === 'keluar' || s.archived },
            { label: 'Lepas guru', icon: UserX, onSelect: () => void request(`/api/bimbel/students/${s.id}/teacher`, 'DELETE').then(() => toast.success('Guru dilepas.')), hidden: s.teacherId === null || s.archived },
            { label: 'Jadikan cuti', icon: Pause, onSelect: () => setPending({ student: s, kind: 'cuti' }), hidden: s.status !== 'aktif' || s.archived },
            { label: 'Aktifkan kembali', icon: Play, onSelect: () => s.status === 'cuti' ? setPending({ student: s, kind: 'kembali' }) : void change(s, 'status', { status: 'aktif' }, `${s.name} aktif kembali. Daftarkan lagi ke programnya di Kartu siswa.`), hidden: s.status === 'aktif' || s.archived },
            { label: 'Pulihkan dari arsip', icon: RotateCcw, onSelect: () => void change(s, 'archive', { archived: false }, `${s.name} dipulihkan.`), hidden: !s.archived },
          ]}
          danger={[
            { label: 'Siswa keluar', icon: UserMinus, onSelect: () => setPending({ student: s, kind: 'keluar' }), hidden: s.status === 'keluar' || s.archived },
            { label: 'Arsipkan', icon: Archive, onSelect: () => setPending({ student: s, kind: 'archive' }), hidden: s.archived },
          ]} />} />

      {assigning && <AssignDialog student={assigning} onClose={() => setAssigning(null)} />}
      {form && <StudentForm student={form.student} branchId={branchId} onClose={() => setForm(null)} />}

      {pending?.kind === 'keluar' && <ExitDialog student={pending.student} onClose={() => setPending(null)} />}
      {pending?.kind === 'cuti' && <PauseDialog student={pending.student} onClose={() => setPending(null)} />}
      {pending?.kind === 'kembali' && <ResumeDialog student={pending.student} onClose={() => setPending(null)} />}
      <ConfirmDialog open={pending?.kind === 'archive'} onOpenChange={(open) => { if (!open) setPending(null) }} destructive confirmLabel="Arsipkan" title={`Arsipkan ${pending?.student.name ?? ''}?`}
        description="Siswa hilang dari daftar, hitungan, dan tagihan baru. Tagihan, kwitansi, dan kas tetap tersimpan, dan siswa bisa dipulihkan."
        onConfirm={() => pending && change(pending.student, 'archive', { archived: true }, `${pending.student.name} diarsipkan.`)} />

      {promotion && <PromotionDialog branchId={branchId} onClose={() => setPromotion(false)} />}

      {importing && <ImportStudents branchId={branchId} onClose={() => setImporting(false)} />}
    </div>
  )
}

