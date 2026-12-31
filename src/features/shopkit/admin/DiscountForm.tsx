/** @jsxImportSource react */
// Diskon > Tambah / Edit (`/admin/discount/new`, `/admin/discount/edit/I-xxxxx`): Jenis Diskon, Batasi dengan Kondisi,
// Jadwal, and Batas Penggunaan. A code makes it a kupon; without one it applies by itself when its conditions hold.
import { isPaymentMethod, PAYMENT_METHOD_LABELS, PAYMENT_METHODS } from '../payment'
import { affiliateOpen, allowed } from '../access-client'
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import type { CatalogSummary } from '@/features/shopkit/catalog'
import type { Category, Product, ProductSummary } from '@/features/shopkit/contract'
import type { CustomerSummary, ResellerGroup } from '@/features/shopkit/customer'
import type { DiscountDetail, DiscountInput } from '@/features/shopkit/discount-form'
import { DISCOUNT_TYPE_LABELS, type DiscountType } from '@/features/shopkit/discounts'
import { Button } from '@/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/card'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { FormPage } from '@/ui/FormPage'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { cn } from '@/ui/utils'
import { Field, Select, Side } from './fields'
import { NumberInput } from './NumberInput'
import { TagsInput } from './TagsInput'

const API = '/api/admin/shopkit/discounts'
/** `code`: the product code, for the free product. */
export type Chip = { id: number; name: string; code?: string }
type Form = Omit<DiscountInput, 'customerIds' | 'productIds'> & { customers: Chip[]; products: Chip[]; freeName: string | null }

const TYPE_HINTS: Record<DiscountType, string> = {
  amount: 'Potongan rupiah dari total produk.',
  percent: 'Persen dari total produk, bisa dibatasi maksimalnya.',
  per_item: 'Potongan rupiah untuk setiap barang.',
  free_product: 'Pembeli mendapat produk tambahan seharga Rp0.',
  free_shipping: 'Ongkos kirim ditanggung toko, bisa dibatasi maksimalnya.',
  shipping_amount: 'Potongan rupiah dari ongkos kirim.',
  shipping_percent: 'Persen dari ongkos kirim, bisa dibatasi maksimalnya.',
}
const PERCENT: DiscountType[] = ['percent', 'shipping_percent']
const NO_VALUE: DiscountType[] = ['free_product', 'free_shipping']
const WITH_MAX: DiscountType[] = ['percent', 'free_shipping', 'shipping_percent']

const empty: Form = {
  name: '', type: 'amount', value: 0, maxAmount: null, freeProduct: null, minTotal: null, minQty: null, payment: null, customers: [], groupIds: [],
  products: [], catalogIds: [], categoryIds: [], startsAt: null, endsAt: null, code: '', maxUses: null, maxPerCustomer: null, stackable: true, active: true, affiliate: false,
  tags: [], notes: '', freeName: null,
}
const formOf = (d: DiscountDetail): Form => ({
  name: d.name, type: d.type, value: d.value, maxAmount: d.maxAmount, freeProduct: d.freeProduct, minTotal: d.minTotal, minQty: d.minQty, payment: d.payment,
  customers: d.labels.customers, groupIds: d.groupIds, products: d.labels.products, catalogIds: d.catalogIds, categoryIds: d.categoryIds, startsAt: d.startsAt,
  endsAt: d.endsAt, code: d.code, maxUses: d.maxUses, maxPerCustomer: d.maxPerCustomer, stackable: d.stackable, active: d.active, affiliate: !!d.affiliate, tags: d.tags, notes: d.notes,
  freeName: d.labels.freeProduct,
})
const inputOf = ({ customers, products, freeName: _, ...f }: Form): DiscountInput => ({
  ...f, customerIds: customers.map((c) => c.id), productIds: products.map((p) => p.id),
  value: NO_VALUE.includes(f.type) ? 0 : f.value, maxAmount: WITH_MAX.includes(f.type) ? f.maxAmount : null, freeProduct: f.type === 'free_product' ? f.freeProduct : null,
})
// datetime-local works in the browser's time zone.
export const toLocal = (ms: number | null) => (ms === null ? '' : new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16))
export const fromLocal = (value: string) => (value ? new Date(value).getTime() : null)

export default function DiscountFormPage() {
  const { id } = useParams()
  const { data, error } = useQuery<DiscountDetail>({ queryKey: [`${API}/${id}`], enabled: !!id, gcTime: 0, refetchOnWindowFocus: false })
  if (!id) return <DiscountForm />
  if (error) return <div className="space-y-6"><PageHeader title="Edit Diskon" back={{ to: '/admin/discount', label: 'Diskon' }} /><EmptyState title="Diskon tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <DiscountForm discount={data} />
}

function DiscountForm({ discount }: { discount?: DiscountDetail }) {
  const initial = discount ? formOf(discount) : empty
  const [form, setForm] = useState<Form>(initial)
  const [baseline, setBaseline] = useState(initial)
  const [saved, setSaved] = useState(discount)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const navigate = useNavigate()
  const dirty = JSON.stringify(inputOf(form)) !== JSON.stringify(inputOf(baseline))
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }
  const { data: groups = [] } = useQuery<ResellerGroup[]>({ queryKey: ['/api/admin/shopkit/resellers'] })
  const { data: catalogs = [] } = useQuery<CatalogSummary[]>({ queryKey: ['/api/admin/shopkit/catalogs'] })
  const { data: categories = [] } = useQuery<Category[]>({ queryKey: ['/api/admin/shopkit/categories'] })

  async function save(_action: string, leave: (go: () => void) => void) {
    setBusy(true); setErrors({})
    try {
      const result = await request<DiscountDetail>(saved ? `${API}/${saved.publicId}` : API, saved ? 'PUT' : 'POST', inputOf(form))
      toast.success(saved ? 'Diskon tersimpan.' : 'Diskon ditambahkan.')
      const next = formOf(result)
      setForm(next); setBaseline(next); setSaved(result)
      if (!saved) leave(() => void navigate(`/admin/discount/edit/${result.publicId}`, { replace: true }))
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') } else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan diskon.')
    } finally { setBusy(false) }
  }

  const percent = PERCENT.includes(form.type)
  const toggle = (key: 'groupIds' | 'catalogIds' | 'categoryIds', id: number, on: boolean) => set(key, on ? [...form[key], id] : form[key].filter((x) => x !== id))
  return <FormPage title={saved ? saved.name : 'Tambah Diskon'} back={{ to: '/admin/discount', label: 'Diskon' }} dirty={dirty} busy={busy}
    status={saved && <span className="text-xs text-muted-foreground">Dipakai {saved.uses} kali</span>}
    actions={allowed('discount.edit') ? [{ id: 'save', label: 'Simpan', primary: true }] : []} onAction={(action, leave) => void save(action, leave)}>
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <Section title="Informasi">
          <Field id="name" label="Nama diskon" error={errors.name} hint="Tampil ke pembeli di checkout dan invoice.">
            <Input id="name" maxLength={80} value={form.name} aria-invalid={!!errors.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field id="code" label="Kode kupon" error={errors.code} hint="Kosongkan agar diskon berlaku otomatis tanpa kode.">
            <Input id="code" maxLength={30} className="font-mono uppercase" value={form.code} aria-invalid={!!errors.code} onChange={(e) => {
              const code = e.target.value.toUpperCase().replace(/\s/g, '')
              setForm((f) => ({ ...f, code, affiliate: code ? f.affiliate : false }))
              setErrors(({ code: _, ...rest }) => rest)
            }} />
          </Field>
          {(affiliateOpen() || form.affiliate) && <label className="flex items-start gap-2.5 text-sm">
            <Checkbox className="mt-0.5" checked={!!form.affiliate} disabled={!form.code.trim()} onCheckedChange={(v) => set('affiliate', v === true)} />
            <span><span className="block font-medium">Afiliasi</span>
              <span className="block text-xs text-muted-foreground">Pembeli mengetik kode kupon + pemisah + kode afiliasi (mis. HEMAT-RINA2027). Tidak tampil di daftar kupon checkout.</span></span>
          </label>}
        </Section>

        <Section title="Jenis Diskon">
          <div role="radiogroup" aria-label="Jenis diskon" className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(DISCOUNT_TYPE_LABELS) as DiscountType[]).map((t) => <button key={t} type="button" role="radio" aria-checked={form.type === t} onClick={() => set('type', t)}
              className={cn('rounded-md border p-3 text-left hover:bg-muted', form.type === t && 'border-primary ring-1 ring-primary')}>
              <span className="block text-sm font-medium">{DISCOUNT_TYPE_LABELS[t]}</span>
              <span className="block text-xs text-muted-foreground">{TYPE_HINTS[t]}</span>
            </button>)}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {!NO_VALUE.includes(form.type) && <Field id="value" label={percent ? 'Persen (%)' : 'Nilai potongan (Rp)'} error={errors.value}>
              <NumberInput id="value" value={form.value || null} aria-invalid={!!errors.value} onChange={(v) => set('value', v ?? 0)} />
            </Field>}
            {WITH_MAX.includes(form.type) && <Field id="maxAmount" label="Maksimal potongan (Rp)" error={errors.maxAmount} hint="Kosongkan bila tanpa batas.">
              <NumberInput id="maxAmount" value={form.maxAmount} onChange={(v) => set('maxAmount', v)} />
            </Field>}
          </div>
          {form.type === 'free_product' && <FreeProduct form={form} setForm={setForm} error={errors.freeProduct} />}
        </Section>

        <Section title="Batasi dengan Kondisi" description="Semua syarat yang diisi harus terpenuhi. Kosongkan bila tidak dibatasi.">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field id="minTotal" label="Total pembelian minimal (Rp)" error={errors.minTotal}><NumberInput id="minTotal" value={form.minTotal} onChange={(v) => set('minTotal', v)} /></Field>
            <Field id="minQty" label="Kuantitas minimal" error={errors.minQty}><NumberInput id="minQty" value={form.minQty} onChange={(v) => set('minQty', v)} /></Field>
            <Field id="payment" label="Metode pembayaran">
              <Select id="payment" value={form.payment ?? ''} onChange={(v) => set('payment', isPaymentMethod(v) ? v : null)}
                options={[{ value: '', label: 'Semua metode' }, ...PAYMENT_METHODS.map((value) => ({ value, label: PAYMENT_METHOD_LABELS[value] }))]} />
            </Field>
          </div>
          <Group label="Pelanggan terpilih" hint="Hanya pelanggan atau grup reseller ini yang mendapat diskon.">
            <Chooser label="pelanggan" picked={form.customers} onChange={(customers) => set('customers', customers)}
              search={async (q) => (await request<ListPage<CustomerSummary>>(`/api/admin/shopkit/customers?size=8&q=${encodeURIComponent(q)}`)).items
                .map((c) => ({ id: c.id, name: [c.name, c.email].filter(Boolean).join(' · ') }))} />
            {groups.length > 0 && <Checks label="Grup reseller" items={groups} picked={form.groupIds} onToggle={(id, on) => toggle('groupIds', id, on)} />}
          </Group>
          <Group label="Produk terpilih" hint="Diskon produk dihitung dari produk ini saja; total dan kuantitas minimal juga.">
            <Chooser label="produk" picked={form.products} onChange={(products) => set('products', products)}
              search={async (q) => (await request<ListPage<ProductSummary>>(`/api/admin/shopkit/products?size=8&q=${encodeURIComponent(q)}`)).items.map((p) => ({ id: p.id, name: p.name }))} />
            {catalogs.length > 0 && <Checks label="Katalog" items={catalogs} picked={form.catalogIds} onToggle={(id, on) => toggle('catalogIds', id, on)} />}
            {categories.length > 0 && <Checks label="Kategori" items={categories} picked={form.categoryIds} onToggle={(id, on) => toggle('categoryIds', id, on)} />}
          </Group>
        </Section>

        <Section title="Jadwal" description="Kosongkan bila berlaku kapan saja.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="startsAt" label="Mulai"><Input id="startsAt" type="datetime-local" value={toLocal(form.startsAt)} onChange={(e) => set('startsAt', fromLocal(e.target.value))} /></Field>
            <Field id="endsAt" label="Selesai" error={errors.endsAt}><Input id="endsAt" type="datetime-local" value={toLocal(form.endsAt)} aria-invalid={!!errors.endsAt} onChange={(e) => set('endsAt', fromLocal(e.target.value))} /></Field>
          </div>
        </Section>

        <Section title="Batas Penggunaan" description="Pesanan yang dibatalkan, expired, atau ditolak tidak dihitung.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="maxUses" label="Penggunaan maksimal" error={errors.maxUses} hint="Untuk semua pembeli."><NumberInput id="maxUses" value={form.maxUses} onChange={(v) => set('maxUses', v)} /></Field>
            <Field id="maxPerCustomer" label="Maksimal per pelanggan" error={errors.maxPerCustomer} hint="Dihitung dari akun, atau email untuk tamu.">
              <NumberInput id="maxPerCustomer" value={form.maxPerCustomer} onChange={(v) => set('maxPerCustomer', v)} />
            </Field>
          </div>
          <label className="flex items-start gap-3 text-sm"><Switch className="mt-0.5" checked={form.stackable} onCheckedChange={(v) => set('stackable', v)} />
            <span><span className="block font-medium">Bisa digabung dengan diskon lain</span>
              <span className="block text-xs text-muted-foreground">Bila mati, diskon ini berlaku sendiri; pembeli mendapat pilihan yang paling menguntungkan.</span></span></label>
        </Section>
      </div>
      <div className="space-y-4 lg:sticky lg:top-20 lg:self-start">
        <Side title="Status">
          <label className="flex items-center gap-2 text-sm"><Switch checked={form.active} onCheckedChange={(v) => set('active', v)} />{form.active ? 'Aktif' : 'Nonaktif'}</label>
        </Side>
        <Side title="Tag"><TagsInput id="tags" value={form.tags} onChange={(tags) => set('tags', tags)} />{errors.tags && <p className="text-xs text-destructive">{errors.tags}</p>}</Side>
        <Side title="Catatan">
          <Textarea aria-label="Catatan" rows={4} maxLength={1000} placeholder="Hanya terlihat oleh staf." value={form.notes} onChange={(e) => set('notes', e.target.value)} />
        </Side>
      </div>
    </div>
  </FormPage>
}

export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <Card><CardHeader><CardTitle>{title}</CardTitle>{description && <CardDescription>{description}</CardDescription>}</CardHeader>
    <CardContent className="space-y-4">{children}</CardContent></Card>
}

function Group({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return <div className="space-y-3 rounded-md border p-3">
    <div><p className="text-sm font-medium">{label}</p><p className="text-xs text-muted-foreground">{hint}</p></div>
    {children}
  </div>
}

function Checks({ label, items, picked, onToggle }: { label: string; items: { id: number; name: string }[]; picked: number[]; onToggle: (id: number, on: boolean) => void }) {
  return <fieldset className="space-y-1.5"><legend className="text-xs text-muted-foreground">{label}</legend>
    <div className="flex flex-wrap gap-x-4 gap-y-1.5">{items.map((item) => <label key={item.id} className="flex items-center gap-2 text-sm">
      <Checkbox checked={picked.includes(item.id)} onCheckedChange={(v) => onToggle(item.id, v === true)} />{item.name}</label>)}</div>
  </fieldset>
}

/** A search box that adds records as chips. */
export function Chooser({ label, picked, onChange, search }: { label: string; picked: Chip[]; onChange: (chips: Chip[]) => void; search: (q: string) => Promise<Chip[]> }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const { data } = useQuery({ queryKey: ['discount-chooser', label, term], queryFn: () => search(term), enabled: term !== '' })
  return <div className="space-y-2">
    {picked.length > 0 && <ul className="flex flex-wrap gap-1.5">{picked.map((c) => <li key={c.id} className="flex items-center gap-1 rounded-full border bg-muted px-2.5 py-0.5 text-xs">
      {c.name}<button type="button" aria-label={`Keluarkan ${c.name}`} className="text-muted-foreground hover:text-foreground" onClick={() => onChange(picked.filter((x) => x.id !== c.id))}><X className="size-3" /></button>
    </li>)}</ul>}
    <div className="relative">
      <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input aria-label={`Cari ${label}`} placeholder={`Cari ${label}…`} className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
    </div>
    {term && data && <ul className="divide-y rounded-md border">
      {data.length === 0 && <li className="p-2.5 text-sm text-muted-foreground">Tidak ada yang cocok.</li>}
      {data.map((c) => { const added = picked.some((x) => x.id === c.id); return <li key={c.id}>
        <button type="button" disabled={added} className="w-full px-3 py-2 text-left text-sm hover:bg-muted disabled:text-muted-foreground" onClick={() => { onChange([...picked, c]); setQ('') }}>
          {c.name}{added && ' · sudah dipilih'}</button>
      </li> })}
    </ul>}
  </div>
}

/** Dapat produk gratis: the product, its variant, and how many. */
function FreeProduct({ form, setForm, error }: { form: Form; setForm: (update: (f: Form) => Form) => void; error?: string }) {
  const code = form.freeProduct?.code
  const { data: product } = useQuery<Product>({ queryKey: [`/api/admin/shopkit/products/${code}`], enabled: !!code })
  const pick = (chips: Chip[]) => {
    const chip = chips.at(-1)
    if (!chip?.code) { setForm((f) => ({ ...f, freeProduct: null, freeName: null })); return }
    setForm((f) => ({ ...f, freeProduct: { code: chip.code!, combo: [], qty: f.freeProduct?.qty ?? 1 }, freeName: chip.name }))
  }
  const setCombo = (index: number, ref: number) => setForm((f) => {
    const combo = [...(f.freeProduct?.combo ?? [])]; combo[index] = ref
    return { ...f, freeProduct: { ...f.freeProduct!, combo } }
  })
  return <div className="space-y-3 rounded-md border p-3">
    <p className="text-sm font-medium">Produk gratis</p>
    <Chooser label="produk gratis" picked={form.freeProduct && form.freeName ? [{ id: 0, name: form.freeName }] : []} onChange={pick}
      search={async (q) => (await request<ListPage<ProductSummary>>(`/api/admin/shopkit/products?size=8&q=${encodeURIComponent(q)}`)).items.map((p) => ({ id: p.id, name: p.name, code: p.code }))} />
    {form.freeProduct && <div className="grid gap-3 sm:grid-cols-3">
      {product?.groups.map((g, i) => <Field key={g.name} id={`free-${i}`} label={g.name}>
        <Select id={`free-${i}`} value={String(form.freeProduct?.combo[i] ?? '')} onChange={(v) => setCombo(i, Number(v))}
          options={[{ value: '', label: `Pilih ${g.name}` }, ...g.options.map((o) => ({ value: String(o.ref), label: o.name }))]} />
      </Field>)}
      <Field id="free-qty" label="Jumlah">
        <NumberInput id="free-qty" value={form.freeProduct.qty} onChange={(v) => setForm((f) => ({ ...f, freeProduct: { ...f.freeProduct!, qty: v ?? 1 } }))} />
      </Field>
    </div>}
    {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
  </div>
}
