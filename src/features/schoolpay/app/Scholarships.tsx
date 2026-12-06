/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { AlertTriangle, GraduationCap, Pencil, Plus, Tags, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Card, CardContent } from '@/ui/components/card'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Combobox, type ComboboxOption } from '@/ui/Combobox'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { DataTable, type Column } from '@/ui/data-table/DataTable'
import { useDataTable } from '@/ui/data-table/use-data-table'
import { NumberInput } from '@/ui/NumberInput'
import { DetailItem, DetailList, useViewParam } from '@/ui/DetailDrawer'
import { EmptyState, PageHeader } from '@/ui/page'
import { PasteImport, type ImportField } from '@/ui/paste/PasteImport'
import { RowActions } from '@/ui/RowActions'
import { request } from '@/ui/shared'
import {
  MONTH_NAMES, rupiah, SCHOOL_MONTHS, type AcademicYear, type ImportIssue, type PaymentType, type Scholarship, type ScholarshipCategory,
  type ScholarshipPreview, type ScholarshipRecapRow, type StudentInvoices, scholarshipCovers,
} from '../contract'
import { searchStudents } from './Cashier'
import { Field } from './fields'
import { LineBadge, Money } from './labels'
import { ListDrawer } from './ListDrawer'
import { useMe } from './me'
import { ABOVE_ROW, ClickableRows, ROW_LINK } from './rows'

const EXTRA = ['tahun', 'kategori'] as const
const ANY = 'any'

const IMPORT_FIELDS: ImportField[] = [
  { id: 'nis', label: 'NIS', required: true, aliases: ['nomor induk'] },
  { id: 'typeName', label: 'Jenis', required: true, aliases: ['jenis pembayaran'], hint: 'Jenis di tahun ajaran aktif, misalnya SPP atau Uang Gedung' },
  { id: 'categoryName', label: 'Kategori', required: true },
  { id: 'startMonth', label: 'Bulan mulai', aliases: ['mulai', 'dari'], hint: 'Nama bulan atau 1–12; kosongkan untuk jenis sekali bayar' },
  { id: 'endMonth', label: 'Bulan akhir', aliases: ['akhir', 'sampai'] },
  { id: 'reducedTariff', label: 'Tarif', required: true, aliases: ['tarif beasiswa', 'tarif setelah beasiswa'] },
  { id: 'basis', label: 'Dasar', aliases: ['sk', 'dasar pemberian'] },
  { id: 'note', label: 'Catatan' },
]
const IMPORT_EXAMPLE = [['NIS', 'Jenis', 'Kategori', 'Bulan mulai', 'Bulan akhir', 'Tarif', 'Dasar'], ['2026001', 'SPP', 'Yatim', 'Juli', 'Juni', '0', 'SK 12/2026'], ['2026001', 'Uang Gedung', 'Yatim', '', '', '500000', 'SK 12/2026']]

/** Lines a save would retariff, with what becomes overpaid. */
function PreviewTable({ preview, remove = false }: { preview: ScholarshipPreview | null; remove?: boolean }) {
  if (!preview) return null
  if (preview.lines.length === 0) return <p className="text-sm text-muted-foreground">{remove ? 'Tidak ada tagihan yang berubah.' : 'Belum ada tagihan yang berubah; tarif ini dipakai saat tagihan dibuat.'}</p>
  return (
    <div className="space-y-2">
      {preview.overpaid > 0 && <p className="flex items-start gap-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Bulan yang sudah dibayar menjadi lebih bayar {rupiah(preview.overpaid)}. Bendahara bisa memindahkannya di kasir.</p>}
      <div className="max-h-48 overflow-auto rounded-md border text-sm">
        <table className="w-full">
          <thead className="sticky top-0 bg-muted"><tr className="text-left"><th className="px-2 py-1 font-medium">Tagihan</th><th className="px-2 py-1 text-right font-medium">Tarif</th><th className="px-2 py-1 text-right font-medium">Lebih bayar</th></tr></thead>
          <tbody>
            {preview.lines.map(line => (
              <tr key={line.label} className="border-t">
                <td className="px-2 py-1">{line.label}</td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums"><span className="text-muted-foreground line-through">{rupiah(line.from)}</span> {rupiah(line.to)}</td>
                <td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">{line.overpaid > 0 ? rupiah(line.overpaid) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function ScholarshipDialog({ yearId, current, onClose }: { yearId: string; current: Scholarship | null; onClose: () => void }) {
  const types = useQuery<{ items: PaymentType[] }>({ queryKey: [`/api/schoolpay/types?tahun=${current?.yearId ?? yearId}`] })
  const categories = useQuery<{ items: ScholarshipCategory[] }>({ queryKey: ['/api/schoolpay/scholarship-categories'] })
  const choices = types.data?.items ?? []
  const [student, setStudent] = useState<ComboboxOption | null>(current ? { value: String(current.studentId), label: current.studentName, hint: current.nis } : null)
  const [typeId, setTypeId] = useState(current ? String(current.typeId) : '')
  const [categoryId, setCategoryId] = useState(current ? String(current.categoryId) : '')
  const [startMonth, setStart] = useState(String(current?.startMonth ?? 7))
  const [endMonth, setEnd] = useState(String(current?.endMonth ?? 6))
  const [reducedTariff, setReduced] = useState<number | null>(current?.reducedTariff ?? null)
  const [preview, setPreview] = useState<ScholarshipPreview | null>(null)
  const [previewError, setPreviewError] = useState('')
  const type = typeId || (choices.length === 1 ? String(choices[0]!.id) : '')
  // A one-time type has no months: the scholarship sets the tariff of its single line.
  const once = choices.find(choice => String(choice.id) === type)?.kind === 'once'
  const input = student && type && categoryId && reducedTariff !== null
    ? { id: current?.id, studentId: Number(student.value), typeId: Number(type), categoryId: Number(categoryId), startMonth: once ? null : Number(startMonth), endMonth: once ? null : Number(endMonth), reducedTariff }
    : null
  const key = JSON.stringify(input)

  useEffect(() => {
    if (!input) { setPreview(null); setPreviewError(''); return }
    const timer = setTimeout(() => {
      request<ScholarshipPreview>('/api/schoolpay/scholarships/preview', 'POST', input)
        .then(result => { setPreview(result); setPreviewError('') }, (error: Error) => { setPreview(null); setPreviewError(error.message) })
    }, 300)
    return () => clearTimeout(timer)
  }, [key])

  const usable = (categories.data?.items ?? []).filter(category => category.active || String(category.id) === categoryId)
  return (
    <FormDialog title={current ? 'Ubah beasiswa' : 'Tambah beasiswa'} description="Tarif tagihan yang tercakup diganti saat disimpan: bulan dalam rentang untuk jenis bulanan, seluruh tagihan untuk jenis sekali bayar. Yang sudah dibayar di atas tarif baru menjadi lebih bayar."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={!!input && !previewError} onClose={onClose}
      onSubmit={async (data) => {
        const body = { ...input, basis: data.get('basis') ?? '', note: data.get('note') ?? '' }
        await request(current ? `/api/schoolpay/scholarships/${current.id}` : '/api/schoolpay/scholarships', current ? 'PUT' : 'POST', body)
        toast.success(!preview?.lines.length ? 'Beasiswa disimpan.' : once ? 'Beasiswa disimpan; tarif tagihannya diubah.' : `Beasiswa disimpan; ${preview.lines.length} bulan diubah.`)
        onClose()
      }}>
      <Field label="Siswa" htmlFor="sch-student"><Combobox id="sch-student" value={student} onChange={setStudent} search={searchStudents} placeholder="Cari nama atau NIS…" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Jenis pembayaran" htmlFor="sch-type">
          <Select value={type} onValueChange={setTypeId}>
            <SelectTrigger id="sch-type" className="w-full"><SelectValue placeholder="Pilih jenis" /></SelectTrigger>
            <SelectContent>{choices.map(t => <SelectItem key={t.id} value={String(t.id)}>{t.name}{t.kind === 'once' ? ' (sekali bayar)' : ''}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        <Field label="Kategori" htmlFor="sch-category">
          <Select value={categoryId} onValueChange={setCategoryId}>
            <SelectTrigger id="sch-category" className="w-full"><SelectValue placeholder="Pilih kategori" /></SelectTrigger>
            <SelectContent>{usable.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
        {!once && <>
        <Field label="Bulan mulai" htmlFor="sch-start">
          <Select value={startMonth} onValueChange={setStart}><SelectTrigger id="sch-start" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{SCHOOL_MONTHS.map(m => <SelectItem key={m} value={String(m)}>{MONTH_NAMES[m]}</SelectItem>)}</SelectContent></Select>
        </Field>
        <Field label="Bulan akhir" htmlFor="sch-end">
          <Select value={endMonth} onValueChange={setEnd}><SelectTrigger id="sch-end" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{SCHOOL_MONTHS.map(m => <SelectItem key={m} value={String(m)}>{MONTH_NAMES[m]}</SelectItem>)}</SelectContent></Select>
        </Field>
        </>}
      </div>
      <Field label={once ? 'Tarif setelah beasiswa' : 'Tarif setelah beasiswa (per bulan)'} htmlFor="sch-tariff" hint="Rp 0 untuk bebas biaya."><NumberInput id="sch-tariff" prefix="Rp" value={reducedTariff} onChange={setReduced} min={0} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dasar" htmlFor="sch-basis"><Input id="sch-basis" name="basis" maxLength={200} defaultValue={current?.basis} placeholder="SK, surat keterangan…" autoComplete="off" /></Field>
        <Field label="Catatan" htmlFor="sch-note"><Input id="sch-note" name="note" maxLength={300} defaultValue={current?.note} autoComplete="off" /></Field>
      </div>
      {previewError ? <p className="text-sm text-destructive" role="alert">{previewError}</p> : <PreviewTable preview={preview} />}
    </FormDialog>
  )
}

function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const query = useQuery<{ items: ScholarshipCategory[] }>({ queryKey: ['/api/schoolpay/scholarship-categories'] })
  const [name, setName] = useState('')
  async function run(action: () => Promise<unknown>) { try { await action() } catch (error) { toast.error((error as Error).message) } }
  return (
    <FormDialog title="Kategori beasiswa" description="Kategori yang sudah dipakai tidak bisa dihapus; nonaktifkan agar tidak muncul di pilihan." submit="Tambah" busyLabel="Menambah…" canSubmit={name.trim() !== ''} onClose={onClose}
      onSubmit={async () => { await request('/api/schoolpay/scholarship-categories', 'POST', { name, sort: (query.data?.items.length ?? 0) + 1 }); setName(''); toast.success('Kategori ditambahkan.') }}>
      <div className="max-h-64 space-y-1 overflow-auto">
        {query.data?.items.length === 0 && <p className="text-sm text-muted-foreground">Belum ada kategori.</p>}
        {query.data?.items.map(category => (
          <div key={category.id} className="flex items-center justify-between gap-2 rounded-md px-1 py-1">
            <span className={category.active ? '' : 'text-muted-foreground'}>{category.name}<span className="ml-2 text-xs text-muted-foreground">{category.used} beasiswa</span></span>
            <div className="flex items-center gap-1">
              <Switch checked={category.active} aria-label={`Aktif: ${category.name}`} onCheckedChange={(active) => void run(() => request(`/api/schoolpay/scholarship-categories/${category.id}`, 'PUT', { name: category.name, sort: category.sort, active }))} />
              <Button type="button" variant="ghost" size="icon" aria-label={`Hapus ${category.name}`} disabled={category.used > 0} onClick={() => void run(() => request(`/api/schoolpay/scholarship-categories/${category.id}`, 'DELETE'))}><Trash2 /></Button>
            </div>
          </div>
        ))}
      </div>
      <Field label="Kategori baru" htmlFor="cat-name"><Input id="cat-name" value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Yatim, Prestasi, Saudara kandung…" autoComplete="off" /></Field>
    </FormDialog>
  )
}

function DeleteScholarship({ item, onClose, onDeleted }: { item: Scholarship; onClose: () => void; onDeleted?: () => void }) {
  const preview = useQuery<ScholarshipPreview>({ queryKey: ['scholarship-remove', item.id], queryFn: () => request('/api/schoolpay/scholarships/preview', 'POST', { id: item.id, remove: true }) })
  return (
    <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} title={`Hapus beasiswa ${item.studentName}?`} destructive confirmLabel="Hapus"
      description={item.startMonth === null ? `${item.typeName}: tarif tagihannya kembali ke tarif dasar.` : `${item.typeName} ${item.period}: tarif bulan-bulan ini kembali ke tarif dasar.`}
      onConfirm={async () => { await request(`/api/schoolpay/scholarships/${item.id}`, 'DELETE'); toast.success('Beasiswa dihapus.'); onClose(); onDeleted?.() }}>
      <PreviewTable preview={preview.data ?? null} remove />
    </ConfirmDialog>
  )
}

/**
 * What a scholarship does, for the drawer on Beasiswa: who and what it covers, then each month of the student's invoice
 * in range with its normal and reduced tariff, what was paid and its state, and the total reduction.
 */
function ScholarshipDetail({ item }: { item: Scholarship }) {
  const invoices = useQuery<StudentInvoices>({ queryKey: [`/api/schoolpay/students/${item.studentId}/invoices`] })
  const once = item.startMonth === null
  const invoice = invoices.data?.invoices.find(i => i.typeId === item.typeId && !i.cancelled)
  const lines = invoice?.lines.filter(line => scholarshipCovers(item, line.month)) ?? []
  const reduction = lines.reduce((sum, line) => sum + line.baseTariff - line.tariff, 0)
  return (
    <div className="space-y-6">
      <DetailList>
        <DetailItem label="Siswa"><Link className="underline-offset-4 hover:underline" to={`/app/siswa/${item.studentId}`}>{item.studentName}</Link> ({item.nis}){item.className ? ` · ${item.className}` : ''}</DetailItem>
        <DetailItem label="Jenis pembayaran">{item.typeName} {item.yearName}</DetailItem>
        <DetailItem label="Periode">{item.period}</DetailItem>
        <DetailItem label="Tarif beasiswa"><Money value={item.reducedTariff} />{once ? '' : ' per bulan'}</DetailItem>
        <DetailItem label="Dasar">{item.basis || '–'}</DetailItem>
        <DetailItem label="Catatan">{item.note || '–'}</DetailItem>
      </DetailList>
      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-semibold">{once ? 'Tagihan yang mendapat keringanan' : 'Bulan yang mendapat keringanan'}</h3>
          {lines.length > 0 && <span className="text-sm text-muted-foreground">Total <Money value={reduction} className="font-medium text-foreground" /></span>}
        </div>
        {invoices.isLoading ? <Skeleton className="h-32 w-full" /> : !invoice ? (
          <p className="rounded-md border p-3 text-sm text-muted-foreground">Tagihan {item.typeName} {item.yearName} untuk siswa ini belum dibuat. Tarif beasiswa dipakai saat tagihannya dibuat.</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {lines.map(line => (
              <li key={line.id} className="flex items-center gap-3 p-3">
                <span className="min-w-0 flex-1">{line.label}<span className="block text-xs text-muted-foreground">
                  <Money value={line.tariff} />{line.tariff !== line.baseTariff && <> dari <span className="line-through"><Money value={line.baseTariff} /></span></>} · dibayar <Money value={line.paid} />
                </span></span>
                <LineBadge state={line.state} remaining={line.remaining} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Scholarships of a year (SPEC 7): list, recap per category, add or change with a preview, paste import. Bendahara only. */
export default function Scholarships() {
  const { me, loading } = useMe()
  const table = useDataTable<Scholarship>({ endpoint: '/api/schoolpay/scholarships', defaultSort: 'student', extra: EXTRA })
  const admin = me?.role === 'bendahara'
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: ['/api/schoolpay/years'], enabled: admin })
  const categories = useQuery<{ items: ScholarshipCategory[] }>({ queryKey: ['/api/schoolpay/scholarship-categories'], enabled: admin })
  const yearId = table.extra.tahun || String(years.data?.items.find(year => year.active)?.id ?? '')
  const recap = useQuery<{ items: ScholarshipRecapRow[] }>({ queryKey: [`/api/schoolpay/scholarships/recap?tahun=${yearId}`], enabled: admin && yearId !== '' })
  const [dialog, setDialog] = useState<{ edit?: Scholarship | null; remove?: Scholarship; categories?: true } | null>(null)
  const [importing, setImporting] = useState(false)
  const view = useViewParam()
  const viewed = useQuery<Scholarship>({ queryKey: [`/api/schoolpay/scholarships/${view.id}`], enabled: admin && view.id !== null })
  if (loading) return <Skeleton className="h-40 w-full" />
  if (!admin) return <EmptyState icon={GraduationCap} title="Hanya untuk bendahara" description="Beasiswa mengubah tarif tagihan siswa." />
  const { extra, setExtra } = table
  const activeYear = years.data?.items.find(year => year.active)
  const total = recap.data?.items.reduce((sum, row) => sum + row.reduction, 0) ?? 0

  const columns: Column<Scholarship>[] = [
    { id: 'student', header: 'Siswa', sortable: true, cell: row => <><button type="button" data-row-link className={ROW_LINK} onClick={() => view.open(row.id)}>{row.studentName}</button><div className="text-xs text-muted-foreground">{row.nis}{row.className ? ` · ${row.className}` : ''}</div><div className="whitespace-normal text-xs text-muted-foreground md:hidden">{row.typeName} {row.period}<span className="sm:hidden"> · {rupiah(row.reducedTariff)}</span></div></> },
    { id: 'type', header: 'Jenis', sortable: true, className: 'hidden md:table-cell', cell: row => <>{row.typeName}<div className="text-xs text-muted-foreground">{row.period}</div></> },
    { id: 'category', header: 'Kategori', className: 'hidden sm:table-cell', cell: row => <Badge variant="outline">{row.categoryName}</Badge> },
    { id: 'reduced', header: 'Tarif', sortable: true, className: 'hidden text-right sm:table-cell', cell: row => <Money value={row.reducedTariff} /> },
    { id: 'actions', header: '', className: 'w-10', cell: row => <div className={ABOVE_ROW}><RowActions label={`Aksi untuk ${row.studentName}`} actions={[{ label: 'Ubah', icon: Pencil, onSelect: () => setDialog({ edit: row }) }]} danger={[{ label: 'Hapus', icon: Trash2, onSelect: () => setDialog({ remove: row }) }]} /></div> },
  ]

  return (
    <div className="space-y-6">
      <PageHeader title="Beasiswa" description="Keringanan tarif per siswa: rentang bulan untuk jenis bulanan (SPP), atau seluruh tagihan untuk jenis sekali bayar (uang gedung, daftar ulang). Tarif tagihannya diganti saat beasiswa disimpan."
        actions={<>
          <Button variant="outline" onClick={() => setDialog({ categories: true })}><Tags />Kategori</Button>
          <Button variant="outline" onClick={() => setImporting(true)} disabled={!activeYear}><Upload />Impor</Button>
          <Button onClick={() => setDialog({ edit: null })} disabled={!yearId}><Plus />Tambah beasiswa</Button>
        </>} />
      {(recap.data?.items.length ?? 0) > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {recap.data!.items.map(row => (
            <Card key={row.categoryId} className="py-0"><CardContent className="p-4">
              <p className="text-sm text-muted-foreground">{row.categoryName}</p>
              <p className="text-lg font-semibold"><Money value={row.reduction} /></p>
              <p className="text-xs text-muted-foreground">{row.students} siswa · {row.scholarships} beasiswa</p>
            </CardContent></Card>
          ))}
          <Card className="py-0"><CardContent className="p-4"><p className="text-sm text-muted-foreground">Total keringanan</p><p className="text-lg font-semibold"><Money value={total} /></p><p className="text-xs text-muted-foreground">tagihan yang tidak dibatalkan</p></CardContent></Card>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-3">
        <Select value={yearId} onValueChange={(value) => setExtra({ tahun: value === String(activeYear?.id) ? '' : value })}>
          <SelectTrigger className="w-44" aria-label="Tahun ajaran"><SelectValue placeholder="Tahun ajaran" /></SelectTrigger>
          <SelectContent>{years.data?.items.map(year => <SelectItem key={year.id} value={String(year.id)}>{year.name}{year.active ? ' (aktif)' : ''}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={extra.kategori || ANY} onValueChange={(value) => setExtra({ kategori: value === ANY ? '' : value })}>
          <SelectTrigger className="w-44" aria-label="Kategori"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ANY}>Semua kategori</SelectItem>{categories.data?.items.map(c => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <ClickableRows><DataTable table={table} columns={columns} rowKey={row => row.id} searchPlaceholder="Cari nama atau NIS…" empty={categories.data?.items.length === 0 ? 'Buat kategori dulu, lalu tambahkan beasiswa.' : 'Belum ada beasiswa di tahun ini.'} /></ClickableRows>
      {dialog?.edit !== undefined && <ScholarshipDialog yearId={yearId} current={dialog.edit} onClose={() => setDialog(null)} />}
      {dialog?.remove && <DeleteScholarship item={dialog.remove} onClose={() => setDialog(null)} onDeleted={() => { if (view.id === String(dialog.remove!.id)) view.close() }} />}
      <ListDrawer view={view} rows={table.data?.items ?? []} loading={viewed.isLoading} error={viewed.error?.message}
        title={viewed.data && `Beasiswa ${viewed.data.studentName}`} status={viewed.data && <Badge variant="outline">{viewed.data.categoryName}</Badge>}
        subtitle={viewed.data && `${viewed.data.typeName} · ${viewed.data.period}`}
        actions={viewed.data && <>
          <Button variant="outline" onClick={() => setDialog({ edit: viewed.data })}><Pencil />Ubah</Button>
          <Button variant="outline" onClick={() => setDialog({ remove: viewed.data })}><Trash2 />Hapus</Button>
        </>}>{viewed.data && <ScholarshipDetail item={viewed.data} />}</ListDrawer>
      {dialog?.categories && <CategoriesDialog onClose={() => setDialog(null)} />}
      <PasteImport open={importing} onOpenChange={setImporting} title="Impor beasiswa" description={`Salin sel dari Excel atau Google Sheets. Jenis dicocokkan dengan jenis tahun ajaran aktif (${activeYear?.name ?? '–'}); kosongkan bulan untuk jenis sekali bayar. Semua baris disimpan, atau tidak sama sekali.`}
        fields={IMPORT_FIELDS} example={IMPORT_EXAMPLE}
        preview={async (records) => (await request<{ issues: ImportIssue[] }>('/api/schoolpay/scholarships/import/preview', 'POST', { records })).issues}
        commit={async (records) => `${(await request<{ created: number }>('/api/schoolpay/scholarships/import', 'POST', { records })).created} beasiswa ditambahkan.`} />
    </div>
  )
}
