/** @jsxImportSource react */
import { useState } from 'react'
import { ClipboardPaste, GraduationCap, Plus, Shuffle } from 'lucide-react'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Skeleton } from '@/ui/components/skeleton'
import { DataTable, type Column, type Facet } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { PasteImport, type ImportField } from '@/ui/paste/PasteImport'
import { request } from '@/ui/shared'
import type { Teacher } from '../contract'
import { AutoAssign } from './AutoAssign'
import { branchParam, useBranch } from './branch'
import { Quota } from './Quota'
import { TeacherForm } from './TeacherForm'
import { TeacherSheet } from './TeacherSheet'

const FACETS: Facet[] = [
  { id: 'level', title: 'Jenjang', options: [{ value: 'tk', label: 'TK' }, { value: 'sd', label: 'SD' }, { value: 'smp', label: 'SMP' }, { value: 'sma', label: 'SMA/SMK' }] },
  { id: 'status', title: 'Status', options: [{ value: 'aktif', label: 'Aktif' }, { value: 'nonaktif', label: 'Nonaktif' }] },
]
const FACET_IDS = FACETS.map(facet => facet.id)

const IMPORT_FIELDS: ImportField[] = [
  { id: 'name', label: 'Nama', required: true },
  { id: 'levels', label: 'Jenjang', required: true, aliases: ['mengajar'], hint: 'Pisahkan dengan koma: SD, SMP' },
  { id: 'employeeNo', label: 'Nomor induk', aliases: ['nip', 'no induk'] },
  { id: 'phone', label: 'HP', aliases: ['telepon', 'no hp'] },
  { id: 'birthDate', label: 'Tanggal lahir', hint: 'YYYY-MM-DD atau DD/MM/YYYY' },
  { id: 'address', label: 'Alamat' },
]
const IMPORT_EXAMPLE = [['Nama', 'Jenjang', 'Nomor induk', 'HP'], ['Bu Sari', 'SD, SMP', 'G-001', '081234567890']]

export default function Teachers() {
  const { me, pusat, branchId } = useBranch()
  const table = useDataTable<Teacher>({ endpoint: '/api/bimbel/teachers', facets: FACET_IDS, defaultSort: 'name', extra: ['cabang'] })
  const view = useViewParam()
  const [form, setForm] = useState(false)
  const [importing, setImporting] = useState(false)
  const [auto, setAuto] = useState(false)

  if (!me) return <Skeleton className="h-40 w-full" />
  if (me.role !== 'pusat' && me.role !== 'cabang') return <EmptyState icon={GraduationCap} title="Halaman ini bukan untuk Anda" description="Guru melihat jadwal dan siswanya sendiri." />
  const writable = !pusat || branchId !== null
  const query = branchParam(branchId)

  const columns: Column<Teacher>[] = [
    { id: 'name', header: 'Nama', sortable: true, className: 'min-w-40', cell: t => <button type="button" className="text-left font-medium hover:text-primary hover:underline" onClick={() => view.open(t.id)}>{t.name}{t.employeeNo && <span className="ml-2 text-xs font-normal text-muted-foreground">{t.employeeNo}</span>}</button> },
    { id: 'levels', header: 'Jenjang', cell: t => t.levels.map(level => <Badge key={level} variant="outline" className="mr-1">{level}</Badge>) },
    { id: 'branches', header: 'Cabang', cell: t => <span className="text-sm">{t.branches.map(branch => branch.name).join(', ')}</span> },
    { id: 'students', header: 'Siswa', sortable: true, cell: t => <Quota used={t.students} quota={t.quota} /> },
    { id: 'status', header: 'Status', cell: t => <Badge variant={t.active ? 'default' : 'secondary'}>{t.active ? 'Aktif' : 'Nonaktif'}</Badge> },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Guru" description="Guru, jenjang yang diajar, cabang tempat mengajar, dan kuota siswanya."
        actions={<>
          <Button variant="outline" onClick={() => setAuto(true)} disabled={branchId === null}><Shuffle />Bagi otomatis</Button>
          <Button variant="outline" onClick={() => setImporting(true)} disabled={branchId === null}><ClipboardPaste />Impor</Button>
          <Button onClick={() => setForm(true)} disabled={!writable}><Plus />Guru baru</Button>
        </>} />
      <DataTable table={table} columns={columns} facets={FACETS} rowKey={t => t.id} searchPlaceholder="Cari nama guru…" empty="Belum ada guru. Tambahkan guru atau impor dari spreadsheet." mobileCards />

      {form && <TeacherForm onClose={() => setForm(false)} />}
      {view.id && <TeacherSheet id={Number(view.id)} onClose={view.close} />}
      {auto && branchId !== null && <AutoAssign branchId={branchId} onClose={() => setAuto(false)} />}
      <PasteImport open={importing} onOpenChange={setImporting} title="Impor guru" description="Salin sel dari Excel atau Google Sheets. Guru yang diimpor mengajar di cabang yang sedang dipilih."
        fields={IMPORT_FIELDS} example={IMPORT_EXAMPLE}
        preview={async (records) => (await request<{ issues: { row: number; field?: string; message: string }[] }>(`/api/bimbel/teachers/import/preview${query}`, 'POST', { records })).issues}
        commit={async (records) => `${(await request<{ created: number }>(`/api/bimbel/teachers/import${query}`, 'POST', { records })).created} guru ditambahkan.`} />
    </div>
  )
}
