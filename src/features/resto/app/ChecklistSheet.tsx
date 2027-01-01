/** @jsxImportSource react */
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/components/select'
import { Separator } from '@/ui/components/separator'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/ui/components/sheet'
import { Skeleton } from '@/ui/components/skeleton'
import { request } from '@/ui/shared'
import { usePublicSettings } from '@/ui/site'
import { ACCOUNT_IDENTIFIER_PATTERN, batchLabels, MAX_TABLE_BATCH, OUTLET_ROLES, ROLE_LABELS, type MeCompany, type Member, type MeOutlet, type OutletRole, type Table } from '../contract'
import { rupiah } from './format'
import MoneyInput from './MoneyInput'
import { screenPath } from './navState'
import { SAMPLE_MENU } from './OutletMenu'
import KitchenStaffPanel from './setup/KitchenStaffPanel'
import ReceiptPanel from './setup/ReceiptPanel'

export type ChecklistStep = 'menu' | 'tables' | 'staff' | 'receipt'

const fail = (error: unknown, fallback: string) => toast.error(error instanceof Error ? error.message : fallback)

const sample = (labels: string[]) => labels.length <= 6 ? labels.join(', ') : `${labels.slice(0, 3).join(', ')}, …, ${labels[labels.length - 1]}`

function nextNumber(tables: Table[], prefix: string): number {
  const head = prefix.toLowerCase()
  let highest = 0
  for (const t of tables) {
    const label = t.label.toLowerCase()
    if (!label.startsWith(head)) continue
    const rest = label.slice(head.length)
    if (/^\d+$/.test(rest)) highest = Math.max(highest, Number(rest))
  }
  return highest + 1
}

type MenuRow = { name: string; category: string; price: string; skipKitchen: boolean }
const blankMenuRow = (): MenuRow => ({ name: '', category: '', price: '', skipKitchen: false })

function MenuStep({ company, outlet, onDone }: { company: MeCompany; outlet: MeOutlet; onDone: () => void }) {
  const base = `/api/resto/outlets/${outlet.id}`
  const [rows, setRows] = useState<MenuRow[]>(() => [blankMenuRow(), blankMenuRow(), blankMenuRow()])
  const [busy, setBusy] = useState(false)
  const [seeding, setSeeding] = useState(false)

  if (!company.admin) {
    return <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Produk berasal dari katalog perusahaan. Minta admin perusahaan menambah produk, atau atur harga produk yang sudah ada di halaman Menu.</p>
      <Button asChild className="w-full"><Link to={screenPath('menu', company, outlet)} onClick={onDone}>Buka halaman Menu</Link></Button>
    </div>
  }

  const updateRow = (i: number, patch: Partial<MenuRow>) => setRows((old) => old.map((r, j) => j === i ? { ...r, ...patch } : r))
  const filledCount = rows.filter((r) => r.name.trim()).length

  async function saveRows(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const filled = rows.filter((r) => r.name.trim())
    if (!filled.length) { toast.error('Isi minimal satu menu.'); return }
    const missing = filled.find((r) => !r.price)
    if (missing) { toast.error(`Isi harga ${missing.name.trim()}.`); return }
    const items = filled.map((r) => ({
      name: r.name.trim(),
      category: r.category.trim() || null,
      price: Number(r.price),
      skipKitchen: r.skipKitchen,
    }))
    setBusy(true)
    try {
      const { count } = await request<{ count: number }>(`${base}/quick-menu`, 'POST', { items })
      toast.success(`${count} menu ditambahkan.`)
      onDone()
    } catch (error) {
      fail(error, 'Gagal menambahkan menu.')
    } finally {
      setBusy(false)
    }
  }

  async function seedSample() {
    setSeeding(true)
    try {
      const { count } = await request<{ count: number }>(`${base}/quick-menu`, 'POST', { items: SAMPLE_MENU })
      toast.success(`${count} contoh menu ditambahkan.`)
      onDone()
    } catch (error) {
      fail(error, 'Gagal menambahkan contoh menu.')
    } finally {
      setSeeding(false)
    }
  }

  return <div className="space-y-6">
    <form onSubmit={saveRows} className="space-y-4">
      <ul className="space-y-3">
        {rows.map((r, i) => <li key={i} className="space-y-3 rounded-lg border p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Menu {i + 1}</span>
            {rows.length > 1 && <Button type="button" variant="ghost" size="icon" className="size-7" aria-label={`Hapus baris ${i + 1}`} onClick={() => setRows((old) => old.filter((_, j) => j !== i))}><Trash2 className="size-3.5" /></Button>}
          </div>
          <Input aria-label={`Nama menu ${i + 1}`} maxLength={100} value={r.name} onChange={(e) => updateRow(i, { name: e.target.value })} placeholder={['Nasi goreng', 'Ayam bakar', 'Es teh'][i] ?? 'Nama menu'} autoComplete="off" />
          <div className="grid grid-cols-2 gap-2">
            <MoneyInput aria-label={`Harga menu ${i + 1}`} value={r.price} onValueChange={(price) => updateRow(i, { price })} placeholder="Harga" />
            <Input aria-label={`Kategori menu ${i + 1}`} maxLength={50} value={r.category} onChange={(e) => updateRow(i, { category: e.target.value })} placeholder={['Makanan', 'Makanan', 'Minuman'][i] ?? 'Kategori'} autoComplete="off" />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={`quick-menu-skip-${i}`} checked={r.skipKitchen} onCheckedChange={(v) => updateRow(i, { skipKitchen: v === true })} />
            <Label htmlFor={`quick-menu-skip-${i}`} className="text-xs font-normal">Langsung siap (tanpa dapur)</Label>
          </div>
        </li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => setRows((old) => [...old, blankMenuRow()])}><Plus />Tambah baris</Button>
      </div>
      <Button type="submit" className="w-full" disabled={busy || seeding}>
        {busy ? 'Menyimpan…' : filledCount > 1 ? `Simpan ${filledCount} menu` : 'Simpan menu'}
      </Button>
    </form>

    <div className="relative flex items-center gap-3 text-xs text-muted-foreground">
      <Separator className="flex-1" /><span>atau mulai lebih cepat</span><Separator className="flex-1" />
    </div>

    <div className="space-y-3 rounded-lg border p-3">
      <div className="space-y-1">
        <p className="text-sm font-medium">Isi contoh menu ({SAMPLE_MENU.length} item)</p>
        <p className="text-xs text-muted-foreground">Langsung dijual di outlet ini. Harga bisa diubah dan menu bisa diarsipkan nanti.</p>
      </div>
      <ul className="divide-y rounded-md border text-xs">
        {SAMPLE_MENU.map((m) => <li key={m.name} className="flex justify-between gap-2 px-2.5 py-1.5">
          <span className="truncate">{m.name} <span className="text-muted-foreground">· {m.category}</span></span>
          <span className="shrink-0 tabular-nums">{rupiah(m.price)}</span>
        </li>)}
      </ul>
      <Button type="button" variant="outline" className="w-full" disabled={busy || seeding} onClick={() => void seedSample()}>
        <Sparkles />{seeding ? 'Menambahkan…' : `Tambahkan ${SAMPLE_MENU.length} contoh menu`}
      </Button>
    </div>
  </div>
}

function TablesStep({ outletId, onDone }: { outletId: number; onDone: () => void }) {
  const base = `/api/resto/outlets/${outletId}/tables`
  const tables = useQuery<{ tables: Table[] }>({ queryKey: [base] })
  if (tables.isPending) return <Skeleton className="h-40 w-full" />
  if (tables.isError) return <Alert variant="destructive" role="alert"><AlertDescription>{tables.error.message}</AlertDescription></Alert>
  return <TablesStepForm base={base} tables={tables.data.tables} onDone={onDone} />
}

function TablesStepForm({ base, tables, onDone }: { base: string; tables: Table[]; onDone: () => void }) {
  const [many, setMany] = useState(true)
  const [prefix, setPrefix] = useState('')
  const [from, setFrom] = useState(() => String(nextNumber(tables, '')))
  const [to, setTo] = useState(() => String(nextNumber(tables, '') + 9))
  const [busy, setBusy] = useState(false)

  const changePrefix = (value: string) => {
    setPrefix(value)
    const next = nextNumber(tables, value.trimStart())
    setFrom(String(next))
    setTo(String(next + 9))
  }

  const start = Number(from), end = Number(to)
  const whole = (n: number, raw: string) => raw !== '' && Number.isInteger(n) && n >= 0 && n <= 9999
  const rangeError = !whole(start, from) || !whole(end, to)
    ? 'Isi nomor 0–9999.'
    : end < start
      ? 'Nomor akhir harus sama atau lebih besar dari nomor awal.'
      : end - start + 1 > MAX_TABLE_BATCH
        ? `Paling banyak ${MAX_TABLE_BATCH} meja sekaligus.`
        : ''
  const labels = rangeError ? [] : batchLabels(prefix.trimStart(), start, end)
  const taken = new Set(tables.map((t) => t.label.toLowerCase()))
  const fresh = labels.filter((l) => !taken.has(l.toLowerCase()))
  const skipped = labels.filter((l) => taken.has(l.toLowerCase()))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const area = data.get('area')
    const capacity = data.get('capacity') ? Number(data.get('capacity')) : null
    setBusy(true)
    try {
      if (!many) {
        await request(base, 'POST', { label: data.get('label'), area, capacity })
        toast.success(`Meja ${data.get('label')} ditambahkan.`)
      } else {
        const result = await request<{ created: number; skipped: string[] }>(`${base}/bulk`, 'POST', { from: start, to: end, prefix, area, capacity })
        toast.success(`${result.created} meja ditambahkan.${result.skipped.length ? ` ${result.skipped.length} sudah ada, dilewati.` : ''}`)
      }
      onDone()
    } catch (error) {
      fail(error, 'Gagal menambahkan meja.')
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={submit} className="space-y-4">
    <div className="grid grid-cols-2 gap-1 rounded-md bg-muted p-1" role="tablist" aria-label="Cara menambah meja">
      {[false, true].map((m) => <Button key={String(m)} type="button" size="sm" role="tab" aria-selected={many === m} variant={many === m ? 'default' : 'ghost'} onClick={() => setMany(m)}>{m ? 'Banyak sekaligus' : 'Satu meja'}</Button>)}
    </div>

    {!many ? <>
      <div className="space-y-2"><Label htmlFor="sheet-table-label">Label</Label><Input id="sheet-table-label" name="label" required maxLength={20} placeholder="mis. A1" autoComplete="off" /></div>
      <div className="space-y-2"><Label htmlFor="sheet-table-area">Area (opsional)</Label><Input id="sheet-table-area" name="area" maxLength={50} placeholder="mis. Lantai 1" autoComplete="off" /></div>
      <div className="space-y-2"><Label htmlFor="sheet-table-capacity">Kapasitas (opsional)</Label><Input id="sheet-table-capacity" name="capacity" type="number" inputMode="numeric" min={1} max={500} step={1} /></div>
    </> : <>
      <div className="grid grid-cols-3 gap-3">
        <div className="space-y-2"><Label htmlFor="sheet-batch-prefix">Awalan</Label><Input id="sheet-batch-prefix" value={prefix} onChange={(e) => changePrefix(e.target.value)} maxLength={10} placeholder="mis. A" autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="sheet-batch-from">Dari nomor</Label><Input id="sheet-batch-from" value={from} onChange={(e) => setFrom(e.target.value)} type="number" inputMode="numeric" min={0} max={9999} step={1} required /></div>
        <div className="space-y-2"><Label htmlFor="sheet-batch-to">Sampai</Label><Input id="sheet-batch-to" value={to} onChange={(e) => setTo(e.target.value)} type="number" inputMode="numeric" min={0} max={9999} step={1} required /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="sheet-batch-area">Area (opsional)</Label><Input id="sheet-batch-area" name="area" maxLength={50} autoComplete="off" /></div>
        <div className="space-y-2"><Label htmlFor="sheet-batch-capacity">Kapasitas (opsional)</Label><Input id="sheet-batch-capacity" name="capacity" type="number" inputMode="numeric" min={1} max={500} step={1} /></div>
      </div>
      <div className="rounded-md border p-3 text-sm" aria-live="polite">
        {rangeError ? <p className="text-destructive">{rangeError}</p> : <>
          <p>{fresh.length ? <>Akan dibuat <strong>{fresh.length} meja</strong>: {sample(fresh)}</> : 'Semua label ini sudah ada.'}</p>
          {skipped.length > 0 && <p className="mt-1 text-muted-foreground">Sudah ada, dilewati: {sample(skipped)}</p>}
        </>}
      </div>
    </>}

    <Button type="submit" className="w-full" disabled={busy || (many && fresh.length === 0)}>
      {busy ? 'Menambahkan…' : many ? (fresh.length ? `Tambah ${fresh.length} meja` : 'Tambah meja') : 'Tambah meja'}
    </Button>
  </form>
}

function StaffStep({ company, outlet, onDone }: { company: MeCompany; outlet: MeOutlet; onDone: () => void }) {
  const base = `/api/resto/companies/${company.id}`
  const googleOnly = usePublicSettings()['auth.loginMode'] === 'google-only'
  const members = useQuery<{ members: Member[] }>({ queryKey: [`${base}/members`], enabled: company.admin })
  const [role, setRole] = useState<OutletRole>('cashier')
  const [busy, setBusy] = useState(false)

  if (!company.admin) return <KitchenStaffPanel outletId={outlet.id} />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const username = String(data.get('username') ?? '').trim().toLowerCase()
    const password = googleOnly ? '' : String(data.get('password') ?? '')
    setBusy(true)
    try {
      const existing = !password ? members.data?.members.find((m) => m.username.toLowerCase() === username) : undefined
      const added = existing ?? (await request<{ member: Member }>(`${base}/members`, 'POST', password ? { username, password } : { username })).member
      await request(`${base}/members/${added.userId}/outlets/${outlet.id}`, 'PUT', { role })
      toast.success(`${added.displayName || added.username} ditambahkan sebagai ${ROLE_LABELS[role].toLowerCase()} di ${outlet.name}.`)
      onDone()
    } catch (error) {
      fail(error, 'Gagal menambahkan staf.')
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={submit} className="space-y-4">
    {googleOnly && <p className="text-sm text-muted-foreground">Pada mode login Google-only, akun baru tidak memakai kata sandi. Admin aplikasi menambahkan email Google orang tersebut di halaman Pengguna terlebih dahulu, lalu masukkan email itu di sini.</p>}
    <div className="space-y-2">
      <Label htmlFor="sheet-staff-username">Username atau email</Label>
      <Input id="sheet-staff-username" name="username" required minLength={3} maxLength={254} pattern={ACCOUNT_IDENTIFIER_PATTERN} placeholder={googleOnly ? 'mis. kasir@gmail.com' : 'mis. kasir1 atau kasir@gmail.com'} autoComplete="off" />
      <p className="text-xs text-muted-foreground">{googleOnly
        ? 'Gunakan email akun yang terverifikasi, email Google yang masih menunggu masuk pertama kali, atau username akun yang sudah ada. Jika email tidak ditemukan, gunakan username dari halaman Pengguna.'
        : 'Gunakan email atau username untuk akun yang sudah ada. Untuk akun baru, gunakan username (3–40 karakter: huruf kecil, angka, _ atau -). Jika email tidak ditemukan, gunakan username dari halaman Pengguna.'}</p>
    </div>
    {!googleOnly && <div className="space-y-2">
      <Label htmlFor="sheet-staff-password">Kata sandi sementara (akun baru saja)</Label>
      <Input id="sheet-staff-password" name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" />
      <p className="text-xs text-muted-foreground">Kosongkan bila akun sudah ada. Akun baru wajib menggantinya saat masuk pertama kali.</p>
    </div>}
    <div className="space-y-2">
      <Label htmlFor="sheet-staff-role">Peran di {outlet.name}</Label>
      <Select value={role} onValueChange={(value) => setRole(value as OutletRole)}>
        <SelectTrigger id="sheet-staff-role" className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          {OUTLET_ROLES.filter((r) => r !== 'kitchen').map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
    <Button type="submit" className="w-full" disabled={busy}>{busy ? 'Menambahkan…' : 'Tambah staf'}</Button>
  </form>
}

const META: Record<ChecklistStep, { title: string; description: string }> = {
  menu: { title: 'Tambah menu', description: 'Produk dengan harga yang langsung dijual di outlet ini.' },
  tables: { title: 'Atur meja', description: 'Tambahkan satu meja atau beberapa meja bernomor urut sekaligus.' },
  staff: { title: 'Tambah staf', description: 'Buat akun staf baru atau hubungkan akun yang sudah ada untuk outlet ini.' },
  receipt: { title: 'Isi teks struk', description: 'Nama dan alamat outlet dicetak otomatis. Tambahkan teks pembuka dan penutup struk.' },
}

export default function ChecklistSheet({ step, company, outlet, onClose }: {
  step: ChecklistStep | null
  company: MeCompany
  outlet: MeOutlet
  onClose: () => void
}) {
  const o = `/app/resto/o/${outlet.id}`
  const fullLink = step === 'menu'
    ? { to: screenPath('menu', company, outlet), label: 'Buka halaman Menu lengkap' }
    : step === 'tables'
      ? { to: `${o}/config?tab=tables`, label: 'Kelola semua meja' }
      : step === 'staff'
        ? company.admin
          ? { to: `${o}/config?tab=staff`, label: 'Kelola semua staf' }
          : { to: `${o}/screens?tab=kitchen`, label: 'Buka pengaturan layar dapur' }
        : step === 'receipt'
          ? { to: `${o}/config?tab=receipt`, label: 'Buka pengaturan struk' }
          : null

  return <Sheet open={step !== null} onOpenChange={(open) => { if (!open) onClose() }}>
    <SheetContent side="right" className="w-full sm:max-w-md">
      {step && <>
        <SheetHeader>
          <SheetTitle>{META[step].title}</SheetTitle>
          <SheetDescription>{META[step].description}</SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {step === 'menu' && <MenuStep company={company} outlet={outlet} onDone={onClose} />}
          {step === 'tables' && <TablesStep outletId={outlet.id} onDone={onClose} />}
          {step === 'staff' && <StaffStep company={company} outlet={outlet} onDone={onClose} />}
          {step === 'receipt' && <ReceiptPanel outletId={outlet.id} hideHeading stacked onSaved={onClose} />}
        </div>
        {fullLink && <SheetFooter className="border-t">
          <Button asChild variant="ghost" size="sm" className="w-full justify-between">
            <Link to={fullLink.to} onClick={onClose}>
              <span>{fullLink.label}</span>
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        </SheetFooter>}
      </>}
    </SheetContent>
  </Sheet>
}
