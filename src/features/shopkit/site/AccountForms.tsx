/** @jsxImportSource react */
// The storefront customer area (`/akun/*`): Masuk, Daftar, Lupa Password, the reset link's form, and Akun Saya
// (profile, saved addresses, password, orders).
import { useState, type ReactNode } from 'react'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { cn } from '@/ui/utils'
import { PASSWORD_MIN, safeNextPath, type Account } from '../customer'
import { rupiah } from '../format'
import { BUYER_PAYMENT_LABELS, PAYMENT_STATUS_LABELS, type PaymentStatus } from '../order'
import type { District } from '../region-data'
import { DistrictSearch } from './DistrictSearch'

type Answer = { ok?: true; error?: string; errors?: Record<string, string> }
async function send(url: string, body: unknown, method = 'POST'): Promise<Answer> {
  try {
    const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return await response.json().catch(() => ({ error: 'Terjadi kesalahan. Coba lagi.' })) as Answer
  } catch { return { error: 'Gagal terhubung. Periksa koneksi.' } }
}

function F({ id, label, error, hint, children, className }: { id: string; label: string; error?: string; hint?: string; children: ReactNode; className?: string }) {
  return <div className={cn('space-y-1.5', className)}><Label htmlFor={id}>{label}</Label>{children}
    {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}
const Card = ({ children, onSubmit }: { children: ReactNode; onSubmit: () => void }) =>
  <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={(e) => { e.preventDefault(); onSubmit() }}>{children}</form>
const Submit = ({ busy, children }: { busy: boolean; children: ReactNode }) =>
  <Button type="submit" size="lg" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{children}</Button>
const Alert = ({ text }: { text: string }) => text ? <p className="text-sm text-destructive" role="alert">{text}</p> : null
const BUYER_KEY = 'shopkit.buyer'
const SIGNED_IN_KEY = 'shopkit.signedIn'
const clearBuyerStorage = () => {
  try { localStorage.removeItem(BUYER_KEY); localStorage.removeItem(SIGNED_IN_KEY) } catch { /* ignore */ }
}
const markSignedIn = () => {
  try { localStorage.setItem(SIGNED_IN_KEY, '1') } catch { /* ignore */ }
}
/** Where to go after signing in: a same-site path from `?next=`, else the account page. */
const nextPath = () => safeNextPath(new URLSearchParams(location.search).get('next'), location.origin, '/akun')

export function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setError('')
    const answer = await send('/api/shopkit/account/login', { email, password })
    if (answer.ok) { markSignedIn(); location.href = nextPath(); return }
    setError(answer.error ?? 'Gagal masuk.'); setBusy(false)
  }
  return <Card onSubmit={() => void submit()}>
    <F id="email" label="Email"><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></F>
    <F id="password" label="Password"><Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></F>
    <Alert text={error} />
    <Submit busy={busy}>Masuk</Submit>
    <p className="flex justify-between text-sm"><a className="text-primary hover:underline" href="/akun/lupa-password">Lupa password?</a>
      <a className="text-primary hover:underline" href={`/akun/daftar${location.search}`}>Daftar akun baru</a></p>
  </Card>
}

export function SignupForm() {
  const [form, setForm] = useState({ name: '', email: '', password: '', newsletter: false })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setError(''); setErrors({})
    const answer = await send('/api/shopkit/account/signup', form)
    if (answer.ok) { markSignedIn(); location.href = nextPath(); return }
    setErrors(answer.errors ?? {}); setError(answer.error ?? ''); setBusy(false)
  }
  return <Card onSubmit={() => void submit()}>
    <F id="name" label="Nama" error={errors.name}><Input id="name" autoComplete="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></F>
    <F id="email" label="Email" error={errors.email}><Input id="email" type="email" autoComplete="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></F>
    <F id="password" label="Password" error={errors.password} hint={`Minimal ${PASSWORD_MIN} karakter.`}>
      <Input id="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></F>
    <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.newsletter} onCheckedChange={(v) => setForm({ ...form, newsletter: v === true })} />Kirimi saya kabar promo dan produk baru</label>
    <Alert text={error} />
    {errors.email?.includes('Lupa Password') && <a className="block text-sm text-primary hover:underline" href="/akun/lupa-password">Buat password lewat Lupa Password</a>}
    <Submit busy={busy}>Daftar</Submit>
    <p className="text-center text-sm">Sudah punya akun? <a className="text-primary hover:underline" href={`/akun/masuk${location.search}`}>Masuk</a></p>
  </Card>
}

export function ForgotForm() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setError('')
    const answer = await send('/api/shopkit/account/forgot', { email })
    if (answer.ok) setSent(true); else setError(answer.error ?? 'Gagal mengirim.')
    setBusy(false)
  }
  if (sent) return <div className="space-y-2 rounded-xl border bg-card p-5 text-sm">
    <p className="font-medium">Periksa email kamu</p>
    <p className="text-muted-foreground">Jika {email} terdaftar di toko ini, kami sudah mengirim tautan untuk membuat password baru. Tautan berlaku 60 menit.</p>
  </div>
  return <Card onSubmit={() => void submit()}>
    <F id="email" label="Email" hint="Email yang dipakai saat mendaftar atau berbelanja."><Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></F>
    <Alert text={error} />
    <Submit busy={busy}>Kirim Tautan</Submit>
    <p className="text-center text-sm"><a className="text-primary hover:underline" href="/akun/masuk">Kembali ke Masuk</a></p>
  </Card>
}

export function ResetForm() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setError('')
    const answer = await send('/api/shopkit/account/reset', { token: new URLSearchParams(location.search).get('token') ?? '', password })
    if (answer.ok) { location.href = '/akun'; return }
    setError(answer.errors?.password ?? answer.error ?? 'Gagal menyimpan password.'); setBusy(false)
  }
  return <Card onSubmit={() => void submit()}>
    <F id="password" label="Password baru" hint={`Minimal ${PASSWORD_MIN} karakter.`}>
      <Input id="password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={password} onChange={(e) => setPassword(e.target.value)} /></F>
    <Alert text={error} />
    {error.includes('Minta tautan baru') && <a className="block text-sm text-primary hover:underline" href="/akun/lupa-password">Minta tautan baru</a>}
    <Submit busy={busy}>Simpan Password</Submit>
  </Card>
}

type Address = { key: string; id: number | null; name: string; phone: string; district: District | null; address: string; postalCode: string }
let keys = 0
const date = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })

export function AccountPage({ account }: { account: Account }) {
  const [form, setForm] = useState({ firstName: account.firstName, lastName: account.lastName, phone: account.phone, newsletter: account.newsletter })
  const [addresses, setAddresses] = useState<Address[]>(() => account.addresses.map((a) => ({ key: `a${++keys}`, id: a.id, name: a.name, phone: a.phone,
    district: { code: a.district, name: a.region.split(',')[0] ?? '', label: a.region, postalCodes: [] }, address: a.address, postalCode: a.postalCode })))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const setAddress = (key: string, patch: Partial<Address>) => setAddresses((list) => list.map((a) => a.key === key ? { ...a, ...patch } : a))

  async function save() {
    setBusy(true); setErrors({})
    const answer = await send('/api/shopkit/account', { ...form, addresses: addresses.map((a) => ({ id: a.id, name: a.name, phone: a.phone, district: a.district?.code ?? '', address: a.address, postalCode: a.postalCode })) }, 'PUT')
    if (answer.ok) toast.success('Profil disimpan.')
    else { setErrors(answer.errors ?? {}); toast.error(answer.error ?? 'Periksa isian yang ditandai.') }
    setBusy(false)
  }
  async function logout() { await send('/api/shopkit/account/logout', {}); clearBuyerStorage(); location.href = '/' }

  return <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
    {account.asStaff && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 lg:col-span-2">
      Kamu masuk sebagai pelanggan ini lewat <strong>Login Sebagai Pelanggan</strong> (berlaku 2 jam). Tekan Keluar setelah selesai.</p>}
    <div className="space-y-6">
      <section className="space-y-3 rounded-xl border bg-card p-5">
        <h2 className="font-semibold">Pesanan Saya</h2>
        {account.orders.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada pesanan. <a className="text-primary hover:underline" href="/produk">Mulai belanja</a></p>
          : <ul className="divide-y text-sm">{account.orders.map((o) => <li key={o.number}><a href={o.url} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:text-primary">
            <span><span className="font-medium">#{o.number}</span><span className="block text-xs text-muted-foreground">{date.format(new Date(o.created_at))}</span></span>
            <span className="text-right"><span className="tabular-nums">{o.total === null ? 'Menunggu ongkir' : rupiah(o.total)}</span>
              <span className="block text-xs text-muted-foreground">{BUYER_PAYMENT_LABELS[o.payment_status as PaymentStatus] ?? PAYMENT_STATUS_LABELS[o.payment_status as PaymentStatus]}</span></span>
          </a></li>)}</ul>}
      </section>
      <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <h2 className="font-semibold">Profil &amp; Alamat</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <F id="first" label="Nama depan" error={errors.firstName}><Input id="first" autoComplete="given-name" value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} /></F>
          <F id="last" label="Nama belakang" error={errors.lastName}><Input id="last" autoComplete="family-name" value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} /></F>
          <F id="email" label="Email" hint="Untuk mengganti email, hubungi toko."><Input id="email" value={account.email} disabled /></F>
          <F id="phone" label="Telepon (WhatsApp)" error={errors.phone}><Input id="phone" type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></F>
        </div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.newsletter} onCheckedChange={(v) => setForm({ ...form, newsletter: v === true })} />Kirimi saya kabar promo dan produk baru</label>
        <div className="space-y-3">
          <p className="text-sm font-medium">Alamat tersimpan</p>
          {addresses.map((a, i) => <div key={a.key} className="space-y-3 rounded-lg border p-3">
            <div className="flex items-center justify-between"><p className="text-sm text-muted-foreground">Alamat {i + 1}</p>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus alamat ${i + 1}`} onClick={() => setAddresses((list) => list.filter((x) => x.key !== a.key))}><Trash2 /></Button></div>
            <div className="grid gap-3 sm:grid-cols-2">
              <F id={`${a.key}-name`} label="Nama penerima"><Input id={`${a.key}-name`} value={a.name} onChange={(e) => setAddress(a.key, { name: e.target.value })} /></F>
              <F id={`${a.key}-phone`} label="Telepon penerima"><Input id={`${a.key}-phone`} type="tel" value={a.phone} onChange={(e) => setAddress(a.key, { phone: e.target.value })} /></F>
              <F id={`${a.key}-district`} label="Kecamatan" className="sm:col-span-2"><DistrictSearch id={`${a.key}-district`} value={a.district} onChange={(district) => setAddress(a.key, { district })} /></F>
              <F id={`${a.key}-address`} label="Alamat"><Input id={`${a.key}-address`} placeholder="Jalan, nomor rumah, RT/RW" value={a.address} onChange={(e) => setAddress(a.key, { address: e.target.value })} /></F>
              <F id={`${a.key}-postal`} label="Kode pos"><Input id={`${a.key}-postal`} inputMode="numeric" maxLength={5} value={a.postalCode} onChange={(e) => setAddress(a.key, { postalCode: e.target.value.replace(/\D/g, '') })} /></F>
            </div>
          </div>)}
          <Alert text={errors.addresses ?? ''} />
          <Button type="button" variant="outline" size="sm" disabled={addresses.length >= 10} onClick={() => setAddresses((list) => [...list,
            { key: `a${++keys}`, id: null, name: `${form.firstName} ${form.lastName}`.trim(), phone: form.phone, district: null, address: '', postalCode: '' }])}><Plus />Tambah alamat</Button>
        </div>
        <Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Simpan</Button>
      </form>
    </div>
    <aside className="space-y-6">
      <PasswordForm />
      <Button variant="outline" className="w-full" onClick={() => void logout()}>Keluar</Button>
    </aside>
  </div>
}

function PasswordForm() {
  const [form, setForm] = useState({ current: '', password: '' })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true); setErrors({})
    const answer = await send('/api/shopkit/account/password', form)
    if (answer.ok) { toast.success('Password diganti. Perangkat lain perlu masuk lagi.'); setForm({ current: '', password: '' }) }
    else { setErrors(answer.errors ?? {}); if (answer.error) toast.error(answer.error) }
    setBusy(false)
  }
  return <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={(e) => { e.preventDefault(); void submit() }}>
    <h2 className="font-semibold">Ubah Password</h2>
    <F id="current" label="Password sekarang" error={errors.current}><Input id="current" type="password" autoComplete="current-password" required value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} /></F>
    <F id="new" label="Password baru" error={errors.password} hint={`Minimal ${PASSWORD_MIN} karakter.`}><Input id="new" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></F>
    <Button type="submit" variant="secondary" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Ganti Password</Button>
  </form>
}
