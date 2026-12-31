/** @jsxImportSource react */
// Order > Draft > Buat Draft / Edit Draft (`/admin/order/draft/new`, `/admin/order/draft/edit/:number`): items with a
// price override, the customer (from the list or typed), the address, Berat, the shipping rate (computed, Gratis
// Ongkir, or typed), payment, Jadwal, and a staff note. Tetapkan Order turns the saved draft into an order.
import { PAYMENT_METHOD_LABELS, PAYMENT_METHODS, type PaymentSettingsView, type UniqueCodeMode } from '../payment'
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2, Search, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import type { Customer, CustomerSummary } from '@/features/shopkit/customer'
import { emptyDraft, STAFF_NOTE_LIMIT, type DraftDetail, type DraftExpiry, type DraftInput, type DraftSaved } from '@/features/shopkit/draft'
import { rupiah } from '@/features/shopkit/format'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { Textarea } from '@/ui/components/textarea'
import { ConfirmDialog } from '@/ui/ConfirmDialog'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { DistrictPicker } from './DistrictPicker'
import { NumberInput } from './NumberInput'
import { AddProduct, Card, Field, Quote, type Line } from './OrderEdit'
import { SendEmailTick } from './fields'

type DraftLine = Line & { code: string; combo: number[]; unitPrice: number | null }
type Form = Omit<DraftInput, 'items' | 'dropshipper'> & { dropship: boolean; dropName: string; dropPhone: string; customerName: string | null }

const EXPIRY: { value: DraftExpiry; label: string }[] = [
  { value: 'default', label: 'Sesuai pengaturan toko' }, { value: 60, label: '1 jam' }, { value: 360, label: '6 jam' }, { value: 1440, label: '1 hari' },
  { value: 4320, label: '3 hari' }, { value: 10080, label: '7 hari' }, { value: 'never', label: 'Tidak expired' },
]
const LIST = '/admin/order/draft/list'
// `datetime-local` speaks the browser's local time.
const toLocalInput = (ms: number) => { const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000); return d.toISOString().slice(0, 16) }

export default function DraftFormPage() {
  const { number } = useParams()
  const { data, error } = useQuery<DraftDetail>({ queryKey: [`/api/admin/shopkit/drafts/${number}`], enabled: !!number, gcTime: 0, refetchOnWindowFocus: false })
  const back = { to: LIST, label: 'Draft' }
  if (!number) return <Editor key="new" draft={null} />
  if (error) return <div className="space-y-6"><PageHeader title="Draft" back={back} /><EmptyState title="Draft tidak ditemukan" description={error.message} /></div>
  if (!data) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  return <Editor key={data.number} draft={data} />
}

function Editor({ draft }: { draft: DraftDetail | null }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const start = draft?.input ?? emptyDraft()
  const [lines, setLines] = useState<DraftLine[]>(() => (draft?.lines ?? []).map((l, i) => ({ key: `d${i}`, code: l.code, combo: l.combo, name: l.name, variant: l.variant,
    qty: l.qty, price: l.price, unitPrice: l.unitPrice, unitGrams: l.unitGrams })))
  const { items: _items, dropshipper, ...rest } = start
  const [form, setForm] = useState<Form>({ ...rest, dropship: !!dropshipper, dropName: dropshipper?.name ?? '', dropPhone: dropshipper?.phone ?? '', customerName: draft?.customerName ?? null })
  const [customGrams, setCustomGrams] = useState(start.grams !== null)
  const [postalCodes, setPostalCodes] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [finalizing, setFinalizing] = useState<string | null>(null)
  const { data: paymentSettings } = useQuery<PaymentSettingsView>({ queryKey: ['/api/admin/shopkit/payment'] })
  const uniqueCodeMode: UniqueCodeMode = form.payment === 'transfer' ? (paymentSettings?.uniqueCode ?? 'off') : 'off'
  const uniqueCodeSuffix = uniqueCodeMode === 'add' ? ' + kode unik' : uniqueCodeMode === 'subtract' ? ' − kode unik' : ''
  const [confirmDelete, setConfirmDelete] = useState(false)
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...others }) => others) }
  const setLine = (key: string, patch: Partial<DraftLine>) => setLines((ls) => ls.map((l) => l.key === key ? { ...l, ...patch } : l))
  const autoGrams = Math.round(lines.reduce((sum, l) => sum + l.unitGrams * (l.qty ?? 0), 0))
  const grams = customGrams ? form.grams ?? 0 : autoGrams
  const unknown = lines.some((l) => l.price === null && l.unitPrice === null)
  const subtotal = lines.reduce((sum, l) => sum + (l.price ?? l.unitPrice ?? 0) * (l.qty ?? 0), 0)
  const cost = form.pickup ? 0 : form.shippingCost
  const total = cost === null ? null : subtotal + cost

  function body(): DraftInput {
    const { dropship, dropName, dropPhone, customerName: _name, ...input } = form
    return { ...input, grams: customGrams ? form.grams : null, items: lines.map((l) => ({ code: l.code, combo: l.combo, qty: l.qty ?? 0, price: l.price })),
      dropshipper: dropship ? { name: dropName, phone: dropPhone } : null }
  }
  const fieldErrors = (failure: unknown) => failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined

  /** Saves the form; the draft's number, or null when it did not save. */
  async function save(): Promise<string | null> {
    setBusy(true); setErrors({})
    try {
      const saved = draft
        ? await request<DraftSaved>(`/api/admin/shopkit/drafts/${draft.number}`, 'PUT', body())
        : await request<DraftSaved>('/api/admin/shopkit/drafts', 'POST', body())
      // The server's prices: the customer's reseller price when there is one.
      setLines((ls) => ls.map((l, i) => i < saved.unitPrices.length ? { ...l, unitPrice: saved.unitPrices[i] ?? null } : l))
      void queryClient.invalidateQueries({ queryKey: ['/api/admin/shopkit/drafts'] })
      return saved.number
    } catch (failure) {
      const fields = fieldErrors(failure)
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') } else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan draft.')
      return null
    } finally { setBusy(false) }
  }

  async function saveDraft() {
    const saved = await save()
    if (!saved) return
    toast.success('Draft disimpan.')
    if (!draft) await navigate(`/admin/order/draft/edit/${saved}`, { replace: true })
  }

  function pickCustomer(customer: Customer | null) {
    if (!customer) { setForm((f) => ({ ...f, customer: null, customerName: null })); return }
    const address = customer.addresses[0]
    setForm((f) => ({ ...f, customer: customer.code, customerName: `${customer.firstName} ${customer.lastName}`.trim(),
      name: address?.name || `${customer.firstName} ${customer.lastName}`.trim(), phone: address?.phone || customer.phone, email: customer.email,
      ...(address ? { district: address.district, address: address.address, postalCode: address.postalCode } : {}) }))
  }

  return <div className="space-y-6">
    <PageHeader title={draft ? `Draft #${draft.number}` : 'Buat Draft'} back={{ to: LIST, label: 'Draft' }}
      description="Draft boleh disimpan belum lengkap. Tetapkan Order memeriksa semua isian dan membuat order dengan nomor berikutnya." />
    <div className="max-w-4xl space-y-6">

    <Card title="Barang">
      <ul className="divide-y rounded-lg border">
        {lines.map((l) => <li key={l.key} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
          <div className="min-w-40 flex-1"><p className="font-medium">{l.name}</p>
            <p className="text-muted-foreground">{[l.variant, l.unitPrice !== null && `Harga ${rupiah(l.unitPrice)}`].filter(Boolean).join(' · ')}</p></div>
          <label className="flex items-center gap-1.5"><span className="text-muted-foreground">Qty</span>
            <NumberInput aria-label={`Jumlah ${l.name}`} className="h-8 w-20" value={l.qty} onChange={(qty) => setLine(l.key, { qty })} /></label>
          <label className="flex items-center gap-1.5"><span className="text-muted-foreground">Harga</span>
            <NumberInput aria-label={`Harga ${l.name}`} className="h-8 w-32" placeholder="Harga normal" value={l.price} onChange={(price) => setLine(l.key, { price })} /></label>
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 /></Button>
        </li>)}
        {lines.length === 0 && <li className="p-3 text-sm text-muted-foreground">Belum ada barang.</li>}
      </ul>
      {errors.items && <p className="text-sm text-destructive" role="alert">{errors.items}</p>}
      <AddProduct onAdd={(line) => 'code' in line && setLines((ls) => [...ls, { ...line, unitPrice: line.unitPrice ?? null }])} />
    </Card>

    <Card title="Pelanggan">
      <CustomerPicker code={form.customer} name={form.customerName} onPick={pickCustomer} />
      {errors.customer && <p className="text-sm text-destructive">{errors.customer}</p>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="name" label="Nama" error={errors.name}><Input id="name" value={form.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field id="phone" label="Telepon" error={errors.phone}><Input id="phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field id="email" label="Email" error={errors.email}><Input id="email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} /></Field>
      </div>
      <label className="flex items-center gap-2 text-sm"><Switch checked={form.dropship} onCheckedChange={(v) => set('dropship', v)} />Kirim sebagai dropshipper</label>
      {form.dropship && <div className="grid gap-4 sm:grid-cols-2">
        <Field id="drop-name" label="Nama dropshipper" error={errors.dropshipper}><Input id="drop-name" value={form.dropName} onChange={(e) => set('dropName', e.target.value)} /></Field>
        <Field id="drop-phone" label="Telepon dropshipper"><Input id="drop-phone" value={form.dropPhone} onChange={(e) => set('dropPhone', e.target.value)} /></Field>
      </div>}
    </Card>

    <Card title="Pengiriman">
      <label className="flex items-center gap-2 text-sm"><Switch checked={!form.pickup} onCheckedChange={(v) => set('pickup', !v)} />Perlu Dikirim</label>
      {form.pickup ? <p className="text-sm text-muted-foreground">Pembeli mengambil sendiri di toko (Ambil di Toko), tanpa ongkir.</p> : <>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="district" label="Kecamatan" error={errors.district}>
            <DistrictPicker id="district" value={form.district} invalid={!!errors.district} onChange={(d) => { set('district', d?.code ?? ''); setPostalCodes(d?.postalCodes ?? []) }} />
          </Field>
          <Field id="postal" label="Kode pos" error={errors.postalCode}>
            <Input id="postal" list="draft-postal" inputMode="numeric" maxLength={5} value={form.postalCode} onChange={(e) => set('postalCode', e.target.value.replace(/\D/g, ''))} />
            <datalist id="draft-postal">{postalCodes.map((p) => <option key={p} value={p} />)}</datalist>
          </Field>
        </div>
        <Field id="address" label="Alamat" error={errors.address}><Input id="address" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex items-center gap-2 pb-2 text-sm"><Switch checked={customGrams} onCheckedChange={(v) => { setCustomGrams(v); if (v && form.grams === null) set('grams', autoGrams) }} />Berat khusus</label>
          {customGrams ? <Field id="grams" label="Berat (gram)" error={errors.grams}><NumberInput id="grams" className="w-36" value={form.grams} onChange={(v) => set('grams', v)} /></Field>
            : <p className="pb-2 text-sm text-muted-foreground">Berat otomatis dari barang: {(autoGrams / 1000).toLocaleString('id-ID')} kg</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="courier" label="Kurir" error={errors.shippingName}><Input id="courier" value={form.shippingName} onChange={(e) => { set('shippingName', e.target.value); set('courierId', null) }} /></Field>
          <Field id="cost" label="Ongkos kirim" error={errors.shippingCost} hint="Kosongkan bila ongkir dihitung nanti (Menunggu Ongkir).">
            <NumberInput id="cost" value={form.shippingCost} onChange={(v) => set('shippingCost', v)} /></Field>
          <Field id="estimate" label="Estimasi"><Input id="estimate" value={form.shippingEstimate} onChange={(e) => set('shippingEstimate', e.target.value)} /></Field>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          <Quote district={form.district} grams={grams} onPick={(o) => setForm((f) => ({ ...f, shippingName: o.name, shippingCost: o.cost, shippingEstimate: o.estimate, courierId: o.courierId }))} />
          <Button type="button" size="sm" variant="outline" onClick={() => setForm((f) => ({ ...f, shippingCost: 0, shippingName: f.shippingName || 'Gratis Ongkir' }))}>Gratis Ongkir</Button>
        </div>
      </>}
    </Card>

    <Card title="Pembayaran dan Jadwal">
      <div role="radiogroup" aria-label="Metode Pembayaran" className="flex gap-2">
        {PAYMENT_METHODS.map((value) => <Button key={value} type="button" role="radio" aria-checked={form.payment === value}
          size="sm" variant={form.payment === value ? 'secondary' : 'ghost'} onClick={() => set('payment', value)}>{PAYMENT_METHOD_LABELS[value]}</Button>)}
      </div>
      {errors.payment && <p className="text-sm text-destructive">{errors.payment}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="expire" label="Expired Setelah" error={errors.expireAfter} hint={form.payment === 'cod' ? 'Order Bayar di Tempat tidak expired.' : undefined}>
          <select id="expire" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={String(form.expireAfter)}
            onChange={(e) => set('expireAfter', EXPIRY.find((x) => String(x.value) === e.target.value)!.value)}>
            {EXPIRY.map((x) => <option key={String(x.value)} value={String(x.value)}>{x.label}</option>)}
          </select></Field>
        <Field id="order-date" label="Tanggal Order" hint="Kosongkan untuk memakai waktu saat order ditetapkan.">
          <Input id="order-date" type="datetime-local" value={form.orderDate === null ? '' : toLocalInput(form.orderDate)}
            onChange={(e) => set('orderDate', e.target.value ? new Date(e.target.value).getTime() : null)} /></Field>
      </div>
      <Field id="staff-note" label="Catatan staf" error={errors.staffNote}>
        <Textarea id="staff-note" rows={2} maxLength={STAFF_NOTE_LIMIT} value={form.staffNote} onChange={(e) => set('staffNote', e.target.value)} /></Field>
    </Card>

    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
      <div className="text-sm">Total <span className="text-lg font-semibold tabular-nums">{total === null ? '—' : rupiah(total)}</span>
        <span className="text-muted-foreground"> · subtotal {rupiah(subtotal)}{cost !== null && !form.pickup && ` + ongkir ${rupiah(cost)}`}{unknown && ' + barang baru (harga normal)'}{uniqueCodeSuffix}</span></div>
      <div className="flex flex-wrap gap-2">
        {draft && <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)}>Hapus Draft</Button>}
        <Button variant="outline" disabled={busy} onClick={() => void saveDraft()}>{busy && <Loader2 className="animate-spin" />}{draft ? 'Simpan Draft' : 'Buat Draft'}</Button>
        <Button disabled={busy} onClick={() => void save().then((saved) => saved && setFinalizing(saved))}>Tetapkan Order</Button>
      </div>
    </section>
    </div>

    {finalizing && <FinalizeDialog number={finalizing} email={form.email} phone={form.phone} total={total} uniqueCodeSuffix={uniqueCodeSuffix}
      onClose={() => { setFinalizing(null); if (!draft) void navigate(`/admin/order/draft/edit/${finalizing}`, { replace: true }) }}
      onFieldErrors={setErrors} onDone={(orderNumber) => { void queryClient.invalidateQueries(); void navigate(`/admin/order/detail/${encodeURIComponent(orderNumber)}`) }} />}
    {draft && <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} destructive confirmLabel="Hapus Draft" title={`Hapus draft #${draft.number}?`}
      description="Draft dihapus dan tidak bisa dikembalikan."
      onConfirm={async () => { await request(`/api/admin/shopkit/drafts/${draft.number}`, 'DELETE'); toast.success('Draft dihapus.'); void queryClient.invalidateQueries({ queryKey: ['/api/admin/shopkit/drafts'] }); await navigate(LIST) }} />}
  </div>
}

/** Tetapkan Order: the buyer's email and phone, the total, Kurangi stok, and Kirim email. */
function FinalizeDialog({ number, email: startEmail, phone: startPhone, total, uniqueCodeSuffix, onClose, onFieldErrors, onDone }: {
  number: string; email: string; phone: string; total: number | null; uniqueCodeSuffix: string
  onClose: () => void; onFieldErrors: (errors: Record<string, string>) => void; onDone: (orderNumber: string) => void
}) {
  const [email, setEmail] = useState(startEmail)
  const [phone, setPhone] = useState(startPhone)
  const [reduceStock, setReduceStock] = useState(true)
  const [sendEmail, setSendEmail] = useState(true)
  return <ConfirmDialog open onOpenChange={(open) => { if (!open) onClose() }} confirmLabel="Tetapkan Order" title="Tetapkan Order?"
    description="Draft menjadi order dengan nomor berikutnya, lalu draft dihapus."
    onConfirm={async () => {
      try {
        const created = await request<{ number: string }>(`/api/admin/shopkit/drafts/${number}/finalize`, 'POST', { email, phone, reduceStock, sendEmail })
        toast.success(`Order #${created.number} dibuat.`)
        onDone(created.number)
      } catch (failure) {
        const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
        if (!fields) throw failure
        onFieldErrors(fields)
        throw new Error(Object.values(fields)[0] ?? 'Lengkapi isian draft.')
      }
    }}>
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="final-email">Email</Label><Input id="final-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="space-y-1.5"><Label htmlFor="final-phone">Telepon</Label><Input id="final-phone" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
      </div>
      <p className="text-sm">Total <span className="font-semibold tabular-nums">{total === null ? 'menunggu ongkir' : rupiah(total)}</span>{total !== null && uniqueCodeSuffix && <span className="text-muted-foreground">{uniqueCodeSuffix}</span>}</p>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={reduceStock} onChange={(e) => setReduceStock(e.target.checked)} />Kurangi stok</label>
      <SendEmailTick checked={sendEmail && !!email} onChange={setSendEmail} label="Kirim email invoice ke pembeli" />
    </div>
  </ConfirmDialog>
}

/** Pelanggan: search the customer list, or leave it empty for a typed buyer. */
function CustomerPicker({ code, name, onPick }: { code: string | null; name: string | null; onPick: (customer: Customer | null) => void }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const { data } = useQuery<ListPage<CustomerSummary>>({ queryKey: [`/api/admin/shopkit/customers?size=6&q=${encodeURIComponent(term)}`], enabled: term !== '' && !code })
  const queryClient = useQueryClient()
  if (code) return <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
    <span><span className="font-medium">{name ?? code}</span> <span className="text-muted-foreground">· {code}</span></span>
    <Button type="button" size="sm" variant="ghost" onClick={() => onPick(null)}><X />Lepas</Button>
  </div>
  return <div className="space-y-2">
    <div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input aria-label="Cari pelanggan" placeholder="Cari pelanggan (nama, email, telepon), atau isi pembeli di bawah" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {term && data && <ul className="divide-y rounded-md border text-sm">
      {data.items.length === 0 && <li className="p-3 text-muted-foreground">Tidak ada pelanggan yang cocok.</li>}
      {data.items.map((c) => <li key={c.code}><button type="button" className="flex w-full justify-between gap-2 px-3 py-2 text-left hover:bg-muted"
        onClick={async () => { onPick(await queryClient.fetchQuery<Customer>({ queryKey: [`/api/admin/shopkit/customers/${c.code}`] })); setQ(''); setTerm('') }}>
        <span className="font-medium">{c.name}</span><span className="text-muted-foreground">{c.email || c.phone}</span></button></li>)}
    </ul>}
  </div>
}
