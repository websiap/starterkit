/** @jsxImportSource react */
// Order > Edit Order (`/admin/order/edit/:number`): items (quantity, price, add, remove), buyer, address, shipping,
// and dropshipper, while the order is unpaid and not sent. The server checks stock and recomputes the total.
import { useEffect, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import type { Product, ProductSummary } from '@/features/shopkit/contract'
import { rupiah } from '@/features/shopkit/format'
import { priceFor } from '@/features/shopkit/pricing'
import type { AdminOrder, OrderEdit as EditInput, OrderEditItem } from '@/features/shopkit/order'
import type { ShippingOption } from '@/features/shopkit/shipping'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Switch } from '@/ui/components/switch'
import { EmptyState, PageHeader } from '@/ui/page'
import { request, RequestError } from '@/ui/shared'
import { DistrictPicker } from './DistrictPicker'
import { NumberInput } from './NumberInput'

export type Line = { key: string; name: string; variant: string; qty: number | null; price: number | null; unitGrams: number; unitPrice?: number | null } & ({ position: number } | { code: string; combo: number[] })
type Form = Omit<EditInput, 'items' | 'dropshipper'> & { dropship: boolean; dropName: string; dropPhone: string }

export const editable = (o: Pick<AdminOrder, 'paymentStatus' | 'shippingStatus'>) => ['unpaid', 'awaiting_shipping_cost', 'cod'].includes(o.paymentStatus) && o.shippingStatus === 'unshipped'

export default function OrderEditPage() {
  const { number = '' } = useParams()
  const { data: order, error } = useQuery<AdminOrder>({ queryKey: [`/api/admin/shopkit/orders/${encodeURIComponent(number)}`], gcTime: 0, refetchOnWindowFocus: false })
  const back = { to: `/admin/order/detail/${encodeURIComponent(number)}`, label: `#${number}` }
  if (error) return <div className="space-y-6"><PageHeader title="Edit Order" back={back} /><EmptyState title="Order tidak ditemukan" description={error.message} /></div>
  if (!order) return <div className="grid place-items-center py-20 text-muted-foreground"><Loader2 className="animate-spin" /></div>
  if (!editable(order)) return <div className="space-y-6"><PageHeader title="Edit Order" back={back} />
    <EmptyState title="Order ini tidak bisa diedit" description="Order hanya bisa diedit selama belum dibayar dan belum dikirim." /></div>
  return <Editor order={order} back={back} />
}

function Editor({ order, back }: { order: AdminOrder; back: { to: string; label: string } }) {
  const navigate = useNavigate()
  const [lines, setLines] = useState<Line[]>(() => order.items.map((i) => ({ key: `p${i.position}`, position: i.position, name: i.name, variant: i.variant, qty: i.qty, price: i.price, unitGrams: i.grams / i.qty })))
  const [form, setForm] = useState<Form>({
    name: order.buyer.name, phone: order.buyer.phone, email: order.buyer.email, pickup: order.shipping.pickup,
    district: order.address?.district ?? '', address: order.address?.line ?? '', postalCode: order.address?.postalCode ?? '',
    shippingName: order.shipping.pickup ? '' : order.shipping.name, shippingCost: order.shipping.cost, shippingEstimate: order.shipping.estimate,
    dropship: !!order.dropshipper, dropName: order.dropshipper?.name ?? '', dropPhone: order.dropshipper?.phone ?? '',
  })
  const [postalCodes, setPostalCodes] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }
  const setLine = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => l.key === key ? { ...l, ...patch } as Line : l))
  const grams = Math.round(lines.reduce((sum, l) => sum + l.unitGrams * (l.qty ?? 0), 0))
  const known = lines.every((l) => l.price !== null)
  const subtotal = lines.reduce((sum, l) => sum + (l.price ?? 0) * (l.qty ?? 0), 0)

  async function save() {
    setBusy(true); setErrors({})
    const items: OrderEditItem[] = lines.map((l) => 'position' in l ? { position: l.position, qty: l.qty ?? 0, price: l.price ?? 0 } : { code: l.code, combo: l.combo, qty: l.qty ?? 0, price: l.price })
    const { dropship, dropName, dropPhone, ...rest } = form
    try {
      await request(`/api/admin/shopkit/orders/${encodeURIComponent(order.number)}`, 'PUT', { ...rest, items, dropshipper: dropship ? { name: dropName, phone: dropPhone } : null })
      toast.success('Order disimpan.')
      await navigate(back.to)
    } catch (failure) {
      const fields = failure instanceof RequestError ? (failure.data as { errors?: Record<string, string> } | null)?.errors : undefined
      if (fields) { setErrors(fields); toast.error('Periksa isian yang ditandai.') }
      else toast.error(failure instanceof Error ? failure.message : 'Gagal menyimpan order.')
    } finally { setBusy(false) }
  }

  return <div className="space-y-6">
    <PageHeader title="Edit Order" back={back} description="Total dihitung ulang saat disimpan. Kode unik order tetap sama." />
    <div className="max-w-4xl space-y-6">

    <Card title="Barang">
      <ul className="divide-y rounded-lg border">
        {lines.map((l) => <li key={l.key} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
          <div className="min-w-40 flex-1"><p className="font-medium">{l.name}</p>{l.variant && <p className="text-muted-foreground">{l.variant}</p>}</div>
          <label className="flex items-center gap-1.5"><span className="text-muted-foreground">Qty</span>
            <NumberInput aria-label={`Jumlah ${l.name}`} className="h-8 w-20" value={l.qty} onChange={(qty) => setLine(l.key, { qty })} /></label>
          <label className="flex items-center gap-1.5"><span className="text-muted-foreground">Harga</span>
            <NumberInput aria-label={`Harga ${l.name}`} className="h-8 w-32" placeholder="Harga normal" value={l.price} onChange={(price) => setLine(l.key, { price })} /></label>
          <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus ${l.name}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}><Trash2 /></Button>
        </li>)}
        {lines.length === 0 && <li className="p-3 text-sm text-muted-foreground">Belum ada barang.</li>}
      </ul>
      {errors.items && <p className="text-sm text-destructive" role="alert">{errors.items}</p>}
      <AddProduct onAdd={(line) => setLines((ls) => [...ls, line])} />
      <p className="text-right text-sm">Subtotal <span className="font-semibold tabular-nums">{rupiah(subtotal)}</span>{!known && <span className="text-muted-foreground"> + barang dengan harga normal</span>}</p>
    </Card>

    <Card title="Pembeli">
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
      <label className="flex items-center gap-2 text-sm"><Switch checked={form.pickup} onCheckedChange={(v) => set('pickup', v)} />Ambil di Toko</label>
      {!form.pickup && <>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="district" label="Kecamatan" error={errors.district}>
            <DistrictPicker id="district" value={form.district} invalid={!!errors.district} onChange={(d) => { set('district', d?.code ?? ''); setPostalCodes(d?.postalCodes ?? []) }} />
          </Field>
          <Field id="postal" label="Kode pos" error={errors.postalCode}>
            <Input id="postal" list="edit-postal" inputMode="numeric" maxLength={5} value={form.postalCode} onChange={(e) => set('postalCode', e.target.value.replace(/\D/g, ''))} />
            <datalist id="edit-postal">{postalCodes.map((p) => <option key={p} value={p} />)}</datalist>
          </Field>
        </div>
        <Field id="address" label="Alamat" error={errors.address}><Input id="address" value={form.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="courier" label="Kurir" error={errors.shippingName}><Input id="courier" value={form.shippingName} onChange={(e) => set('shippingName', e.target.value)} /></Field>
          <Field id="cost" label="Ongkos kirim" error={errors.shippingCost} hint="Kosongkan bila ongkir dihitung nanti (Menunggu Ongkir).">
            <NumberInput id="cost" value={form.shippingCost} onChange={(v) => set('shippingCost', v)} /></Field>
          <Field id="estimate" label="Estimasi"><Input id="estimate" value={form.shippingEstimate} onChange={(e) => set('shippingEstimate', e.target.value)} /></Field>
        </div>
        <Quote district={form.district} grams={grams} onPick={(o) => setForm((f) => ({ ...f, shippingName: o.name, shippingCost: o.cost, shippingEstimate: o.estimate }))} />
      </>}
    </Card>

    <div className="flex gap-2">
      <Button disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="animate-spin" />}Simpan Order</Button>
      <Button variant="ghost" onClick={() => void navigate(back.to)}>Batal</Button>
    </div>
    </div>
  </div>
}

export function Card({ title, children }: { title: string; children: ReactNode }) {
  return <section className="space-y-4 rounded-xl border bg-card p-4"><h2 className="font-medium">{title}</h2>{children}</section>
}
export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={id}>{label}</Label>{children}
    {error ? <p className="text-sm text-destructive">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>
}

/** Cek ongkir for the address and weight now; picking a choice fills the courier, cost, and estimate. */
export function Quote({ district, grams, onPick }: { district: string; grams: number; onPick: (option: ShippingOption) => void }) {
  const [asked, setAsked] = useState(false)
  useEffect(() => setAsked(false), [district, grams])
  const { data, isFetching } = useQuery<ShippingOption[]>({ queryKey: [`/api/admin/shopkit/shipping/quote?district=${district}&grams=${grams}`], enabled: asked && district !== '' })
  return <div className="space-y-2">
    <Button type="button" size="sm" variant="outline" disabled={!district} onClick={() => setAsked(true)}>{isFetching && <Loader2 className="animate-spin" />}Hitung ongkir ({(grams / 1000).toLocaleString('id-ID')} kg)</Button>
    {asked && data && <ul className="divide-y rounded-lg border text-sm">
      {data.filter((o) => !o.pickup).length === 0 && <li className="p-3 text-muted-foreground">Tidak ada kurir untuk kecamatan ini.</li>}
      {data.filter((o) => !o.pickup).map((o, i) => <li key={i}><button type="button" className="flex w-full justify-between gap-2 px-3 py-2 text-left hover:bg-muted" onClick={() => onPick(o)}>
        <span>{o.name}{o.estimate && <span className="text-muted-foreground"> · {o.estimate}</span>}</span><span className="tabular-nums">{o.cost === null ? 'Dihitung staf' : rupiah(o.cost)}</span>
      </button></li>)}
    </ul>}
  </div>
}

/** Search a product, choose its variation, and add it with the normal price. */
export function AddProduct({ onAdd }: { onAdd: (line: Line) => void }) {
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [combo, setCombo] = useState<number[]>([])
  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(t) }, [q])
  const { data } = useQuery<ListPage<ProductSummary>>({ queryKey: [`/api/admin/shopkit/products?size=8&q=${encodeURIComponent(term)}`], enabled: term !== '' })
  const { data: product } = useQuery<Product>({ queryKey: [`/api/admin/shopkit/products/${picked}`], enabled: picked !== null })
  useEffect(() => setCombo(product ? product.groups.map((g) => g.options[0]?.ref ?? 0) : []), [product])
  function add() {
    if (!product) return
    const variant = product.groups.map((g, i) => g.options.find((o) => o.ref === combo[i])?.name ?? '').join(', ')
    const unit = product.weightRules[0]?.grams ?? 0
    onAdd({ key: `n${Date.now()}`, code: product.code, combo, name: product.name, variant, qty: 1, price: null, unitGrams: unit, unitPrice: priceFor(product.priceRules, combo)?.price ?? null })
    setPicked(null); setQ(''); setTerm('')
  }
  return <div className="space-y-2">
    <div className="relative"><Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input aria-label="Cari produk untuk ditambahkan" placeholder="Tambah produk: cari nama…" className="pl-8" value={q} onChange={(e) => { setQ(e.target.value); setPicked(null) }} /></div>
    {term && data && !picked && <ul className="divide-y rounded-md border text-sm">
      {data.items.length === 0 && <li className="p-3 text-muted-foreground">Tidak ada produk yang cocok.</li>}
      {data.items.map((p) => <li key={p.id}><button type="button" className="flex w-full justify-between gap-2 px-3 py-2 text-left hover:bg-muted" onClick={() => setPicked(p.code)}>
        <span className="font-medium">{p.name}</span><span className="text-muted-foreground">{p.code}</span></button></li>)}
    </ul>}
    {picked && product && <div className="flex flex-wrap items-end gap-3 rounded-md border p-3 text-sm">
      <p className="font-medium">{product.name}</p>
      {product.groups.map((g, i) => <label key={g.name} className="space-y-1"><span className="block text-xs text-muted-foreground">{g.name}</span>
        <select className="h-8 rounded-md border border-input bg-background px-2" value={combo[i]} onChange={(e) => setCombo((c) => c.map((v, j) => j === i ? Number(e.target.value) : v))}>
          {g.options.map((o) => <option key={o.ref} value={o.ref}>{o.name}</option>)}
        </select></label>)}
      <Button type="button" size="sm" onClick={add}><Plus />Tambahkan</Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setPicked(null)}>Batal</Button>
    </div>}
  </div>
}
