/** @jsxImportSource react */
// Apps > Checkout Links (`/admin/app/checkoutLinks`): products and a coupon become a link that opens Checkout with
// them. The link is made here in the browser (checkout-link.ts); nothing is stored, so there is no list of old links.
import { useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Copy, ExternalLink, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ListPage } from '@/features/list/contract'
import { priceCart } from '@/features/shopkit/cart-pricing'
import { buildCheckoutLink, LINK_LIMITS } from '@/features/shopkit/checkout-link'
import type { Product } from '@/features/shopkit/contract'
import type { StoredDiscount } from '@/features/shopkit/discount-form'
import { Button } from '@/ui/components/button'
import { Input } from '@/ui/components/input'
import { PageHeader } from '@/ui/page'
import { allowed } from '../access-client'
import { discountStatus } from './DiscountList'
import { Field } from './fields'
import { NumberInput } from './NumberInput'
import { AddProduct, Card } from './OrderEdit'
import { APP_LINKS, SectionNav } from './SectionNav'

type Item = { key: string; code: string; combo: number[]; name: string; variant: string; qty: number | null }
const PRODUCTS = '/api/admin/shopkit/products'
const validQty = (qty: number | null): qty is number => qty !== null && qty >= 1 && qty <= LINK_LIMITS.qty

export default function CheckoutLinks() {
  const [items, setItems] = useState<Item[]>([])
  const [coupon, setCoupon] = useState('')
  const codes = [...new Set(items.map((i) => i.code))]
  const products = useQueries({ queries: codes.map((code) => ({ queryKey: [`${PRODUCTS}/${code}`] })) })
  const found = new Map(products.flatMap((q) => (q.data ? [[(q.data as Product).code, q.data as Product] as const] : [])))
  const couponError = useCouponCheck(coupon.trim())

  const ready = items.length > 0 && items.every((i) => validQty(i.qty))
  const link = ready ? buildCheckoutLink(location.origin, items.map((i) => ({ code: i.code, combo: i.combo, qty: i.qty! })), coupon) : ''
  // The same check a cart gets at checkout, for a buyer who is no reseller.
  const priced = priceCart((code) => found.get(code) ?? null, items.map((i) => ({ code: i.code, combo: i.combo, qty: i.qty || 1 }))).lines
  const warning = (item: Item, i: number) => {
    const product = found.get(item.code)
    if (!validQty(item.qty)) return `Isi jumlah 1 sampai ${LINK_LIMITS.qty.toLocaleString('id-ID')}.`
    if (!product) return null
    if (product.visibility === 'hidden') return 'Produk ini tersembunyi, jadi pembeli tidak bisa membelinya.'
    return priced[i]?.message ?? null
  }

  function add(line: { code: string; combo: number[]; name: string; variant: string }) {
    const same = items.find((i) => i.code === line.code && i.combo.join() === line.combo.join())
    if (same) { setItems(items.map((i) => (i === same ? { ...i, qty: Math.min((i.qty ?? 0) + 1, LINK_LIMITS.qty) } : i))); return }
    if (items.length >= LINK_LIMITS.lines) { toast.error(`Satu link paling banyak berisi ${LINK_LIMITS.lines} barang.`); return }
    setItems([...items, { key: `${line.code}:${line.combo.join()}`, code: line.code, combo: line.combo, name: line.name, variant: line.variant, qty: 1 }])
  }

  return <div className="space-y-6">
    <PageHeader title="Checkout Links" description="Buat link yang langsung membuka Checkout dengan barang dan kupon pilihanmu, untuk iklan, chat, atau bio." />
    <SectionNav links={APP_LINKS} label="Apps" />
    <div className="max-w-3xl space-y-6">
      <Card title="Barang">
        <ul className="divide-y rounded-lg border">
          {items.map((item, i) => {
            const text = warning(item, i)
            return <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <div className="min-w-40 flex-1"><p className="font-medium">{item.name}</p>{item.variant && <p className="text-muted-foreground">{item.variant}</p>}</div>
              <label className="flex items-center gap-1.5"><span className="text-muted-foreground">Qty</span>
                <NumberInput aria-label={`Jumlah ${item.name}${item.variant && ` (${item.variant})`}`} className="h-8 w-20" value={item.qty} onChange={(qty) => setItems(items.map((x) => (x === item ? { ...x, qty } : x)))} /></label>
              <Button type="button" variant="ghost" size="icon" className="size-8" aria-label={`Hapus ${item.name}`} onClick={() => setItems(items.filter((x) => x !== item))}><Trash2 /></Button>
              {text && <p className="flex w-full items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400"><AlertTriangle className="size-3.5 shrink-0" />{text}</p>}
            </li>
          })}
          {items.length === 0 && <li className="p-3 text-sm text-muted-foreground">Belum ada barang.</li>}
        </ul>
        <AddProduct onAdd={(line) => { if ('code' in line) add(line) }} />
        <p className="text-xs text-muted-foreground">Bundle tidak bisa dimasukkan ke link ini.</p>
      </Card>

      <Card title="Kupon">
        <Field id="link-coupon" label="Kode kupon" error={couponError ?? undefined} hint={allowed('discount.view') ? 'Boleh kosong.' : 'Boleh kosong. Akunmu tidak bisa melihat diskon, jadi kode ini tidak dicek.'}>
          <Input id="link-coupon" className="max-w-xs font-mono uppercase placeholder:normal-case" maxLength={LINK_LIMITS.coupon} value={coupon} aria-invalid={!!couponError} onChange={(e) => setCoupon(e.target.value.toUpperCase())} />
        </Field>
      </Card>

      <Card title="Link">
        {link ? <>
          <p className="max-h-40 overflow-y-auto break-all rounded-md border bg-muted/50 p-3 font-mono text-xs" data-testid="checkout-link">{link}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success('Link disalin.'), () => toast.error('Link tidak bisa disalin. Pilih teksnya, lalu salin sendiri.'))}><Copy />Copy Teks</Button>
            <Button variant="outline" asChild><a href={link} target="_blank" rel="noopener noreferrer"><ExternalLink />Buka</a></Button>
          </div>
        </> : <p className="text-sm text-muted-foreground">{items.length ? 'Periksa jumlah barang di atas.' : 'Tambahkan barang dulu, lalu link muncul di sini.'}</p>}
        <p className="text-xs text-muted-foreground">Link tidak disimpan di sini. Menghapus produk atau variasi yang ada di link membuatnya tidak lengkap atau tidak berfungsi. Harga dan stok selalu dicek lagi saat checkout.</p>
      </Card>
    </div>
  </div>
}

/** Why a coupon would not work, or null: none typed, a good one, still checking, or no right to see discounts. */
function useCouponCheck(code: string): string | null {
  const check = code !== '' && allowed('discount.view')
  const { data } = useQuery<ListPage<StoredDiscount>>({ queryKey: [`/api/admin/shopkit/discounts?size=100&q=${encodeURIComponent(code)}`], enabled: check })
  if (!check || !data) return null
  const discount = data.items.find((d) => d.code === code)
  if (!discount) return 'Kupon ini tidak ada. Link tetap bisa dipakai, tetapi tanpa potongan.'
  const status = discountStatus(discount, Date.now()).label
  return status === 'Aktif' ? null : `Kupon ini sedang tidak berlaku (${status}).`
}
