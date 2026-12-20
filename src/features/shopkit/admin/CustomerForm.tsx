/** @jsxImportSource react */
// Pelanggan > Tambah / Edit (`/admin/customer/new`, `/admin/customer/:code/edit`).
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Customer, CustomerAddressInput, CustomerInput, ResellerGroup } from '@/features/shopkit/customer'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { DistrictPicker } from './DistrictPicker'
import { TagsInput } from './TagsInput'

type Address = CustomerAddressInput & { key: string; postalCodes: string[] }

export default function CustomerFormPage() {
  const { code } = useParams()
  const { data, error } = useQuery<Customer>({ queryKey: [`/api/admin/shopkit/customers/${code}`], enabled: !!code, gcTime: 0, refetchOnWindowFocus: false })
  if (!code) return <CustomerForm />
  if (error) return <div className="space-y-6"><PageHeader title="Edit Pelanggan" back={{ to: '/admin/customer', label: 'Pelanggan' }} /><EmptyState title="Pelanggan tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <CustomerForm customer={data} />
}

let keys = 0
const newAddress = (): Address => ({ key: `a${++keys}`, id: null, name: '', phone: '', district: '', address: '', postalCode: '', postalCodes: [] })

function CustomerForm({ customer }: { customer?: Customer }) {
  const navigate = useNavigate()
  const back = customer ? { to: `/admin/customer/${customer.code}/detail`, label: `${customer.firstName} ${customer.lastName}`.trim() } : { to: '/admin/customer', label: 'Pelanggan' }
  const [form, setForm] = useState<Omit<CustomerInput, 'addresses'>>({
    firstName: customer?.firstName ?? '', lastName: customer?.lastName ?? '', email: customer?.email ?? '', phone: customer?.phone ?? '',
    newsletter: customer?.newsletter ?? false, type: customer?.type ?? 'manual', tags: customer?.tags ?? [], notes: customer?.notes ?? '', resellerGroupId: customer?.resellerGroup?.id ?? null,
  })
  const [addresses, setAddresses] = useState<Address[]>(() => (customer?.addresses ?? []).map((a) => ({ key: `a${++keys}`, id: a.id, name: a.name, phone: a.phone, district: a.district, address: a.address, postalCode: a.postalCode, postalCodes: [] })))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const { data: groups = [] } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }
  const setAddress = (key: string, patch: Partial<Address>) => { setAddresses((list) => list.map((a) => a.key === key ? { ...a, ...patch } : a)); setErrors(({ addresses: _, ...rest }) => rest) }

  async function save() {
    setBusy(true); setErrors({})
    const body: CustomerInput = { ...form, addresses: addresses.map(({ key: _k, postalCodes: _p, ...a }) => a) }
    try {
      const saved = await request<Customer>(customer ? `/api/admin/shopkit/customers/${customer.code}` : '/api/admin/shopkit/customers', customer ? 'PUT' : 'POST', body)
      toast.success(customer ? 'Pelanggan disimpan.' : 'Pelanggan ditambahkan.')
      await navigate(`/admin/customer/${saved.code}/detail`)
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') }
      else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan pelanggan.')
    } finally { setBusy(false) }
  }

  const login = customer?.type === 'login'
  return <div className="space-y-6">
    <PageHeader title={customer ? 'Edit Pelanggan' : 'Tambah Pelanggan'} back={back} />
    <div className="max-w-4xl space-y-6">
    <Card title="Data Pelanggan">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="first" label="Nama Depan" error={errors.firstName}><Input id="first" value={form.firstName} onChange={(e) => set('firstName', e.target.value)} /></Field>
        <Field id="last" label="Nama Belakang" error={errors.lastName}><Input id="last" value={form.lastName} onChange={(e) => set('lastName', e.target.value)} /></Field>
        <Field id="email" label="Email" error={errors.email} hint={login ? 'Dipakai pelanggan untuk masuk.' : 'Boleh kosong.'}><Input id="email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
        <Field id="phone" label="Telepon" error={errors.phone}><Input id="phone" inputMode="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><Switch checked={form.newsletter} onCheckedChange={(v) => set('newsletter', v)} />Berlangganan Newsletter</label>
      <Field id="type" label="Tipe" hint={login ? 'Pelanggan ini punya password, jadi tetap Bisa Login.' : 'Bisa Login didapat saat pelanggan mendaftar atau staf mengatur password.'}>
        <select id="type" disabled={login} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-60" value={form.type} onChange={(e) => set('type', e.target.value as CustomerInput['type'])}>
          {login && <option value="login">Bisa Login</option>}
          <option value="manual">Manual</option><option value="guest">Tamu</option>
        </select></Field>
      <Field id="reseller" label="Grup Reseller" error={errors.resellerGroupId} hint={groups.length ? 'Anggota grup mendapat harga reseller saat masuk ke akunnya.' : 'Belum ada grup. Buat di menu Reseller.'}>
        <select id="reseller" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-60" value={form.resellerGroupId ?? ''}
          onChange={(e) => set('resellerGroupId', e.target.value ? Number(e.target.value) : null)}>
          <option value="">Bukan reseller</option>
          {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select></Field>
      <Field id="tags" label="Tags" error={errors.tags} hint="Pisahkan dengan koma."><TagsInput id="tags" placeholder="mis. grosir, langganan" value={form.tags} onChange={(tags) => set('tags', tags)} /></Field>
      <Field id="notes" label="Catatan" error={errors.notes} hint="Hanya terlihat oleh staf."><Textarea id="notes" rows={3} value={form.notes} onChange={(e) => set('notes', e.target.value)} /></Field>
    </Card>
    <Card title="Alamat">
      {addresses.map((a, i) => <div key={a.key} className="space-y-3 rounded-lg border p-3">
        <div className="flex items-center justify-between"><p className="text-sm font-medium">Alamat {i + 1}</p>
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus alamat ${i + 1}`} onClick={() => setAddresses((list) => list.filter((x) => x.key !== a.key))}><Trash2 /></Button></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field id={`${a.key}-name`} label="Nama penerima"><Input id={`${a.key}-name`} value={a.name} onChange={(e) => setAddress(a.key, { name: e.target.value })} /></Field>
          <Field id={`${a.key}-phone`} label="Telepon penerima"><Input id={`${a.key}-phone`} value={a.phone} onChange={(e) => setAddress(a.key, { phone: e.target.value })} /></Field>
          <Field id={`${a.key}-district`} label="Kecamatan"><DistrictPicker id={`${a.key}-district`} value={a.district} onChange={(d) => setAddress(a.key, { district: d?.code ?? '', postalCodes: d?.postalCodes ?? [] })} /></Field>
          <Field id={`${a.key}-postal`} label="Kode pos"><Input id={`${a.key}-postal`} list={`${a.key}-postals`} inputMode="numeric" maxLength={5} value={a.postalCode} onChange={(e) => setAddress(a.key, { postalCode: e.target.value.replace(/\D/g, '') })} />
            <datalist id={`${a.key}-postals`}>{a.postalCodes.map((p) => <option key={p} value={p} />)}</datalist></Field>
        </div>
        <Field id={`${a.key}-address`} label="Alamat"><Input id={`${a.key}-address`} placeholder="Jalan, nomor rumah, RT/RW" value={a.address} onChange={(e) => setAddress(a.key, { address: e.target.value })} /></Field>
      </div>)}
      {errors.addresses && <p className="text-sm text-destructive" role="alert">{errors.addresses}</p>}
      <Button type="button" variant="outline" size="sm" disabled={addresses.length >= 10}
        onClick={() => setAddresses((list) => [...list, { ...newAddress(), name: `${form.firstName} ${form.lastName}`.trim(), phone: form.phone }])}><Plus />Tambah Alamat</Button>
    </Card>
    <div className="flex gap-2">
      <Button disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Simpan</Button>
      <Button variant="ghost" onClick={() => void navigate(back.to)}>Batal</Button>
    </div>
    </div>
  </div>
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-4 rounded-xl border bg-card p-4"><h2 className="font-medium">{title}</h2>{children}</section>
}
function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}
    {error ? <p className="text-sm text-destructive">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}
