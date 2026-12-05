/** @jsxImportSource react */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { CalendarRange, CheckCircle2, ChevronRight, KeyRound, Pencil, Plus, School, Trash2, UserMinus, UserPlus, Wallet, X } from 'lucide-react'
import { toast } from 'sonner'
import { FormDialog } from '@/features/auth/admin/UserDialogs'
import { Badge } from '@/ui/components/badge'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Skeleton } from '@/ui/components/skeleton'
import { Switch } from '@/ui/components/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/ui/components/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/ui/components/tabs'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { useViewParam } from '@/ui/DetailDrawer'
import { NewPasswordField } from '@/ui/NewPasswordField'
import { EmptyState, PageHeader } from '@/ui/page'
import { date, request } from '@/ui/shared'
import { gradeFromName, METHOD_KIND_LABEL, type AcademicYear, type CashierList, type PaymentMethod, type SchoolClass, type SetupStatus } from '../contract'
import { Field } from './fields'
import { ListDrawer } from './ListDrawer'
import { useMe } from './me'
import { ResetDialog } from './ResetDialog'
import { ClickableRows, ROW_LINK } from './rows'

const YEARS = '/api/schoolpay/years'
const CLASSES = '/api/schoolpay/classes'
const METHODS = '/api/schoolpay/methods'
const CASHIERS = '/api/schoolpay/cashiers'
const GRADES = Array.from({ length: 12 }, (_, index) => String(index + 1))

function Frame({ children }: { children: ReactNode }) {
  return <div className="overflow-x-auto rounded-lg border"><Table>{children}</Table></div>
}

// ---------- Academic years and classes ----------

function YearDialog({ suggested, onClose }: { suggested: number; onClose: () => void }) {
  const [start, setStart] = useState(String(suggested))
  const valid = /^\d{4}$/.test(start)
  return (
    <FormDialog title="Tahun ajaran baru" description="Tahun ajaran berjalan Juli sampai Juni. Tahun pertama yang dibuat langsung aktif."
      submit="Buat" busyLabel="Membuat…" canSubmit={valid} onClose={onClose}
      onSubmit={async () => { await request(YEARS, 'POST', { startYear: Number(start) }); toast.success(`Tahun ajaran ${start}/${Number(start) + 1} dibuat.`); onClose() }}>
      <Field label="Tahun mulai" htmlFor="year-start" hint={valid ? `Menjadi ${start}/${Number(start) + 1}.` : 'Empat angka, misalnya 2026.'}>
        <Input id="year-start" inputMode="numeric" maxLength={4} value={start} onChange={e => setStart(e.target.value.replace(/\D/g, ''))} required />
      </Field>
    </FormDialog>
  )
}

function ClassDialog({ year, schoolClass, onClose }: { year: Pick<AcademicYear, 'id' | 'name'>; schoolClass: SchoolClass; onClose: () => void }) {
  const [grade, setGrade] = useState(String(schoolClass.grade))
  return (
    <FormDialog title={`Ubah kelas ${schoolClass.name} (${year.name})`} description="Tingkat menentukan tarif per tingkat pada jenis pembayaran."
      submit="Simpan" busyLabel="Menyimpan…" canSubmit={grade !== ''} onClose={onClose}
      onSubmit={async (data) => {
        await request(`${CLASSES}/${schoolClass.id}`, 'PUT', { name: data.get('name'), grade: Number(grade) })
        toast.success('Kelas disimpan.')
        onClose()
      }}>
      <Field label="Nama kelas" htmlFor="class-name" hint="Misalnya 7A atau X IPA 1."><Input id="class-name" name="name" required maxLength={60} defaultValue={schoolClass.name} autoComplete="off" /></Field>
      <Field label="Tingkat" htmlFor="class-grade">
        <Select value={grade} onValueChange={setGrade}>
          <SelectTrigger id="class-grade" className="w-full"><SelectValue placeholder="Pilih tingkat" /></SelectTrigger>
          <SelectContent>{GRADES.map(value => <SelectItem key={value} value={value}>Tingkat {value}</SelectItem>)}</SelectContent>
        </Select>
      </Field>
    </FormDialog>
  )
}

type ClassRow = { key: number; name: string; grade: string; /** The user picked the grade: typing no longer changes it. */ picked: boolean }
let rowKey = 0
const blankRow = (): ClassRow => ({ key: ++rowKey, name: '', grade: '', picked: false })
const ROW_GRID = 'grid grid-cols-[minmax(0,1fr)_7.5rem_2.25rem] items-center gap-2'

/**
 * Several new classes at once, one row each: Enter goes to the next row, the grade is guessed from the name, and the year's
 * classes are shown so a name is not made twice. A name the year has, or one written twice, is marked and left out.
 */
function NewClassesDialog({ year, existing, onClose }: { year: Pick<AcademicYear, 'id' | 'name'>; existing: SchoolClass[]; onClose: () => void }) {
  const [rows, setRows] = useState<ClassRow[]>(() => [blankRow()])
  const inputs = useRef(new Map<number, HTMLInputElement>())
  const focusKey = useRef<number | null>(null)
  useEffect(() => { if (focusKey.current !== null) { inputs.current.get(focusKey.current)?.focus(); focusKey.current = null } })
  const taken = new Set(existing.map(row => row.name.toLowerCase()))
  const seen = new Set<string>()
  const checked = rows.map(row => {
    const name = row.name.trim()
    const key = name.toLowerCase()
    const problem = !name ? null : taken.has(key) ? 'sudah ada' : seen.has(key) ? 'tertulis dua kali' : null
    if (name) seen.add(key)
    return { row, name, problem }
  })
  const toCreate = checked.filter(entry => entry.name && !entry.problem)
  const update = (key: number, change: Partial<ClassRow>) => setRows(list => list.map(row => row.key === key ? { ...row, ...change } : row))
  const typeName = (row: ClassRow, name: string) => {
    const guess = gradeFromName(name)
    update(row.key, row.picked ? { name } : { name, grade: guess ? String(guess) : '' })
  }
  const addAfter = (key: number) => {
    const row = blankRow()
    focusKey.current = row.key
    setRows(list => { const at = list.findIndex(item => item.key === key) + 1; return [...list.slice(0, at), row, ...list.slice(at)] })
  }
  const next = (key: number) => {
    const at = rows.findIndex(row => row.key === key)
    const following = rows[at + 1]
    if (following) inputs.current.get(following.key)?.focus(); else addAfter(key)
  }
  const remove = (key: number) => setRows(list => list.length > 1 ? list.filter(row => row.key !== key) : [blankRow()])
  return (
    <FormDialog title={`Kelas baru ${year.name}`} description="Satu baris satu kelas; tekan Enter untuk baris berikutnya. Tingkat terisi dari angka di depan nama kelas (7A, X IPA 1); ubah bila perlu. Tingkat menentukan tarif per tingkat."
      submit={toCreate.length > 1 ? `Buat ${toCreate.length} kelas` : 'Buat kelas'} busyLabel="Menyimpan…"
      canSubmit={toCreate.length > 0 && toCreate.every(entry => entry.row.grade !== '')} onClose={onClose}
      onSubmit={async () => {
        await request(`${CLASSES}/batch?tahun=${year.id}`, 'POST', { classes: toCreate.map(entry => ({ name: entry.name, grade: Number(entry.row.grade) })) })
        toast.success(`${toCreate.length} kelas dibuat di ${year.name}: ${toCreate.map(entry => entry.name).join(', ')}.`)
        onClose()
      }}>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Sudah ada di {year.name}</p>
        {existing.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada kelas.</p>
          : <dl className="space-y-1.5 text-sm">{[...new Set(existing.map(row => row.grade))].sort((a, b) => a - b).map(grade => (
            <div key={grade} className="flex flex-wrap items-center gap-1.5">
              <dt className="w-20 shrink-0 text-muted-foreground">Tingkat {grade}</dt>
              {existing.filter(row => row.grade === grade).map(row => <dd key={row.id}><Badge variant="secondary">{row.name}</Badge></dd>)}
            </div>
          ))}</dl>}
      </div>
      <div className="space-y-2">
        <div className={`${ROW_GRID} text-sm font-medium`}><span>Nama kelas</span><span>Tingkat</span></div>
        <div className="max-h-[45vh] space-y-2 overflow-y-auto p-0.5">
          {checked.map(({ row, name, problem }, index) => (
            <div key={row.key}>
              <div className={ROW_GRID}>
                <Input ref={(element) => { if (element) inputs.current.set(row.key, element); else inputs.current.delete(row.key) }}
                  aria-label={`Nama kelas baris ${index + 1}`} value={row.name} maxLength={60} autoComplete="off" aria-invalid={problem !== null}
                  placeholder={index === 0 ? 'Misalnya 7A' : undefined} autoFocus={index === 0}
                  onChange={(event) => typeName(row, event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); next(row.key) } }} />
                <Select value={row.grade} onValueChange={(grade) => update(row.key, { grade, picked: true })}>
                  <SelectTrigger aria-label={`Tingkat baris ${index + 1}`} className="w-full"><SelectValue placeholder="Pilih" /></SelectTrigger>
                  <SelectContent>{GRADES.map(value => <SelectItem key={value} value={value}>Tingkat {value}</SelectItem>)}</SelectContent>
                </Select>
                <Button type="button" variant="ghost" size="icon" aria-label={`Hapus baris ${index + 1}`} onClick={() => remove(row.key)}><X /></Button>
              </div>
              {problem && <p className="mt-1 text-xs text-destructive">{name} {problem}; tidak ikut dibuat.</p>}
              {!problem && name && row.grade === '' && <p className="mt-1 text-xs text-muted-foreground">Pilih tingkat untuk {name}.</p>}
            </div>
          ))}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={() => addAfter(rows[rows.length - 1]!.key)}><Plus />Tambah baris</Button>
      </div>
    </FormDialog>
  )
}

/**
 * A year's classes with their own add, edit and delete dialogs: classes belong to one year, so each year gets its own.
 * Shown in the year's drawer on Data sekolah and in a sheet on Persiapan (`fromPreparation` drops the link back to it).
 */
export function YearClasses({ year, fromPreparation = false }: { year: Pick<AcademicYear, 'id' | 'name'>; fromPreparation?: boolean }) {
  const classes = useQuery<{ items: SchoolClass[] }>({ queryKey: [`${CLASSES}?tahun=${year.id}`] })
  const [dialog, setDialog] = useState<{ edit?: SchoolClass } | null>(null)
  const [removingClass, setRemovingClass] = useState<SchoolClass | null>(null)
  const items = classes.data?.items ?? []
  return (
    <section className="space-y-3">
      <div className={`flex items-center gap-3 ${fromPreparation ? 'justify-end' : 'justify-between'}`}>
        {!fromPreparation && <h3 className="font-semibold">Kelas {year.name}</h3>}
        <Button variant="outline" size="sm" onClick={() => setDialog({})}><Plus />Kelas baru</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Setiap tahun ajaran punya daftar kelasnya sendiri.{fromPreparation ? ' Tingkat menentukan tarif per tingkat dan saran kelas tujuan saat siswa dinaikkan.' : <> Siswa dinaikkan ke kelas tahun berikutnya di <Link className="underline underline-offset-4" to="/app/persiapan">Persiapan tahun ajaran</Link>.</>}
      </p>
      {classes.isLoading ? <Skeleton className="h-24 w-full" /> : items.length === 0 ? (
        <EmptyState icon={School} title="Belum ada kelas" description={`Buat kelas untuk tahun ajaran ${year.name}. Nama kelas boleh sama dengan tahun lain.`} />
      ) : (
        <Frame>
          <TableHeader><TableRow><TableHead>Kelas</TableHead><TableHead>Tingkat</TableHead><TableHead className="text-right">Siswa</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
          <TableBody>
            {items.map(schoolClass => (
              <TableRow key={schoolClass.id}>
                <TableCell className="font-medium">{schoolClass.name}</TableCell>
                <TableCell>{schoolClass.grade}</TableCell>
                <TableCell className="text-right">{schoolClass.students}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Button variant="ghost" size="icon" aria-label={`Ubah ${schoolClass.name}`} onClick={() => setDialog({ edit: schoolClass })}><Pencil /></Button>
                  <Button variant="ghost" size="icon" aria-label={`Hapus ${schoolClass.name}`} onClick={() => setRemovingClass(schoolClass)} disabled={schoolClass.students > 0} title={schoolClass.students > 0 ? 'Kelas yang punya siswa tidak bisa dihapus.' : undefined}><Trash2 /></Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Frame>
      )}
      {dialog?.edit && <ClassDialog year={year} schoolClass={dialog.edit} onClose={() => setDialog(null)} />}
      {dialog && !dialog.edit && <NewClassesDialog year={year} existing={items} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={removingClass !== null} onOpenChange={(open) => { if (!open) setRemovingClass(null) }} destructive confirmLabel="Hapus"
        title={`Hapus kelas ${removingClass?.name ?? ''} (${year.name})?`} description="Hanya kelas yang belum punya siswa yang bisa dihapus."
        onConfirm={async () => { if (removingClass) { await request(`${CLASSES}/${removingClass.id}`, 'DELETE'); toast.success(`Kelas ${removingClass.name} dihapus.`) } }} />
    </section>
  )
}

/** Tahun ajaran: each row opens the year's drawer (`?tahun=<id>`) with its classes, activation, and delete. */
function YearsTab() {
  const years = useQuery<{ items: AcademicYear[] }>({ queryKey: [YEARS] })
  const view = useViewParam('tahun')
  const [dialog, setDialog] = useState<'year' | null>(null)
  const [removing, setRemoving] = useState<AcademicYear | null>(null)
  const [activating, setActivating] = useState<AcademicYear | null>(null)
  const items = years.data?.items ?? []
  const viewed = items.find(year => String(year.id) === view.id) ?? null
  const suggested = items.length ? Math.max(...items.map(year => year.startYear)) + 1 : new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1

  if (years.isLoading) return <Skeleton className="h-32 w-full" />
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Kelas dibuat per tahun ajaran. Pilih tahun untuk mengatur kelasnya.</p>
        <Button onClick={() => setDialog('year')}><Plus />Tahun ajaran baru</Button>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={CalendarRange} title="Belum ada tahun ajaran" description="Buat tahun ajaran pertama; tahun itu langsung aktif dan menjadi bawaan di semua halaman." />
      ) : (
        <ClickableRows><Frame>
          <TableHeader><TableRow><TableHead>Tahun ajaran</TableHead><TableHead className="text-right">Kelas</TableHead><TableHead className="text-right">Siswa</TableHead><TableHead>Status</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
          <TableBody>
            {items.map(year => (
              <TableRow key={year.id} data-state={view.id === String(year.id) ? 'selected' : undefined}>
                <TableCell><button type="button" data-row-link className={ROW_LINK} onClick={() => view.open(year.id)}>{year.name}</button></TableCell>
                <TableCell className="text-right">{year.classes}</TableCell>
                <TableCell className="text-right">{year.students}</TableCell>
                <TableCell>{year.active && <Badge>Aktif</Badge>}</TableCell>
                <TableCell className="whitespace-nowrap text-sm text-muted-foreground"><span className="inline-flex items-center gap-1">Atur kelas<ChevronRight className="size-4" aria-hidden /></span></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Frame></ClickableRows>
      )}

      <ListDrawer view={view} rows={items} loading={false} error="Tahun ajaran tidak ditemukan."
        title={viewed && `Tahun ajaran ${viewed.name}`} status={viewed?.active && <Badge>Aktif</Badge>}
        subtitle={viewed && `Juli ${viewed.startYear} – Juni ${viewed.startYear + 1} · ${viewed.classes} kelas · ${viewed.students} siswa`}
        actions={viewed && <>
          {!viewed.active && <Button variant="outline" onClick={() => setActivating(viewed)}><CheckCircle2 />Jadikan aktif</Button>}
          <Button variant="outline" onClick={() => setRemoving(viewed)} disabled={viewed.classes > 0} title={viewed.classes > 0 ? 'Hapus kelasnya dulu.' : undefined}><Trash2 />Hapus</Button>
        </>}>
        {viewed && <YearClasses year={viewed} />}
      </ListDrawer>

      {dialog === 'year' && <YearDialog suggested={suggested} onClose={() => setDialog(null)} />}
      <ConfirmDialog open={activating !== null} onOpenChange={(open) => { if (!open) setActivating(null) }} confirmLabel="Jadikan aktif"
        title={`Jadikan ${activating?.name ?? ''} tahun ajaran aktif?`}
        description={<>Tahun aktif menjadi bawaan di kasir, siswa, laporan, dan tunggakan. Untuk menyiapkan tahun depan, tahun ini cukup dibuat, tidak perlu diaktifkan: lihat <Link className="underline" to="/app/persiapan">Persiapan tahun ajaran</Link>.</>}
        onConfirm={async () => { if (activating) { await request(`${YEARS}/${activating.id}/activate`, 'POST'); toast.success(`${activating.name} sekarang aktif.`) } }} />
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Hapus"
        title={`Hapus tahun ajaran ${removing?.name ?? ''}?`} description="Hanya tahun ajaran yang belum punya kelas yang bisa dihapus."
        onConfirm={async () => { if (removing) { await request(`${YEARS}/${removing.id}`, 'DELETE'); view.close(); toast.success(`Tahun ajaran ${removing.name} dihapus.`) } }} />
    </div>
  )
}

// ---------- Payment methods ----------

function MethodDialog({ method, onClose }: { method?: PaymentMethod; onClose: () => void }) {
  const [kind, setKind] = useState<'cash' | 'transfer'>('transfer')
  const [active, setActive] = useState(method?.active ?? true)
  return (
    <FormDialog title={method ? `Ubah ${method.name}` : 'Metode pembayaran baru'} description="Metode muncul di kasir sesuai urutan. Metode nonaktif tidak bisa dipilih untuk transaksi baru."
      submit={method ? 'Simpan' : 'Buat metode'} busyLabel="Menyimpan…" onClose={onClose}
      onSubmit={async (data) => {
        const body = { name: data.get('name'), sort: Number(data.get('sort') || 0), active, ...(method ? {} : { kind }) }
        if (method) await request(`${METHODS}/${method.id}`, 'PUT', body); else await request(METHODS, 'POST', body)
        toast.success(method ? 'Metode disimpan.' : 'Metode dibuat.')
        onClose()
      }}>
      <Field label="Nama" htmlFor="method-name" hint="Misalnya Transfer BSI."><Input id="method-name" name="name" required maxLength={60} defaultValue={method?.name} autoComplete="off" /></Field>
      {!method && (
        <Field label="Jenis" htmlFor="method-kind">
          <Select value={kind} onValueChange={value => setKind(value as 'cash' | 'transfer')}>
            <SelectTrigger id="method-kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="cash">Tunai</SelectItem><SelectItem value="transfer">Transfer</SelectItem></SelectContent>
          </Select>
        </Field>
      )}
      <Field label="Urutan" htmlFor="method-sort" hint="Angka kecil tampil lebih dulu (0–999)."><Input id="method-sort" name="sort" type="number" min={0} max={999} defaultValue={method?.sort ?? 10} /></Field>
      {!method?.system && <label className="flex items-center gap-3 text-sm"><Switch checked={active} onCheckedChange={setActive} />Aktif</label>}
    </FormDialog>
  )
}

function MethodsTab() {
  const methods = useQuery<{ items: PaymentMethod[] }>({ queryKey: [METHODS] })
  const [dialog, setDialog] = useState<{ method?: PaymentMethod } | null>(null)
  if (methods.isLoading) return <Skeleton className="h-32 w-full" />
  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">Tabungan dan Pemindahan dipakai sistem: namanya boleh diubah, tetapi selalu aktif.</p>
        <Button onClick={() => setDialog({})}><Plus />Metode baru</Button>
      </div>
      <Frame>
        <TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Jenis</TableHead><TableHead className="hidden text-right sm:table-cell">Urutan</TableHead><TableHead>Status</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
        <TableBody>
          {(methods.data?.items ?? []).map(method => (
            <TableRow key={method.id}>
              <TableCell className="font-medium">{method.name}</TableCell>
              <TableCell>{METHOD_KIND_LABEL[method.kind]}{method.system && <Badge variant="outline" className="ml-2">Sistem</Badge>}</TableCell>
              <TableCell className="hidden text-right sm:table-cell">{method.sort}</TableCell>
              <TableCell><Badge variant={method.active ? 'default' : 'secondary'}>{method.active ? 'Aktif' : 'Nonaktif'}</Badge></TableCell>
              <TableCell><Button variant="ghost" size="icon" aria-label={`Ubah ${method.name}`} onClick={() => setDialog({ method })}><Pencil /></Button></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Frame>
      {dialog && <MethodDialog method={dialog.method} onClose={() => setDialog(null)} />}
    </div>
  )
}

// ---------- Cashier accounts ----------

function CashierDialog({ candidates, onClose }: { candidates: CashierList['candidates']; onClose: () => void }) {
  const [mode, setMode] = useState<'new' | 'existing'>('new')
  const [login, setLogin] = useState('')
  const [existing, setExisting] = useState('')
  return (
    <FormDialog title="Kasir baru" description="Kasir mencatat pembayaran dan tabungan, mencetak kuitansi, dan melihat laporan kas harian."
      submit="Tambahkan" busyLabel="Menambahkan…" canSubmit={mode === 'new' || existing !== ''} onClose={onClose}
      onSubmit={async (data) => {
        if (mode === 'existing') await request(CASHIERS, 'POST', { userId: Number(existing) })
        else await request(CASHIERS, 'POST', { username: data.get('username'), password: data.get('password') })
        toast.success('Kasir ditambahkan.')
        onClose()
      }}>
      <Tabs value={mode} onValueChange={value => setMode(value as 'new' | 'existing')}>
        <TabsList className="w-full"><TabsTrigger value="new">Akun baru</TabsTrigger><TabsTrigger value="existing" disabled={candidates.length === 0}>Akun yang ada</TabsTrigger></TabsList>
      </Tabs>
      {mode === 'new' ? <>
        <Field label="Username" htmlFor="cashier-username" hint="3–40 karakter: huruf kecil, angka, _ atau -.">
          <Input id="cashier-username" name="username" required minLength={3} maxLength={40} pattern="[a-z0-9_\-]{3,40}" autoComplete="off" onChange={e => setLogin(e.target.value)} />
        </Field>
        <Field label="Kata sandi awal" htmlFor="cashier-password"><NewPasswordField id="cashier-password" name="password" required login={login} /></Field>
        <p className="text-xs text-muted-foreground">Kata sandi awal wajib diganti saat kasir masuk pertama kali.</p>
      </> : (
        <Field label="Akun" htmlFor="cashier-existing" hint="Akun staf (bukan admin) yang belum menjadi kasir.">
          <Select value={existing} onValueChange={setExisting}>
            <SelectTrigger id="cashier-existing" className="w-full"><SelectValue placeholder="Pilih akun" /></SelectTrigger>
            <SelectContent>{candidates.map(candidate => <SelectItem key={candidate.userId} value={String(candidate.userId)}>{candidate.username}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      )}
    </FormDialog>
  )
}

function CashiersTab() {
  const list = useQuery<CashierList>({ queryKey: [CASHIERS] })
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<{ userId: number; username: string } | null>(null)
  if (list.isLoading || !list.data) return <Skeleton className="h-32 w-full" />
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Button onClick={() => setAdding(true)}><UserPlus />Kasir baru</Button></div>
      {list.data.items.length === 0 ? (
        <EmptyState icon={UserPlus} title="Belum ada kasir" description="Bendahara bisa mencatat pembayaran sendiri; tambahkan kasir bila ada petugas lain." />
      ) : (
        <Frame>
          <TableHeader><TableRow><TableHead>Username</TableHead><TableHead>Akun</TableHead><TableHead>Kasir sejak</TableHead><TableHead className="w-0" /></TableRow></TableHeader>
          <TableBody>
            {list.data.items.map(cashier => (
              <TableRow key={cashier.userId}>
                <TableCell className="font-medium">{cashier.username}</TableCell>
                <TableCell><Badge variant={cashier.active ? 'default' : 'secondary'}>{cashier.active ? 'Aktif' : 'Nonaktif'}</Badge></TableCell>
                <TableCell>{date.format(new Date(cashier.createdAt))}</TableCell>
                <TableCell><Button variant="ghost" size="icon" aria-label={`Lepas ${cashier.username} dari kasir`} onClick={() => setRemoving(cashier)}><UserMinus /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Frame>
      )}
      <p className="text-xs text-muted-foreground">Menonaktifkan atau menghapus akun dilakukan di halaman Pengguna.</p>
      {adding && <CashierDialog candidates={list.data.candidates} onClose={() => setAdding(false)} />}
      <ConfirmDialog open={removing !== null} onOpenChange={(open) => { if (!open) setRemoving(null) }} destructive confirmLabel="Lepas"
        title={`Lepas ${removing?.username ?? ''} dari kasir?`} description="Akunnya tetap ada dan transaksi yang pernah dicatat tetap tersimpan, tetapi ia tidak bisa lagi membuka halaman kasir."
        onConfirm={async () => { if (removing) { await request(`${CASHIERS}/${removing.userId}`, 'DELETE'); toast.success(`${removing.username} dilepas dari kasir.`) } }} />
    </div>
  )
}

const TABS = ['tahun', 'metode', 'kasir'] as const

/** Data sekolah (`?tab=metode|kasir`): academic years and classes, payment methods, cashier accounts. Bendahara only. */
export default function Masters() {
  const { me, loading } = useMe()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find(name => name === params.get('tab')) ?? 'tahun'
  const setTab = (next: string) => setParams(current => { const copy = new URLSearchParams(current); if (next === 'tahun') copy.delete('tab'); else copy.set('tab', next); copy.delete('tahun'); return copy }, { replace: true })
  if (loading) return <Skeleton className="h-40 w-full" />
  if (me?.role !== 'bendahara') return <EmptyState icon={KeyRound} title="Hanya untuk bendahara" description="Halaman ini mengatur tahun ajaran, kelas, metode pembayaran, dan akun kasir." />
  return (
    <div className="space-y-6">
      <PageHeader title="Data sekolah" description="Tahun ajaran, kelas, metode pembayaran, dan akun kasir." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="tahun"><CalendarRange />Tahun & kelas</TabsTrigger>
          <TabsTrigger value="metode"><Wallet />Metode</TabsTrigger>
          <TabsTrigger value="kasir"><UserPlus />Kasir</TabsTrigger>
        </TabsList>
        <TabsContent value="tahun" className="pt-2"><YearsTab /></TabsContent>
        <TabsContent value="metode" className="pt-2"><MethodsTab /></TabsContent>
        <TabsContent value="kasir" className="pt-2"><CashiersTab /></TabsContent>
      </Tabs>
      <StartOver />
    </div>
  )
}

/** "Mulai ulang dari awal" (SPEC 13.3), last on the page, only while a reset is allowed. */
function StartOver() {
  const facts = useQuery<SetupStatus>({ queryKey: ['/api/schoolpay/onboarding'] })
  const [open, setOpen] = useState(false)
  if (!facts.data?.resettable) return null
  const demo = facts.data.demo !== null
  return (
    <section aria-labelledby="start-over" className="flex flex-col gap-3 rounded-lg border border-destructive/40 p-4 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <h2 id="start-over" className="font-semibold">{demo ? 'Hapus data contoh' : 'Mulai ulang dari awal'}</h2>
        <p className="text-sm text-muted-foreground">{demo
          ? 'Hapus semua data contoh, lalu isi data asli sekolah lewat panduan awal.'
          : 'Belum ada transaksi, jadi data yang sudah diisi masih bisa dihapus semuanya untuk mengulang panduan awal. Setelah ada pembayaran atau tabungan, pilihan ini hilang.'}</p>
      </div>
      <Button variant="outline" className="shrink-0 border-destructive/50 text-destructive hover:bg-destructive/10" onClick={() => setOpen(true)}>{demo ? 'Hapus data contoh' : 'Mulai ulang'}</Button>
      {open && <ResetDialog demo={demo} onClose={() => setOpen(false)} />}
    </section>
  )
}
