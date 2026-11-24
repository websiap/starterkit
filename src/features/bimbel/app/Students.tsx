/** @jsxImportSource react */
import { useState } from 'react'
import { Archive, ClipboardPaste, GraduationCap, Pause, Pencil, Play, Plus, RotateCcw, UserCheck, UserMinus, Users, UserX } from 'lucide-react'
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
import { PasteImport, type ImportField } from '@/ui/paste/PasteImport'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { gradeLabel, type PromotionPreview, type Student, type StudentChange, type StudentStatus } from '../contract'
import { AssignDialog } from './AssignDialog'
import { branchParam, useBranch } from './branch'
import { useDefaults } from './me'
import { GRADE_OPTIONS, STATUS_LABEL, STATUS_VARIANT, notify } from './labels'
import { StudentForm } from './StudentForm'

const FACETS: Facet[] = [
  { id: 'level', title: 'Jenjang', options: ['tk', 'sd', 'smp', 'sma'].map(value => ({ value, label: value.toUpperCase() })) },
  { id: 'grade', title: 'Kelas', options: GRADE_OPTIONS },
  { id: 'status', title: 'Status', options: (Object.keys(STATUS_LABEL) as StudentStatus[]).map(value => ({ value, label: STATUS_LABEL[value] })) },
]
const FACET_IDS = FACETS.map(facet => facet.id)
const EXTRA = ['cabang', 'guru', 'arsip'] as const
const ALL = '_all'

const IMPORT_FIELDS: ImportField[] = [
  { id: 'name', label: 'Nama', required: true, aliases: ['nama siswa'] },
  { id: 'birthDate', label: 'Tanggal lahir', required: true, aliases: ['tgl lahir'], hint: 'YYYY-MM-DD atau DD/MM/YYYY' },
  { id: 'grade', label: 'Kelas', required: true, hint: 'TK atau 1–12' },
  { id: 'parentName', label: 'Nama orang tua', required: true, aliases: ['orang tua', 'wali'] },
  { id: 'parentPhone', label: 'HP orang tua', required: true, aliases: ['hp', 'telepon', 'no hp'] },
  { id: 'birthPlace', label: 'Tempat lahir' },
  { id: 'address', label: 'Alamat' },
]
const IMPORT_EXAMPLE = [['Nama', 'Tanggal lahir', 'Kelas', 'Nama orang tua', 'HP orang tua'], ['Rina Putri', '12/04/2014', '4', 'Ibu Rina', '081234567890']]

export default function Students() {
  const { me, pusat, branchId } = useBranch()
  const table = useDataTable<Student>({ endpoint: '/api/bimbel/students', facets: FACET_IDS, defaultSort: 'name', extra: EXTRA })
  const defaults = useDefaults()
  const [form, setForm] = useState<{ student?: Student } | null>(null)
  const [assigning, setAssigning] = useState<Student | null>(null)
  const [importing, setImporting] = useState(false)
  const [promotion, setPromotion] = useState<PromotionPreview | null>(null)
  const [pending, setPending] = useState<{ student: Student; kind: 'keluar' | 'archive' } | null>(null)

  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={Users} title="Halaman ini bukan untuk Anda" description="Guru melihat siswanya di Siswa saya." />
  const archived = table.extra.arsip === '1'
  const writable = branchId !== null
  const branchQuery = branchParam(branchId)

  async function change(student: Student, path: string, body: unknown, done: string) {
    const result = await request<StudentChange>(`/api/bimbel/students/${student.id}/${path}`, 'POST', body)
    toast.success(done)
    notify(result.notices, toast)
  }
  async function openPromotion() {
    try { setPromotion(await request<PreviewResponse>(`/api/bimbel/students/promotion${branchQuery}`)) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal memuat.') }
  }

  const columns: Column<Student>[] = [
    { id: 'name', header: 'Nama', sortable: true, className: 'min-w-40', cell: s => <button type="button" className="text-left font-medium hover:text-primary hover:underline" onClick={() => setForm({ student: s })}>{s.name}</button> },
    { id: 'grade', header: 'Kelas', sortable: true, cell: s => <span className="whitespace-nowrap">{gradeLabel(s.grade)} <Badge variant="outline" className="ml-1">{s.level}</Badge></span> },
    { id: 'teacher', header: 'Guru', cell: s => s.teacherName ?? <span className="text-muted-foreground">Belum ada</span> },
    { id: 'parent', header: 'Orang tua', cell: s => <div><div>{s.parentName}</div><div className="text-xs text-muted-foreground">{s.parentPhone}</div></div> },
    ...(pusat && !branchId ? [{ id: 'branch', header: 'Cabang', cell: (s: Student) => s.branchName } satisfies Column<Student>] : []),
    { id: 'status', header: 'Status', sortable: true, cell: s => <Badge variant={STATUS_VARIANT[s.status]}>{STATUS_LABEL[s.status]}</Badge> },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Siswa" description={branchId ? 'Siswa cabang ini.' : 'Siswa semua cabang. Pilih satu cabang untuk menambah atau mengimpor.'}
        actions={<>
          <Button variant="outline" onClick={openPromotion} disabled={!writable}><GraduationCap />Kenaikan kelas</Button>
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

      <DataTable table={table} columns={columns} facets={FACETS} rowKey={s => s.id} searchPlaceholder="Cari nama siswa…"
        empty={archived ? 'Belum ada siswa yang diarsipkan.' : 'Belum ada siswa. Daftarkan yang pertama atau impor dari spreadsheet.'}
        actions={s => <RowActions label={`Aksi untuk ${s.name}`}
          actions={[
            { label: 'Ubah data', icon: Pencil, onSelect: () => setForm({ student: s }) },
            { label: s.teacherId ? 'Ganti guru' : 'Tugaskan guru', icon: UserCheck, onSelect: () => setAssigning(s), hidden: s.status === 'keluar' || s.archived },
            { label: 'Lepas guru', icon: UserX, onSelect: () => void request(`/api/bimbel/students/${s.id}/teacher`, 'DELETE').then(() => toast.success('Guru dilepas.')), hidden: s.teacherId === null || s.archived },
            { label: 'Jadikan cuti', icon: Pause, onSelect: () => void change(s, 'status', { status: 'cuti' }, `${s.name} cuti.`), hidden: s.status !== 'aktif' || s.archived },
            { label: 'Aktifkan kembali', icon: Play, onSelect: () => void change(s, 'status', { status: 'aktif' }, `${s.name} aktif kembali.`), hidden: s.status === 'aktif' || s.archived },
            { label: 'Pulihkan dari arsip', icon: RotateCcw, onSelect: () => void change(s, 'archive', { archived: false }, `${s.name} dipulihkan.`), hidden: !s.archived },
          ]}
          danger={[
            { label: 'Siswa keluar', icon: UserMinus, onSelect: () => setPending({ student: s, kind: 'keluar' }), hidden: s.status === 'keluar' || s.archived },
            { label: 'Arsipkan', icon: Archive, onSelect: () => setPending({ student: s, kind: 'archive' }), hidden: s.archived },
          ]} />} />

      {assigning && <AssignDialog student={assigning} onClose={() => setAssigning(null)} />}
      {form && <StudentForm student={form.student} branchId={branchId} defaultFee={defaults?.registrationFee ?? 100000} onClose={() => setForm(null)} />}

      <ConfirmDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null) }} destructive
        confirmLabel={pending?.kind === 'keluar' ? 'Tandai keluar' : 'Arsipkan'}
        title={pending?.kind === 'keluar' ? `Tandai ${pending.student.name} keluar?` : `Arsipkan ${pending?.student.name ?? ''}?`}
        description={pending?.kind === 'keluar' ? 'Guru dilepas dari siswa ini dan sesinya dihapus. Tagihan dan kwitansinya tetap tersimpan.' : 'Siswa hilang dari daftar, hitungan, dan tagihan baru. Tagihan, kwitansi, dan kas tetap tersimpan, dan siswa bisa dipulihkan.'}
        onConfirm={() => pending && (pending.kind === 'keluar' ? change(pending.student, 'status', { status: 'keluar' }, `${pending.student.name} ditandai keluar.`) : change(pending.student, 'archive', { archived: true }, `${pending.student.name} diarsipkan.`))} />

      <ConfirmDialog open={promotion !== null} onOpenChange={(open) => { if (!open) setPromotion(null) }} confirmLabel="Naikkan kelas" destructive={false}
        title={`Kenaikan kelas ${promotion?.schoolYear ?? ''}`}
        description={promotion?.done ? 'Kenaikan kelas tahun ajaran ini sudah dijalankan untuk cabang ini.' : 'Semua siswa aktif naik satu kelas. Siswa kelas 12 lulus (status keluar). Siswa cuti tidak naik. Hanya bisa sekali per tahun ajaran.'}
        onConfirm={async () => {
          if (!promotion || promotion.done) throw new Error('Kenaikan kelas sudah dijalankan.')
          const result = await request<PromotionPreview>(`/api/bimbel/students/promotion${branchQuery}`, 'POST', {})
          toast.success(`${result.promote} siswa naik kelas, ${result.graduate} lulus.`)
        }}>
        {promotion && <ul className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm">
          <li>Naik kelas: <strong>{promotion.promote}</strong></li>
          <li>Lulus: <strong>{promotion.graduate}</strong></li>
          <li>Guru dilepas (jenjang baru tidak diajar): <strong>{promotion.unassign}</strong></li>
          <li>Cuti, tidak naik: <strong>{promotion.onLeave}</strong></li>
        </ul>}
      </ConfirmDialog>

      <PasteImport open={importing} onOpenChange={setImporting} title="Impor siswa" description="Salin sel dari Excel atau Google Sheets. Siswa impor dianggap siswa lama: tanpa biaya pendaftaran dan tanpa tagihan."
        fields={IMPORT_FIELDS} example={IMPORT_EXAMPLE}
        preview={async (records) => (await request<{ issues: { row: number; field?: string; message: string }[] }>(`/api/bimbel/students/import/preview${branchQuery}`, 'POST', { records })).issues}
        commit={async (records) => `${(await request<{ created: number }>(`/api/bimbel/students/import${branchQuery}`, 'POST', { records })).created} siswa ditambahkan.`} />
    </div>
  )
}

type PreviewResponse = PromotionPreview
