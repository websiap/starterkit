/** @jsxImportSource react */
// `/checkout`: Data Pembeli → Pengiriman → Pembayaran on one page, with the order summary beside it. The server
// prices everything again when the order is made; this page shows what it will charge.
import { openPayment } from './online'
import { ONLINE_MIN, PAYMENT_METHODS, type DisplayPaymentMethod } from '../payment'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { Checkbox } from '@/ui/components/checkbox'
import { Input } from '@/ui/components/input'
import { Label } from '@/ui/components/label'
import { Textarea } from '@/ui/components/textarea'
import { cn } from '@/ui/utils'
import type { PricedCart, PricedLine } from '../cart-pricing'
import type { AppliedDiscount } from '../discounts'
import type { Account, CustomerAddress } from '../customer'
import { formatNumber, preorderLabel, rupiah } from '../format'
import { ABANDONED_KEEP_DAYS } from '../abandoned-cart'
import { BUYER_LIMITS, type CheckoutPreview, type OrderCreated } from '../order'
import type { District } from '../region-data'
import type { ShippingOption } from '../shipping'
import { campaignSearch, parseCheckoutLink } from '../checkout-link'
import { readCart, writeCart, type CartLine } from './cart'
import { DistrictSearch } from './DistrictSearch'
import { itemId, CHOICE_KEY, readChoice } from '../tracking'
import { AFFILIATE_STORAGE_KEY, COUPON_INPUT_MAX, parseAffiliateClicks, type AffiliateClick } from '../affiliate-contract'
import { isLeaving, leave, track } from './track'
import { useTurnstile } from './turnstile'

import { BUYER_KEY, clearBuyerStorage, clearSignedInFlag, markSignedIn, wasSignedIn } from './buyer-storage'
type Form = { email: string; name: string; phone: string; district: District | null; address: string; postalCode: string; dropship: boolean; dropName: string; dropPhone: string; note: string; newsletter: boolean }
const EMPTY_BUYER: Form = { email: '', name: '', phone: '', district: null, address: '', postalCode: '', dropship: false, dropName: '', dropPhone: '', note: '', newsletter: false }
/** This browser's Checkout Tertinggal record (abandoned-cart.ts). */
const ABANDONED_KEY = 'shopkit.abandoned'

/** Records the checkout in progress, so staff (and one reminder email) can follow up if no order comes. Best effort. */
function recordAbandoned(form: { email: string; name: string; phone: string }, lines: CartLine[]) {
  void fetch('/api/shopkit/checkout/abandoned', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: localStorage.getItem(ABANDONED_KEY), email: form.email, name: form.name, phone: form.phone, lines }) })
    .then((r) => (r.ok ? r.json() as Promise<{ token: string | null }> : null))
    .then((answer) => { if (!answer) return; if (answer.token) localStorage.setItem(ABANDONED_KEY, answer.token); else localStorage.removeItem(ABANDONED_KEY) })
    .catch(() => undefined)
}

/** A Checkout Tertinggal link: puts the cart and contact back in this browser, then opens Checkout. */
export function RecoverCart({ data }: { data: { token: string; lines: CartLine[]; email: string; name: string; phone: string } }) {
  useEffect(() => {
    writeCart(data.lines)
    let saved: Record<string, unknown> = {}
    try { saved = JSON.parse(localStorage.getItem(BUYER_KEY) ?? '{}') as Record<string, unknown> } catch { /* start fresh */ }
    const contact = Object.fromEntries(Object.entries({ email: data.email, name: data.name, phone: data.phone }).filter(([, v]) => v))
    localStorage.setItem(BUYER_KEY, JSON.stringify({ ...saved, ...contact }))
    clearSignedInFlag()
    localStorage.setItem(ABANDONED_KEY, data.token)
    location.replace('/checkout')
  }, [data])
  return <p className="py-16 text-center text-muted-foreground">Menyiapkan keranjang…</p>
}
/** What is in the cart, as the tracking tags are told. */
const bought = (cart: PricedCart) => cart.lines.filter((l) => !l.problem).map((l) => ({ id: itemId(l.code, l.combo), name: l.name, quantity: l.qty, price: l.price }))

/** Reads recent affiliate link clicks from browser storage (never throws, respects Tolak consent). */
function readAffiliateClicks(): AffiliateClick[] {
  const mapEntries = (store: Storage) => {
    const arr = JSON.parse(store.getItem(AFFILIATE_STORAGE_KEY) ?? '[]') as unknown
    if (!Array.isArray(arr)) return []
    return arr.map((x) => (x && typeof x === 'object' ? { code: (x as { c?: unknown }).c, at: (x as { t?: unknown }).t } : null))
  }
  try {
    const choice = readChoice(localStorage.getItem(CHOICE_KEY), Date.now())
    if (choice === 'no') {
      localStorage.removeItem(AFFILIATE_STORAGE_KEY)
      return parseAffiliateClicks(mapEntries(sessionStorage))
    }
    return parseAffiliateClicks([...mapEntries(localStorage), ...mapEntries(sessionStorage)])
  } catch {
    try { return parseAffiliateClicks(mapEntries(sessionStorage)) } catch { return [] }
  }
}

const STEP_OF: Record<string, 1 | 2 | 3> = { shipping: 2, payment: 3, coupon: 3 }
const optionKey = (o: ShippingOption) => (o.pickup ? 'pickup' : o.courierId === null ? 'digital' : `courier:${o.courierId}`)

function savedBuyer(): Form {
  try { return { ...EMPTY_BUYER, ...JSON.parse(localStorage.getItem(BUYER_KEY) ?? '{}') as Partial<Form>, note: '' } } catch { return EMPTY_BUYER }
}

const addressForm = (f: Form, a: CustomerAddress): Form => ({ ...f, name: a.name || f.name, phone: a.phone || f.phone, address: a.address, postalCode: a.postalCode,
  district: { code: a.district, name: a.region.split(',')[0] ?? '', label: a.region, postalCodes: [] } })

const LINK_COUPON = 'shopkit.linkCoupon'

/**
 * `/checkout/new?p[0][id]=…` (Berdu's checkout links): the link's items replace the cart, its coupon is applied, and
 * Checkout opens. Items no longer sold show there as in any cart.
 */
export function CheckoutLink() {
  const [empty, setEmpty] = useState(false)
  useEffect(() => {
    const { lines, coupon } = parseCheckoutLink(location.search)
    if (!lines.length) { setEmpty(true); return }
    writeCart(lines)
    if (coupon) sessionStorage.setItem(LINK_COUPON, coupon)
    location.replace(`/checkout${campaignSearch(location.search)}`)
  }, [])
  if (!empty) return <p className="py-16 text-center text-muted-foreground">Menyiapkan keranjang…</p>
  return <div className="space-y-3 py-16 text-center">
    <p className="font-medium">Link checkout ini tidak berisi produk.</p>
    <a className="text-sm text-primary underline" href="/produk">Lihat produk</a>
  </div>
}

/** Paying from a PO List: the chosen lines instead of the cart, and the way back to them. */
export type PoCheckoutChoice = { code: string; lines: CartLine[]; onEdit: () => void }

export function CheckoutPage({ turnstileKey = '', po }: { turnstileKey?: string; po?: PoCheckoutChoice }) {
  const captcha = useTurnstile(turnstileKey)
  const [lines] = useState(() => po?.lines ?? readCart())
  const [form, setForm] = useState<Form>(savedBuyer)
  const [preview, setPreview] = useState<CheckoutPreview | null>(null)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [shipping, setShipping] = useState('')
  const [payment, setPayment] = useState<DisplayPaymentMethod | ''>('')
  const [useBalance, setUseBalance] = useState(false)
  const [checkoutKey, setCheckoutKey] = useState(() => crypto.randomUUID())
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState('')
  const set = <K extends keyof Form>(key: K, value: Form[K]) => { setForm((f) => ({ ...f, [key]: value })); setErrors(({ [key]: _, ...rest }) => rest) }
  // A signed-in customer: its email, name, phone, and first saved address fill the form; other addresses can be picked.
  const [account, setAccount] = useState<Account | null | undefined>(undefined)
  useEffect(() => {
    void fetch('/api/shopkit/account').then((r) => r.json() as Promise<{ account: Account | null }>).then(({ account: mine }) => {
      setAccount(mine)
      // The account wins over buyer details this browser remembers from an earlier checkout (maybe someone else's).
      if (!mine) {
        // Session ended/deleted since a customer was previously signed in: clear their saved buyer details.
        if (wasSignedIn()) {
          clearBuyerStorage()
          setForm(EMPTY_BUYER)
        }
        return
      }
      markSignedIn()
      const profile = { email: mine.email, name: `${mine.firstName} ${mine.lastName}`.trim(), phone: mine.phone }
      const first = mine.addresses[0]
      // Never inherit another person's remembered address/contact fields when signed in.
      setForm(first ? addressForm({ ...EMPTY_BUYER, ...profile }, first) : { ...EMPTY_BUYER, ...profile })
    }).catch(() => setAccount(null))
  }, [])

  // Kode kupon: `coupon` is the one applied (sent with the order), `couponText` what is typed.
  // A checkout link's coupon (`d`) arrives once, from the page that filled the cart.
  const [linked] = useState(() => { if (po) return ''; const code = sessionStorage.getItem(LINK_COUPON) ?? ''; sessionStorage.removeItem(LINK_COUPON); return code })
  const [coupon, setCoupon] = useState(linked)
  const [couponText, setCouponText] = useState(linked)
  const load = useCallback(async (district: string | null, choice: { shipping: string; payment: string; coupon: string; email: string; useBalance: boolean } = { shipping: '', payment: '', coupon: '', email: '', useBalance: false }) => {
    try {
      const response = await fetch('/api/shopkit/checkout/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines, district, ...choice, po: po?.code }) })
      if (response.status === 409) { setLoadError((await response.json() as { error: string }).error); return }
      if (!response.ok) throw new Error()
      const next = await response.json() as CheckoutPreview
      setPreview(next)
      setLoadError('')
      setShipping((current) => (next.options.some((o) => optionKey(o) === current) ? current : next.options.length === 1 ? optionKey(next.options[0]!) : ''))
      setPayment((current) => {
        if (current === 'balance') return next.balance?.canUseFull ? 'balance' : ''
        if (current && next.payments[current]) return current
        const avail = PAYMENT_METHODS.filter((m) => next.payments[m])
        return avail.length === 1 && !next.balance?.canUseFull ? avail[0]! : current
      })
      if (!next.balance || next.balance.canUseFull || !next.balance.allowPartial) setUseBalance(false)
    } catch { setLoadError('Gagal memuat checkout. Periksa koneksi, lalu muat ulang halaman.') }
  }, [lines, po?.code])
  const reload = () => load(form.district?.code ?? null, { shipping, payment, coupon, email: form.email, useBalance })
  useEffect(() => { void reload() }, [form.district?.code, shipping, payment, coupon, useBalance, load]) // eslint-disable-line react-hooks/exhaustive-deps

  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || !preview?.cart.ready) return
    opened.current = true
    track({ event: 'checkout', value: preview.cart.subtotal, items: bought(preview.cart) })
  }, [preview])

  if (lines.length === 0) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <p className="text-lg font-medium">Keranjang masih kosong</p>
    <Button asChild><a href="/produk">Lihat produk</a></Button>
  </div>
  if (!preview) return loadError ? <p role="alert" className="py-10 text-center text-destructive">{loadError}</p>
    : <p role="status" className="flex items-center justify-center gap-2 py-16 text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memuat checkout…</p>
  if (!preview.cart.ready) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <p className="text-lg font-medium">Ada produk yang perlu diperiksa</p>
    <p className="text-sm text-muted-foreground">{po ? 'Produk atau variasinya tidak lagi tersedia. Hubungi toko.' : 'Stok atau harganya berubah. Periksa keranjang, lalu lanjutkan checkout.'}</p>
    {po ? <Button onClick={po.onEdit}>Kembali ke jumlah</Button> : <Button asChild><a href="/keranjang">Buka keranjang</a></Button>}
  </div>

  // Said before the form: nobody should fill in an address the store cannot send to.
  if (!preview.delivers) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <p className="text-lg font-medium">Toko ini belum bisa mengirim barang</p>
    <p className="text-sm text-muted-foreground">Pengirimannya belum disiapkan, jadi pesanan belum bisa dibuat. Hubungi toko, atau coba lagi nanti.{!po && ' Isi keranjangmu tetap tersimpan.'}</p>
    {po ? <Button onClick={po.onEdit}>Kembali ke jumlah</Button> : <Button asChild><a href="/keranjang">Buka keranjang</a></Button>}
  </div>

  const option = preview.options.find((o) => optionKey(o) === shipping)
  const discount = preview.discounts.products + preview.discounts.shipping
  const total = preview.cart.subtotal - discount + (option?.cost ?? 0)
  const balanceApplied = preview.balance?.applied ?? 0
  const dueNow = option?.cost === null ? total : Math.max(0, total - balanceApplied)
  const couponError = coupon && preview.discounts.coupon?.code === coupon.toUpperCase() ? preview.discounts.coupon.error : null
  // Only digital products: no address, courier, or dropshipper; step 2 is skipped.
  const digitalOnly = preview.cart.digitalOnly

  function checkBuyer(): boolean {
    const e: Record<string, string> = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) e.email = 'Isi email yang benar.'
    if (!form.name.trim()) e.name = 'Isi nama penerima.'
    if (form.phone.replace(/\D/g, '').length < 9) e.phone = 'Isi nomor telepon/WhatsApp yang benar.'
    if (!digitalOnly && !form.district) e.district = 'Pilih kecamatan dari daftar.'
    if (!digitalOnly && form.address.trim().length < 5) e.address = 'Isi alamat lengkap (nama jalan, nomor rumah, RT/RW).'
    if (!digitalOnly && form.dropship && (!form.dropName.trim() || form.dropPhone.replace(/\D/g, '').length < 9)) e.dropshipper = 'Isi nama dan nomor telepon dropshipper.'
    setErrors(e)
    return Object.keys(e).length === 0
  }

  async function submit() {
    if (isLeaving()) return
    if (!checkBuyer()) { setStep(1); return }
    if (!option) { setErrors({ shipping: 'Pilih metode pengiriman.' }); setStep(2); return }
    if (!payment) { setErrors({ payment: 'Pilih metode pembayaran.' }); setStep(3); return }
    setBusy(true)
    try {
      const { note, newsletter, dropship, dropName, dropPhone, ...buyer } = form
      // Only guests keep buyer details in localStorage across visits; signed-in accounts load their own profile.
      if (!account) localStorage.setItem(BUYER_KEY, JSON.stringify({ ...buyer, dropship, dropName, dropPhone, newsletter }))
      const response = await fetch('/api/shopkit/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        ...buyer, district: digitalOnly ? '' : form.district!.code, address: digitalOnly ? '' : buyer.address, note, newsletter,
        dropshipper: dropship && !digitalOnly ? { name: dropName, phone: dropPhone } : null,
        lines, shipping, payment, expectedTotal: total, coupon: couponError ? '' : coupon,
        ...(!po ? (() => { const affiliateClicks = readAffiliateClicks(); return affiliateClicks.length ? { affiliateClicks } : {} })() : {}),
        ...(payment === 'balance' || useBalance ? {
          useBalance: payment !== 'balance' && useBalance,
          seenBalance: preview!.balance?.available,
          checkoutKey,
        } : {}),
        ...(captcha.enabled ? { turnstile: captcha.token } : {}),
        ...(po ? { po: po.code } : { abandoned: localStorage.getItem(ABANDONED_KEY) ?? undefined }),
      }) })
      const body = await response.json().catch(() => ({})) as Partial<OrderCreated> & { errors?: Record<string, string>; error?: string; cart?: PricedCart }
      if (response.status === 201 && body.url) { if (!po) { writeCart([]); localStorage.removeItem(ABANDONED_KEY) }
        // Straight on to Duitku; when that fails, the invoice has Bayar Sekarang.
        track({ event: 'payment', value: total, items: bought(preview!.cart) })
        const pay = payment === 'online' && option.cost !== null ? await openPayment(body.number!, body.secret!).catch(() => null) : null
        leave(pay ?? body.url)
        return
      }
      captcha.reset()
      setCheckoutKey(crypto.randomUUID())
      if (body.errors) {
        setErrors(body.errors)
        setStep(Math.min(...Object.keys(body.errors).map((k) => STEP_OF[k] ?? 1)) as 1 | 2 | 3)
        toast.error('Periksa isian yang ditandai.')
      } else {
        toast.error(body.error ?? 'Gagal membuat pesanan. Coba lagi.')
        if (response.status === 409) await reload()
      }
    } catch { toast.error('Gagal membuat pesanan. Periksa koneksi, lalu coba lagi.') } finally { setBusy(false) }
  }

  const couponBox = <div className="space-y-2 border-t pt-3">
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setCoupon(couponText.trim()); setErrors(({ coupon: _, ...rest }) => rest) }}>
      <Input aria-label="Kode kupon" placeholder="Kode kupon" className="h-9 uppercase" maxLength={COUPON_INPUT_MAX} value={couponText} onChange={(e) => setCouponText(e.target.value)} />
      <Button type="submit" variant="outline" size="sm" className="h-9" disabled={!couponText.trim()}>Pakai</Button>
    </form>
    {(couponError || errors.coupon) && <p className="text-xs text-destructive" role="alert">{couponError ?? errors.coupon}</p>}
    {coupon && !couponError && <p className="flex items-center justify-between text-xs"><span className="text-primary">Kupon {coupon.toUpperCase()} dipakai.</span>
      <button type="button" className="text-muted-foreground hover:underline" onClick={() => { setCoupon(''); setCouponText('') }}>Hapus</button></p>}
    {preview.coupons.length > 0 && <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">Kupon yang bisa dipakai:</p>
      {preview.coupons.map((c) => {
        const chosen = coupon.toUpperCase() === c.code
        return <button key={c.code} type="button" aria-pressed={chosen} onClick={() => { const next = chosen ? '' : c.code; setCoupon(next); setCouponText(next) }}
          className={cn('flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted', chosen && 'border-primary ring-1 ring-primary')}>
          <span className={cn('grid size-4 shrink-0 place-items-center rounded-full border', chosen && 'border-primary')}>{chosen && <span className="size-2 rounded-full bg-primary" />}</span>
          <span className="min-w-0 flex-1"><span className="block font-medium">{c.code}</span><span className="block text-xs text-muted-foreground">{c.name}</span></span>
        </button>
      })}
    </div>}
  </div>
  const summary = <Summary cart={preview.cart} gifts={preview.gifts} discounts={preview.discounts.applied} option={option} total={total} balanceApplied={balanceApplied} dueNow={dueNow} coupon={couponBox} onEdit={po?.onEdit}
    uniqueCodeMode={(payment === 'transfer' || (!payment && preview.payments.transfer && !preview.balance?.canUseFull)) ? preview.payments.uniqueCode : 'off'} />
  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
    <details className="rounded-xl border bg-card lg:hidden">
      <summary className="flex cursor-pointer items-center justify-between p-4 text-sm font-medium">Ringkasan pesanan<span className="tabular-nums">{rupiah(total)}</span></summary>
      <div className="border-t p-4">{summary}</div>
    </details>
    <div className="space-y-4">
      <Step n={1} title="Data Pembeli" step={step} done={step > 1} onEdit={() => setStep(1)}
        brief={<>{form.name} · {form.phone}<br />{digitalOnly ? form.email : <>{form.address}, {form.district?.label}{form.postalCode && ` ${form.postalCode}`}</>}</>}>
        {digitalOnly && <p className="mb-4 rounded-md bg-muted px-3 py-2 text-sm">Semua produkmu digital: tidak perlu alamat. {preview.emailed ? 'File dan link dikirim ke email ini dan tampil di halaman invoice setelah pembayaran diterima.' : 'File dan link tampil di halaman invoice setelah pembayaran diterima.'}</p>}
        {account === null && !digitalOnly && <p className="mb-4 text-sm text-muted-foreground">Sudah punya akun? <a className="text-primary hover:underline" href="/akun/masuk?next=/checkout">Masuk</a> untuk memakai alamat tersimpan.</p>}
        {!digitalOnly && account && account.addresses.length > 0 && <div className="mb-4 space-y-2">
          <p className="text-sm font-medium">Alamat tersimpan</p>
          <div className="flex flex-wrap gap-2">{account.addresses.map((a) => {
            const chosen = form.district?.code === a.district && form.address === a.address
            return <button key={a.id} type="button" aria-pressed={chosen} onClick={() => { setForm((f) => addressForm(f, a)); setErrors({}) }}
              className={cn('max-w-64 rounded-lg border px-3 py-2 text-left text-sm hover:bg-muted', chosen && 'border-primary ring-1 ring-primary')}>
              <span className="block font-medium">{a.name}</span><span className="block truncate text-muted-foreground">{a.address}, {a.region.split(',')[0]}</span>
            </button>
          })}</div>
        </div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <F id="email" label="Email" error={errors.email} className="sm:col-span-2" hint={preview.emailed ? 'Invoice dikirim ke email ini.' : 'Toko ini tidak mengirim invoice lewat email. Setelah memesan, simpan alamat halaman invoice untuk melihat status pesananmu.'}>
            <Input id="email" type="email" autoComplete="email" maxLength={BUYER_LIMITS.email} value={form.email} onChange={(e) => set('email', e.target.value)} aria-invalid={!!errors.email || undefined} />
          </F>
          <F id="name" label={digitalOnly ? 'Nama' : 'Nama penerima'} error={errors.name}><Input id="name" autoComplete="name" maxLength={BUYER_LIMITS.name} value={form.name} onChange={(e) => set('name', e.target.value)} aria-invalid={!!errors.name || undefined} /></F>
          <F id="phone" label="Telepon (WhatsApp)" error={errors.phone}><Input id="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={BUYER_LIMITS.phone} value={form.phone} onChange={(e) => set('phone', e.target.value)} aria-invalid={!!errors.phone || undefined} /></F>
          {!digitalOnly && <>
          <F id="district" label="Kecamatan, Kota, Provinsi" error={errors.district} className="sm:col-span-2">
            <DistrictSearch id="district" value={form.district} invalid={!!errors.district} onChange={(district) => { set('district', district); set('postalCode', district?.postalCodes.length === 1 ? district.postalCodes[0]! : '') }} />
          </F>
          <F id="address" label="Alamat" error={errors.address} className="sm:col-span-2">
            <Textarea id="address" rows={2} autoComplete="street-address" maxLength={BUYER_LIMITS.address} placeholder="Nama jalan, nomor rumah, RT/RW, patokan" value={form.address} onChange={(e) => set('address', e.target.value)} aria-invalid={!!errors.address || undefined} />
          </F>
          <F id="postalCode" label="Kode Pos" error={errors.postalCode}>
            <select id="postalCode" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs" value={form.postalCode} onChange={(e) => set('postalCode', e.target.value)} disabled={!form.district}>
              <option value="">Tidak tahu</option>
              {form.district?.postalCodes.map((code) => <option key={code} value={code}>{code}</option>)}
            </select>
          </F>
          <div className="space-y-3 sm:col-span-2">
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={form.dropship} onCheckedChange={(on) => set('dropship', on === true)} />Kirim sebagai dropshipper</label>
            {form.dropship && <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
              <F id="dropName" label="Nama pengirim"><Input id="dropName" maxLength={BUYER_LIMITS.name} value={form.dropName} onChange={(e) => set('dropName', e.target.value)} /></F>
              <F id="dropPhone" label="Telepon pengirim"><Input id="dropPhone" type="tel" maxLength={BUYER_LIMITS.phone} value={form.dropPhone} onChange={(e) => set('dropPhone', e.target.value)} /></F>
              {errors.dropshipper && <p className="text-sm text-destructive sm:col-span-2" role="alert">{errors.dropshipper}</p>}
            </div>}
          </div>
          </>}
          <F id="note" label="Catatan (opsional)" error={errors.note} className="sm:col-span-2">
            <Textarea id="note" rows={2} maxLength={BUYER_LIMITS.note} value={form.note} onChange={(e) => set('note', e.target.value)} />
          </F>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={form.newsletter} onCheckedChange={(on) => set('newsletter', on === true)} />Kabari saya promo dan produk baru lewat email</label>
        </div>
        {!po && <p id="keep-note" className="mt-5 text-xs text-muted-foreground">Kalau pesanan ini tidak selesai, nama, email, telepon, dan isi keranjangmu disimpan toko selama {ABANDONED_KEEP_DAYS} hari sejak tombol ini ditekan, supaya toko bisa menghubungimu.</p>}
        <Button type="button" size="lg" aria-describedby={po ? undefined : 'keep-note'} className="mt-3 w-full sm:w-auto" onClick={() => { if (checkBuyer()) { if (!po) recordAbandoned(form, lines); setStep(digitalOnly ? 3 : 2) } }}>{digitalOnly ? 'Lanjut ke Pembayaran' : 'Lanjut ke Pengiriman'}</Button>
      </Step>

      {!digitalOnly && <Step n={2} title="Pengiriman" step={step} done={step > 2} onEdit={() => setStep(2)} brief={option ? `${option.name}${option.estimate ? ` · ${option.estimate}` : ''}` : ''}>
        {preview.options.length === 0
          ? <p className="text-sm text-muted-foreground">Belum ada pengiriman ke kecamatan ini. Hubungi toko untuk bantuan.</p>
          : <div role="radiogroup" aria-label="Metode pengiriman" className="space-y-2">{preview.options.map((o) => <Choice key={optionKey(o)} checked={shipping === optionKey(o)} onSelect={() => { setShipping(optionKey(o)); setErrors(({ shipping: _, ...r }) => r) }}
            title={o.name} note={[o.estimate, o.note].filter(Boolean).join(' · ')} image={o.image}
            right={o.cost === null ? <span className="text-xs text-muted-foreground">Dihitung oleh staf</span> : o.cost === 0 ? 'Gratis' : rupiah(o.cost)} />)}</div>}
        {option?.cost === null && <p className="mt-3 rounded-md bg-muted px-3 py-2 text-sm">Ongkos kirim dihitung oleh staf setelah pesanan dibuat. Totalnya tampil di halaman invoice, jadi simpan alamat halaman itu.</p>}
        {errors.shipping && <p className="mt-2 text-sm text-destructive" role="alert">{errors.shipping}</p>}
        <Button type="button" size="lg" className="mt-5 w-full sm:w-auto" disabled={!option} onClick={() => setStep(3)}>Lanjut ke Pembayaran</Button>
      </Step>}

      <Step n={3} label={digitalOnly ? 2 : 3} title="Pembayaran" step={step} done={false} onEdit={() => setStep(3)} brief="">
        {preview.balance && preview.balance.available > 0 && option?.cost !== null && !preview.balance.canUseFull && preview.balance.allowPartial && (
          <label className="mb-3 flex cursor-pointer items-start gap-2.5 rounded-lg border bg-muted/40 p-3 text-sm">
            <Checkbox className="mt-0.5" checked={useBalance} onCheckedChange={(on) => { setUseBalance(on === true); setCheckoutKey(crypto.randomUUID()) }} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">Gunakan saldo {rupiah(preview.balance.available)}</span>
              <span className="block text-xs text-muted-foreground">Sisa bayar setelah dipotong saldo: {rupiah(Math.max(0, total - preview.balance.available))}.</span>
            </span>
          </label>
        )}
        {preview.balance && preview.balance.available > 0 && option?.cost === null && (
          <p className="mb-3 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">Saldo belum bisa dipakai kalau ongkir dihitung staf.</p>
        )}
        {preview.balance?.error && <p className="mb-3 text-xs text-destructive" role="alert">{preview.balance.error}</p>}
        <div role="radiogroup" aria-label="Metode pembayaran" className="space-y-2">
          {preview.balance?.canUseFull && option?.cost !== null && <Choice checked={payment === 'balance'} onSelect={() => { setPayment('balance'); setUseBalance(false); setCheckoutKey(crypto.randomUUID()) }} title="Saldo" note="Langsung lunas tanpa kode unik." right={rupiah(preview.balance.available)} />}
          {preview.payments.online && <Choice checked={payment === 'online'} onSelect={() => setPayment('online')} title="Pembayaran Online" note={dueNow < ONLINE_MIN && option?.cost !== null ? `Minimal ${rupiah(ONLINE_MIN)}.` : 'QRIS, virtual account, atau e-wallet. Terkonfirmasi otomatis.'} />}
          {preview.payments.transfer && <Choice checked={payment === 'transfer'} onSelect={() => setPayment('transfer')} title="Transfer Bank" note="Rekening tujuan tampil di halaman invoice setelah pesanan dibuat." />}
          {preview.payments.cod && <Choice checked={payment === 'cod'} onSelect={() => setPayment('cod')} title="Bayar di Tempat" note={preview.payments.codNote} />}
          {!preview.balance?.canUseFull && !PAYMENT_METHODS.some((m) => preview.payments[m]) && <p className="text-sm text-muted-foreground">Toko belum menyiapkan metode pembayaran.</p>}
        </div>
        {errors.payment && <p className="mt-2 text-sm text-destructive" role="alert">{errors.payment}</p>}
        {captcha.enabled && <div className="mt-5 space-y-1.5">
          <div ref={captcha.ref} className="min-h-[65px]" />
          {!captcha.token && <p className="text-xs text-muted-foreground">Menunggu verifikasi keamanan…</p>}
        </div>}
        <Button type="button" size="lg" className="mt-5 h-12 w-full" disabled={busy || !payment || !!preview.balance?.error || (captcha.enabled && !captcha.token)} onClick={() => void submit()}>
          {busy ? <><Loader2 className="animate-spin" />Membuat pesanan…</> : payment === 'balance' ? `Bayar dengan Saldo · ${rupiah(total)}` : balanceApplied > 0 ? `Buat Pesanan · Sisa ${rupiah(dueNow)}` : `Buat Pesanan · ${rupiah(total)}`}
        </Button>
      </Step>
    </div>
    <aside className="hidden lg:sticky lg:top-24 lg:block lg:self-start"><div className="rounded-xl border bg-card p-5">{summary}</div></aside>
  </div>
}

function Step({ n, label = n, title, step, done, onEdit, brief, children }: { n: 1 | 2 | 3; label?: number; title: string; step: number; done: boolean; onEdit: () => void; brief: ReactNode; children: ReactNode }) {
  const open = step === n
  return <section className={cn('rounded-xl border bg-card', open && 'ring-1 ring-primary/30')} aria-labelledby={`step-${n}`}>
    <header className="flex items-center gap-3 p-4">
      <span className={cn('grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold', done ? 'bg-primary text-primary-foreground' : open ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground')}>{done ? <Check className="size-4" /> : label}</span>
      <h2 id={`step-${n}`} className={cn('flex-1 font-semibold', !open && !done && 'text-muted-foreground')}>{title}</h2>
      {done && <Button type="button" variant="ghost" size="sm" onClick={onEdit}>Ubah</Button>}
    </header>
    {done && !open && brief && <p className="-mt-2 px-4 pb-4 pl-14 text-sm text-muted-foreground">{brief}</p>}
    {open && <div className="border-t p-4 sm:p-5">{children}</div>}
  </section>
}

function F({ id, label, error, hint, className, children }: { id: string; label: string; error?: string; hint?: string; className?: string; children: ReactNode }) {
  return <div className={cn('space-y-1.5', className)}>
    <Label htmlFor={id}>{label}</Label>{children}
    {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
}

function Choice({ checked, onSelect, title, note, right, image }: { checked: boolean; onSelect: () => void; title: string; note?: string; right?: ReactNode; image?: string | null }) {
  return <button type="button" role="radio" aria-checked={checked} onClick={onSelect}
    className={cn('flex w-full items-center gap-3 rounded-lg border p-3 text-left transition', checked ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:border-foreground/30')}>
    <span className={cn('grid size-4 shrink-0 place-items-center rounded-full border', checked && 'border-primary')}>{checked && <span className="size-2 rounded-full bg-primary" />}</span>
    {image && <img src={`/media/${image}`} alt="" className="size-8 rounded object-cover" />}
    <span className="min-w-0 flex-1"><span className="block text-sm font-medium">{title}</span>{note && <span className="block text-xs text-muted-foreground">{note}</span>}</span>
    {right && <span className="shrink-0 text-sm font-medium tabular-nums">{right}</span>}
  </button>
}

function Summary({ cart, gifts, discounts, option, total, balanceApplied, dueNow, uniqueCodeMode, coupon, onEdit }: {
  cart: PricedCart; gifts: PricedLine[]; discounts: AppliedDiscount[]; option: ShippingOption | undefined; total: number; balanceApplied: number; dueNow: number; uniqueCodeMode: 'add' | 'subtract' | 'off'; coupon: ReactNode; onEdit?: () => void
}) {
  return <div className="space-y-4">
    <h2 className="hidden font-semibold lg:block">Ringkasan</h2>
    <ul className="space-y-3">{cart.lines.map((line, i) => <li key={i} className="flex gap-3 text-sm">
      <span className="size-12 shrink-0 overflow-hidden rounded-md border bg-muted">{line.image && <img src={`/media/${line.image}`} alt="" className="size-full object-cover" />}</span>
      <span className="min-w-0 flex-1"><span className="line-clamp-2">{line.name}</span>
        <span className="block text-xs text-muted-foreground">{[line.bundle && `Paket ${line.bundle.name}`, line.variant, `${line.qty} × ${rupiah(line.price)}`].filter(Boolean).join(' · ')}</span>
        {line.preorder && <span className="block text-xs font-medium text-amber-700 dark:text-amber-400">Pre Order · {preorderLabel(line.preorder)}</span>}</span>
      <span className="tabular-nums">{rupiah(line.subtotal)}</span>
    </li>)}
    {gifts.map((line) => <li key={`gift:${line.code}`} className="flex gap-3 text-sm">
      <span className="size-12 shrink-0 overflow-hidden rounded-md border bg-muted">{line.image && <img src={`/media/${line.image}`} alt="" className="size-full object-cover" />}</span>
      <span className="min-w-0 flex-1"><span className="line-clamp-2">{line.name}</span>
        <span className="block text-xs text-muted-foreground">{[line.variant, `${line.qty} × bonus`].filter(Boolean).join(' · ')}</span></span>
      <span className="font-medium text-primary">Gratis</span>
    </li>)}</ul>
    {cart.preorder && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">Pesanan ini berisi produk pre-order: dibayar penuh sekarang, dan {cart.lines.some((l) => !l.preorder) ? 'semua produk dikirim bersamaan' : 'dikirim'} setelah produk pre-order siap.</p>}
    {onEdit ? <button type="button" onClick={onEdit} className="text-xs text-primary hover:underline">Ubah jumlah</button> : <a href="/keranjang" className="inline-block text-xs text-primary hover:underline">Ubah keranjang</a>}
    {coupon}
    <dl className="space-y-1.5 border-t pt-3 text-sm">
      <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal ({cart.count} item)</dt><dd className="tabular-nums">{rupiah(cart.subtotal)}</dd></div>
      {!cart.digitalOnly && <div className="flex justify-between"><dt className="text-muted-foreground">Ongkos kirim <span className="text-xs">({formatNumber(Math.round(cart.grams / 10) / 100)} kg)</span></dt>
        <dd className="tabular-nums">{!option ? '–' : option.cost === null ? 'Dihitung staf' : option.cost === 0 ? 'Gratis' : rupiah(option.cost)}</dd></div>}
      {discounts.filter((d) => d.amount > 0).map((d) => <div key={d.id} className="flex justify-between gap-3 text-primary">
        <dt>{d.shipping ? 'Diskon ongkir' : 'Diskon'}: {d.name}</dt><dd className="tabular-nums">−{rupiah(d.amount)}</dd></div>)}
      <div className="flex justify-between border-t pt-2 text-base font-semibold"><dt>Total</dt><dd className="tabular-nums">{rupiah(total)}</dd></div>
      {balanceApplied > 0 && <>
        <div className="flex justify-between text-primary"><dt>Saldo dipakai</dt><dd className="tabular-nums">−{rupiah(balanceApplied)}</dd></div>
        <div className="flex justify-between font-semibold"><dt>Sisa bayar</dt><dd className="tabular-nums">{rupiah(dueNow)}</dd></div>
      </>}
    </dl>
    {uniqueCodeMode !== 'off' && <p className="text-xs text-muted-foreground">
      {uniqueCodeMode === 'subtract' ? 'Kode unik dikurangkan dari total transfer di halaman invoice.' : 'Kode unik ditambahkan pada total transfer di halaman invoice.'}
    </p>}
  </div>
}
