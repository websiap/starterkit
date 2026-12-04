/** @jsxImportSource react */
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Archive, ClipboardPaste, GraduationCap, Pencil, Play, Plus, RotateCcw, UserMinus, UserX } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { useViewParam } from '@/ui/DetailDrawer'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { EmptyState, PageHeader } from '@/ui/page'
import { PasteImport, type ImportField } from '@/ui/paste/PasteImport'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import { isStaff, STUDENT_STATUS_LABEL, STUDENT_STATUSES, type AcademicYear, type ImportIssue, type SchoolClass, type Student, type StudentStatus } from '../contract'
import { useMe } from './me'
import { PromotionDialog } from './PromotionDialog'
import { StudentDrawer } from './StudentDrawer'
import { StudentForm } from './StudentForm'
import { ABOVE_ROW, ClickableRows, ROW_LINK } from './rows'

const FACETS: Facet[] = [{ id: 'status', title: 'Status', options: STUDENT_STATUSES.map(value => ({ value, label: STUDENT_STATUS_LABEL[value] })) }]
const EXTRA = ['tahun', 'kelas', 'arsip', 'tagihan', 'semua'] as const
const ALL = '_all'
const STATUS_VARIANT: Record<StudentStatus, 'default' | 'secondary' | 'outline'> = { aktif: 'default', lulus: 'secondary', keluar: 'outline' }

/** The questions before a change of status or the archive. */
const CONFIRM: Record<'lulus' | 'keluar' | 'archive', { label: string; title: (name: string) => string; description: string }> = {
  lulus: { label: 'Tandai lulus', title: name => `Tandai ${name} lulus?`, description: 'Siswa lulus tidak dibuatkan tagihan baru dan tidak ikut naik kelas. Tagihan, pembayaran, dan tabungannya tetap tersimpan; tunggakannya masih bisa dibayar di kasir. Bisa diaktifkan kembali.' },
  keluar: { label: 'Tandai keluar', title: name => `Tandai ${name} keluar?`, description: 'Siswa keluar tidak dibuatkan tagihan baru. Tagihan dan pembayarannya tetap tersimpan.' },
  archive: { label: 'Arsipkan', title: name => `Arsipkan ${name}?`, description: 'Siswa hilang dari daftar dan tagihan baru, tetapi tagihan, pembayaran, dan tabungannya tetap tersimpan. Siswa bisa dipulihkan.' },
}

const IMPORT_FIELDS: ImportField[] = [
  { id: 'nis', label: 'NIS', required: true, aliases: ['nomor induk', 'no induk'] },
  { id: 'name', label: 'Nama', required: true, aliases: ['nama siswa', 'nama lengkap'] },
  { id: 'className', label: 'Kelas', required: true, hint: 'Nama kelas di tahun ajaran yang dipilih, misalnya 7A' },
  { id: 'gender', label: 'Jenis kelamin', aliases: ['jk', 'l/p'], hint: 'L atau P' },
  { id: 'guardianName', label: 'Nama wali', aliases: ['wali', 'orang tua', 'nama orang tua'] },
  { id: 'guardianPhone', label: 'HP wali', aliases: ['hp', 'telepon', 'no hp', 'hp orang tua'] },
]
const IMPORT_EXAMPLE = [['NIS', 'Nama', 'Kelas', 'Jenis kelamin', 'Nama wali', 'HP wali'], ['2026001', 'Rina Putri', '7A', 'P', 'Ibu Sari', '081234567890']]

/**
 * Students pasted from a spreadsheet into one year's classes; all rows are saved, or none. Used on Siswa (the year picked
 * in the list) and on Persiapan (the next year).
 */
export function StudentImport({ open, onOpenChange, yearId, yearName }: { open: boolean; onOpenChange: (open: boolean) => void; yearId: string | number; yearName: string }) {
  return (
    <PasteImport open={open} onOpenChange={onOpenChange} title={`Impor siswa ${yearName}`} description={`Salin sel dari Excel atau Google Sheets. Kelas dicocokkan dengan kelas tahun ajaran ${yearName}. Anda melihat pratinjau dulu sebelum disimpan; semua baris disimpan, atau tidak sama sekali.`}
      fields={IMPORT_FIELDS} example={IMPORT_EXAMPLE}
      preview={async (records) => (await request<{ issues: ImportIssue[] }>(`/api/schoolpay/students/import/preview?tahun=${yearId}`, 'POST', { records })).issues}
      commit={async (records) => `${(await request<{ created: number }>(`/api/schoolpay/students/import?tahun=${yearId}`, 'POST', { records })).created} siswa ditambahkan ke ${yearName}. Tagihannya belum dibuat: buat lewat Jenis pembayaran, atau langkah 5 di Persiapan untuk tahun depan.`} />
  )
}

export default function Students() {
  const { me, loading } = useMe()
  const table = useDataTable<Student>({ endpoint: '/api/schoolpay/students', facets: ['status'], defaultSort: 'name', extra: EXTRA })
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'], enabled: isStaff(me?.role) })
  const yearId = table.extra.tahun || String(years.data?.items.find(year => year.active)?.id ?? '')
  const classes = useQuery<{ items: SchoolClass[] }>({ queryKey: [`/api/schoolpay/classes?tahun=${yearId}`], enabled: isStaff(me?.role) && yearId !== '' })
  const yearName = years.data?.items.find(year => String(year.id) === yearId)?.name ?? ''
  const [form, setForm] = useState<{ student?: Student } | null>(null)
  const [importing, setImporting] = useState(false)
  const [moving, setMoving] = useState(false)
  const [pending, setPending] = useState<{ student: Student; kind: 'lulus' | 'keluar' | 'archive' } | null>(null)
  const view = useViewParam()

  if (loading) return <Skeleton className="h-40 w-full" />
  if (!isStaff(me?.role)) return <EmptyState icon={UserX} title="Akun belum ditautkan" description="Hubungi bendahara." />
  const admin = me.role === 'bendahara'
  const archived = table.extra.arsip === '1'
  const everyYear = table.extra.semua === '1' && !archived
  const searching = table.state.q !== ''

  async function change(student: Student, path: 'status' | 'archive', body: unknown, done: string) {
    await request(`/api/schoolpay/students/${student.id}/${path}`, 'POST', body)
    toast.success(done)
  }
  const nameCell = (s: Student) => <div>
    <button type="button" data-row-link className={`${ROW_LINK} text-left`} onClick={() => view.open(s.id)}>{s.name}</button>
    <div className="text-xs text-muted-foreground sm:hidden">{s.nis} · {s.className ?? 'tanpa kelas'}{everyYear && s.className && s.classYear !== yearName ? ` ${s.classYear}` : ''}{s.status !== 'aktif' ? ` · ${STUDENT_STATUS_LABEL[s.status]}` : ''}</div>
  </div>
  const wide = 'hidden sm:table-cell'
  const columns: Column<Student>[] = [
    { id: 'nis', header: 'NIS', sortable: true, className: wide, cell: s => <span className="font-mono text-xs">{s.nis}</span> },
    { id: 'name', header: 'Nama', sortable: true, className: 'min-w-40', cell: nameCell },
    { id: 'class', header: 'Kelas', sortable: true, className: wide, cell: s => s.className
      ? <div>{s.className}{everyYear && s.classYear !== yearName && <div className="text-xs text-muted-foreground">{s.classYear}</div>}</div>
      : <span className="text-muted-foreground">–</span> },
    { id: 'guardian', header: 'Wali', className: 'hidden md:table-cell', cell: s => s.guardianName || s.guardianPhone ? <div><div>{s.guardianName || '–'}</div><div className="text-xs text-muted-foreground">{s.guardianPhone}</div></div> : <span className="text-muted-foreground">–</span> },
    { id: 'status', header: 'Status', sortable: true, className: wide, cell: s => <Badge variant={STATUS_VARIANT[s.status]}>{STUDENT_STATUS_LABEL[s.status]}</Badge> },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Siswa & tagihan" description="Data siswa dan kelasnya per tahun ajaran. Klik siswa untuk melihat tagihan, pembayaran, dan tabungannya."
        actions={admin && <>
          <Button variant="outline" onClick={() => setMoving(true)}><GraduationCap />Naik / pindah kelas</Button>
          <Button variant="outline" onClick={() => setImporting(true)}><ClipboardPaste />Impor</Button>
          <Button onClick={() => setForm({})}><Plus />Siswa baru</Button>
        </>} />

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={archived ? 'arsip' : 'aktif'} onValueChange={(value) => table.setExtra({ arsip: value === 'arsip' ? '1' : '' })}>
          <TabsList><TabsTrigger value="aktif">Siswa</TabsTrigger><TabsTrigger value="arsip">Arsip</TabsTrigger></TabsList>
        </Tabs>
        <Select value={yearId} onValueChange={(value) => table.setExtra({ tahun: value, kelas: '', semua: '' })}>
          <SelectTrigger className="w-40" aria-label="Tahun ajaran"><SelectValue placeholder="Tahun ajaran" /></SelectTrigger>
          <SelectContent>{(years.data?.items ?? []).map(year => <SelectItem key={year.id} value={String(year.id)}>{year.name}{year.active ? ' (aktif)' : ''}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={table.extra.kelas || ALL} onValueChange={(value) => table.setExtra({ kelas: value === ALL ? '' : value })}>
          <SelectTrigger className="w-40" aria-label="Kelas"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>Semua kelas</SelectItem>
            {(classes.data?.items ?? []).map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
            <SelectItem value="none">Tanpa kelas</SelectItem>
          </SelectContent>
        </Select>
        {!archived && (
          <Select value={table.extra.tagihan || ALL} onValueChange={(value) => table.setExtra({ tagihan: value === ALL ? '' : value })}>
            <SelectTrigger className="w-44" aria-label="Tagihan"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Semua tagihan</SelectItem>
              <SelectItem value="belum">Belum ditagih</SelectItem>
              <SelectItem value="lebih">Lebih bayar</SelectItem>
            </SelectContent>
          </Select>
        )}
      </div>

      {everyYear ? (
        <p className="text-sm text-muted-foreground">
          Menampilkan siswa dari semua tahun ajaran; kelas yang ditulis tahunnya adalah kelas terakhir siswa.{' '}
          <Button variant="link" className="h-auto p-0" onClick={() => table.setExtra({ semua: '' })}>Kembali ke {yearName}</Button>
        </p>
      ) : !archived && searching && table.data?.items.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Pencarian hanya di tahun ajaran {yearName}.{' '}
          <Button variant="link" className="h-auto p-0" onClick={() => table.setExtra({ semua: '1', kelas: '', tagihan: '' })}>Cari di semua tahun ajaran</Button>
        </p>
      )}

      <ClickableRows><DataTable table={table} columns={columns} facets={FACETS} rowKey={s => s.id} searchPlaceholder="Cari nama atau NIS…"
        empty={archived ? 'Belum ada siswa yang diarsipkan.' : table.extra.tagihan === 'belum' ? 'Semua siswa aktif yang punya kelas sudah ditagih untuk setiap jenis pembayaran aktif.' : table.extra.tagihan === 'lebih' ? 'Tidak ada siswa dengan lebih bayar.' : admin ? 'Belum ada siswa. Tambahkan satu per satu atau impor dari spreadsheet.' : 'Belum ada siswa.'}
        actions={admin ? (s => <div className={ABOVE_ROW}><RowActions label={`Aksi untuk ${s.name}`}
          actions={[
            { label: 'Ubah data', icon: Pencil, onSelect: () => setForm({ student: s }) },
            { label: 'Tandai lulus', icon: GraduationCap, onSelect: () => setPending({ student: s, kind: 'lulus' }), hidden: s.status !== 'aktif' || s.archived },
            { label: 'Aktifkan kembali', icon: Play, onSelect: () => void change(s, 'status', { status: 'aktif' }, `${s.name} aktif kembali.`), hidden: s.status === 'aktif' || s.archived },
            { label: 'Pulihkan dari arsip', icon: RotateCcw, onSelect: () => void change(s, 'archive', { archived: false }, `${s.name} dipulihkan.`), hidden: !s.archived },
          ]}
          danger={[
            { label: 'Siswa keluar', icon: UserMinus, onSelect: () => setPending({ student: s, kind: 'keluar' }), hidden: s.status === 'keluar' || s.archived },
            { label: 'Arsipkan', icon: Archive, onSelect: () => setPending({ student: s, kind: 'archive' }), hidden: s.archived },
          ]} /></div>) : undefined} /></ClickableRows>

      {form && <StudentForm student={form.student} onClose={() => setForm(null)} />}
      {moving && <PromotionDialog onClose={() => setMoving(false)} />}

      <ConfirmDialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null) }} destructive={pending?.kind !== 'lulus'}
        confirmLabel={pending ? CONFIRM[pending.kind].label : ''}
        title={pending ? CONFIRM[pending.kind].title(pending.student.name) : ''}
        description={pending ? CONFIRM[pending.kind].description : ''}
        onConfirm={() => pending && (pending.kind === 'archive'
          ? change(pending.student, 'archive', { archived: true }, `${pending.student.name} diarsipkan.`)
          : change(pending.student, 'status', { status: pending.kind }, `${pending.student.name} ditandai ${pending.kind}.`))} />
      <StudentDrawer view={view} rows={table.data?.items ?? []} today={me.today} />

      <StudentImport open={importing} onOpenChange={setImporting} yearId={yearId} yearName={yearName} />
    </div>
  )
}
