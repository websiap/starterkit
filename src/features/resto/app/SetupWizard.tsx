/** @jsxImportSource react */
import { useState, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Plus, Sparkles, Trash2 } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/ui/components/alert'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { request } from '@/ui/shared'
import type { Me } from '../contract'
import MoneyInput from './MoneyInput'
import { rememberOutlet } from './navState'
import { SAMPLE_MENU } from './OutletMenu'

// The first-run wizard (SPEC "Onboarding and navigation", rev 2): business, outlet, menu, tables, then the cashier.
// Each step saves through the server at once and is safe to repeat, so where it stands is kept in localStorage only to
// pick the right step after a reload; the data itself is always the server's.

type Step = 'business' | 'outlet' | 'menu' | 'tables' | 'done'
type Progress = { companyId: number; outletId?: number; step: Step }
const KEY = 'resto.setup'
const STEPS: { step: Step; label: string }[] = [{ step: 'business', label: 'Usaha' }, { step: 'outlet', label: 'Outlet' }, { step: 'menu', label: 'Menu' }, { step: 'tables', label: 'Meja' }]

export function savedProgress(): Progress | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Progress | null } catch { return null }
}
const save = (p: Progress | null) => { try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY) } catch { /* private mode */ } }

/** "Warung Bu Sri" → "WBS"; one word → its first three letters. */
export function proposeCode(name: string) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
  const code = words.length > 1 ? words.map(w => w[0]).join('').slice(0, 4) : (words[0] ?? '').slice(0, 3)
  return code.length >= 2 ? code : 'OUT'
}

/** Where the wizard resumes: saved progress that still matches the account, or the first company it administers without an outlet. */
function resume(me: Me): Progress | null {
  const saved = savedProgress()
  const company = saved && me.companies.find(c => c.id === saved.companyId && c.admin)
  if (saved && company) return saved.outletId && !company.outlets.some(o => o.id === saved.outletId) ? { companyId: company.id, step: 'outlet' } : saved
  const empty = me.companies.find(c => c.admin && !c.outlets.length)
  return empty ? { companyId: empty.id, step: 'outlet' } : null
}

export default function SetupWizard({ me }: { me: Me }) {
  const [progress, setProgress] = useState<Progress | null>(() => resume(me))
  const step: Step = progress?.step ?? 'business'
  const go = (p: Progress | null) => { save(p); setProgress(p) }
  const index = STEPS.findIndex(s => s.step === step)
  return <div className="mx-auto max-w-2xl space-y-6">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight">Siapkan restoran</h1>
      <p className="text-sm text-muted-foreground">Empat langkah singkat, lalu langsung jualan. Semua bisa diubah lagi nanti.</p>
    </div>
    <ol className="flex flex-wrap gap-2 text-sm" aria-label="Langkah">
      {STEPS.map((s, i) => <li key={s.step} aria-current={s.step === step ? 'step' : undefined}
        className={`rounded-full border px-3 py-1 ${s.step === step ? 'border-primary bg-primary text-primary-foreground' : i < index || step === 'done' ? 'text-foreground' : 'text-muted-foreground'}`}>{i + 1}. {s.label}</li>)}
    </ol>
    {step === 'business' && <Business onDone={companyId => go({ companyId, step: 'outlet' })} />}
    {step === 'outlet' && progress && <Outlet companyId={progress.companyId} companyName={me.companies.find(c => c.id === progress.companyId)?.name ?? ''} onDone={outletId => go({ ...progress, outletId, step: 'menu' })} />}
    {step === 'menu' && progress?.outletId && <Menu outletId={progress.outletId} onDone={() => go({ ...progress, step: 'tables' })} />}
    {step === 'tables' && progress?.outletId && <Tables outletId={progress.outletId} onDone={() => go({ ...progress, step: 'done' })} />}
    {step === 'done' && progress?.outletId && <Done outletId={progress.outletId} onStart={() => save(null)} />}
  </div>
}

function StepCard({ title, description, onSubmit, children, submit, extra }: { title: string; description: string; onSubmit: () => Promise<void>; children: ReactNode; submit: string; extra?: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function handle(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try { await onSubmit() } catch (e) { setError(e instanceof Error ? e.message : 'Gagal menyimpan.') } finally { setBusy(false) }
  }
  return <Card>
    <CardHeader><CardTitle>{title}</CardTitle><CardDescription>{description}</CardDescription></CardHeader>
    <CardContent>
      <form onSubmit={handle} className="grid gap-4">
        <fieldset disabled={busy} className="grid gap-4">{children}</fieldset>
        {error && <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert>}
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy}>{busy ? 'Menyimpan…' : submit}</Button>{extra}</div>
      </form>
    </CardContent>
  </Card>
}

function Business({ onDone }: { onDone: (companyId: number) => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  return <StepCard title="Nama usaha" description="Nama restoran atau warung Anda. Akun ini menjadi pemiliknya." submit="Lanjut"
    onSubmit={async () => {
      const { company } = await request<{ company: { id: number } }>('/api/resto/setup/company', 'POST', { name: name.trim() })
      await queryClient.invalidateQueries({ queryKey: ['/api/resto/me'] })
      onDone(company.id)
    }}>
    <div className="space-y-2"><Label htmlFor="wz-business">Nama usaha</Label><Input id="wz-business" required maxLength={100} value={name} onChange={e => setName(e.target.value)} placeholder="Warung Bu Sri" autoComplete="organization" autoFocus /></div>
  </StepCard>
}

function Outlet({ companyId, companyName, onDone }: { companyId: number; companyName: string; onDone: (outletId: number) => void }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('Pusat')
  const [code, setCode] = useState(() => proposeCode(companyName))
  return <StepCard title="Outlet pertama" description="Tempat berjualan. Dapur bernama “Dapur” dibuat otomatis." submit="Lanjut"
    onSubmit={async () => {
      const { outlet } = await request<{ outlet: { id: number } }>(`/api/resto/companies/${companyId}/outlets`, 'POST', { name: name.trim(), code })
      await queryClient.invalidateQueries({ queryKey: ['/api/resto/me'] })
      onDone(outlet.id)
    }}>
    <div className="grid gap-4 sm:grid-cols-[1fr_10rem]">
      <div className="space-y-2"><Label htmlFor="wz-outlet">Nama outlet</Label><Input id="wz-outlet" required maxLength={100} value={name} onChange={e => setName(e.target.value)} autoComplete="off" autoFocus /></div>
      <div className="space-y-2"><Label htmlFor="wz-code">Kode (di nomor nota)</Label><Input id="wz-code" required pattern="[A-Za-z0-9]{2,8}" title="2–8 huruf atau angka" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} autoComplete="off" /></div>
    </div>
  </StepCard>
}

type Row = { name: string; category: string; price: string; skipKitchen: boolean }
const blank = (): Row => ({ name: '', category: '', price: '', skipKitchen: false })

function Menu({ outletId, onDone }: { outletId: number; onDone: () => void }) {
  const [rows, setRows] = useState<Row[]>([blank(), blank(), blank()])
  const [seeding, setSeeding] = useState(false)
  const set = (i: number, patch: Partial<Row>) => setRows(old => old.map((r, j) => j === i ? { ...r, ...patch } : r))

  async function seedSample() {
    setSeeding(true)
    try {
      const { count } = await request<{ count: number }>(`/api/resto/outlets/${outletId}/quick-menu`, 'POST', { items: SAMPLE_MENU })
      toast.success(`${count} contoh menu ditambahkan.`)
      onDone()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal menambahkan contoh menu.')
    } finally {
      setSeeding(false)
    }
  }

  return <StepCard title="Menu" description="Isi beberapa menu dulu atau pakai contoh menu siap pakai. Centang “Langsung siap” untuk yang tidak perlu dimasak, seperti minuman kemasan." submit="Simpan menu"
    extra={<>
      <Button type="button" variant="outline" disabled={seeding} onClick={() => void seedSample()}><Sparkles />{seeding ? 'Menambahkan…' : `Isi ${SAMPLE_MENU.length} contoh menu`}</Button>
      <Button type="button" variant="ghost" disabled={seeding} onClick={onDone}>Lewati</Button>
    </>}
    onSubmit={async () => {
      const filled = rows.filter(r => r.name.trim())
      if (!filled.length) throw new Error('Isi minimal satu menu, pakai contoh menu, atau pilih Lewati.')
      const missing = filled.find(r => !r.price)
      if (missing) throw new Error(`Isi harga ${missing.name.trim()}.`)
      const items = filled.map(r => ({ name: r.name.trim(), category: r.category.trim() || null, price: Number(r.price), skipKitchen: r.skipKitchen }))
      await request(`/api/resto/outlets/${outletId}/quick-menu`, 'POST', { items })
      onDone()
    }}>
    <div className="hidden gap-2 text-xs font-medium text-muted-foreground sm:grid sm:grid-cols-[1fr_9rem_9rem_7rem_2.5rem]"><span>Nama</span><span>Kategori</span><span>Harga</span><span>Langsung siap</span><span /></div>
    <ul className="grid gap-3">{rows.map((r, i) => <li key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_9rem_9rem_7rem_2.5rem] sm:items-center">
      <Input aria-label={`Nama menu ${i + 1}`} className="col-span-2 sm:col-span-1" maxLength={100} value={r.name} onChange={e => set(i, { name: e.target.value })} placeholder={['Nasi goreng', 'Ayam bakar', 'Es teh'][i] ?? 'Nama menu'} autoComplete="off" />
      <Input aria-label={`Kategori menu ${i + 1}`} maxLength={50} value={r.category} onChange={e => set(i, { category: e.target.value })} placeholder={['Makanan', 'Makanan', 'Minuman'][i] ?? 'Kategori'} autoComplete="off" />
      <MoneyInput aria-label={`Harga menu ${i + 1}`} value={r.price} onValueChange={price => set(i, { price })} placeholder="0" />
      <span className="flex items-center gap-2"><Checkbox id={`wz-ready-${i}`} checked={r.skipKitchen} onCheckedChange={v => set(i, { skipKitchen: v === true })} /><Label htmlFor={`wz-ready-${i}`} className="sm:sr-only">Langsung siap<span className="sr-only"> untuk menu {i + 1}</span></Label></span>
      <Button type="button" variant="ghost" size="icon" aria-label={`Hapus baris ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(old => old.filter((_, j) => j !== i))}><Trash2 /></Button>
    </li>)}</ul>
    <div><Button type="button" variant="outline" size="sm" onClick={() => setRows(old => [...old, blank()])}><Plus />Tambah baris</Button></div>
  </StepCard>
}

function Tables({ outletId, onDone }: { outletId: number; onDone: () => void }) {
  const [count, setCount] = useState('4')
  return <StepCard title="Meja" description="Meja diberi nomor 1 sampai jumlah yang diisi. Lewati bila hanya melayani bawa pulang." submit="Buat meja"
    extra={<Button type="button" variant="ghost" onClick={onDone}>Lewati, bawa pulang saja</Button>}
    onSubmit={async () => { await request(`/api/resto/outlets/${outletId}/tables/bulk`, 'POST', { count: Number(count) }); onDone() }}>
    <div className="max-w-40 space-y-2"><Label htmlFor="wz-tables">Jumlah meja</Label><Input id="wz-tables" required inputMode="numeric" value={count} onChange={e => setCount(e.target.value.replace(/\D/g, '').slice(0, 3))} autoComplete="off" autoFocus /></div>
  </StepCard>
}

function Done({ outletId, onStart }: { outletId: number; onStart: () => void }) {
  const navigate = useNavigate()
  return <Card>
    <CardHeader><CardTitle>Siap jualan</CardTitle><CardDescription>Buka kasir, buka shift dengan uang modal, lalu catat pesanan pertama. Staf, teks struk, dan menu lain bisa diatur dari daftar di beranda outlet.</CardDescription></CardHeader>
    <CardContent><Button size="lg" onClick={() => { onStart(); rememberOutlet(outletId); navigate(`/app/resto/o/${outletId}/cashier`) }}>Mulai jualan</Button></CardContent>
  </Card>
}
