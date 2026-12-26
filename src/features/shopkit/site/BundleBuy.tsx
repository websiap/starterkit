/** @jsxImportSource react */
import { useEffect, useState } from 'react'
import { ImageIcon, Minus, Plus, ShoppingCart } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { bundleTotal, type StoreBundle } from '../bundle'
import { priceRange, rupiah } from '../format'
import { optionAvailable, selection, type StoreProduct } from '../picker'
import { addBundleToCart } from './cart'
import { isLeaving, leave, track } from './track'

type Pick = { on: boolean; code: string | null; chosen: (number | null)[] }
const fresh = (p: StoreProduct): Pick['chosen'] => p.groups.map((g) => (g.options.length === 1 ? g.options[0]!.ref : null))
const sellable = (p: StoreProduct) => { const s = selection(p, p.groups.map(() => null), p.minQty); return s.combo === null ? s.min !== null : !!s.buyable }

/** The bundle page's buy box: one product (and its variation) per group, then the price of the whole bundle. */
export function BundleBuy({ bundle }: { bundle: StoreBundle }) {
  const [picks, setPicks] = useState<Pick[]>(() => bundle.groups.map((g) => {
    const first = g.products.find(sellable)
    return { on: g.optional !== 'unchecked' && !!first, code: first?.code ?? null, chosen: first ? fresh(first) : [] }
  }))
  const [wanted, setWanted] = useState(1)
  const [missing, setMissing] = useState(false)
  const productOf = (g: number) => bundle.groups[g]!.products.find((p) => p.code === picks[g]!.code)
  const set = (g: number, change: Partial<Pick>) => { setPicks((all) => all.map((p, i) => (i === g ? { ...p, ...change } : p))); setMissing(false) }

  const active = picks.flatMap((p, g) => { const product = p.on ? productOf(g) : undefined; return product ? [{ g, product, chosen: p.chosen }] : [] })
  const unavailable = bundle.groups.some((g, i) => g.optional === 'no' && !picks[i]!.code)
  const minQty = Math.max(1, ...active.map((a) => a.product.minQty))
  const max = Math.min(...active.map(({ product, chosen }) => {
    const { stock } = selection(product, chosen, 1)
    return Math.min(product.maxQty ?? Infinity, product.trackStock && !product.allowBackorder && stock != null ? stock : Infinity)
  }))
  const qty = Math.max(minQty, Math.min(wanted, max))
  const priced = active.map((a) => ({ ...a, s: selection(a.product, a.chosen, qty) }))
  const complete = priced.length > 0 && priced.every((a) => a.s.combo)
  const soldOut = unavailable || max < minQty || priced.some((a) => a.s.combo && !a.s.buyable)
  const sum = (of: (s: (typeof priced)[number]['s']) => number) => priced.reduce((total, a) => total + of(a.s), 0)
  const cost = (value: number) => bundleTotal(bundle.priceType, bundle.priceValue, value)
  const low = cost(sum((s) => s.price ?? s.min ?? 0))
  const high = cost(sum((s) => s.price ?? s.max ?? 0))
  const normal = complete ? sum((s) => s.price ?? 0) : 0

  // The services see the bundle as one item, under its own code.
  const tell = (event: 'view' | 'cart', quantity: number) => track({ event, value: low * quantity, items: [{ id: bundle.code, name: bundle.name, quantity, price: low }] })
  useEffect(() => tell('view', 1), []) // eslint-disable-line react-hooks/exhaustive-deps

  function buy(go: boolean) {
    if (!complete) {
      setMissing(true)
      toast.error(`Lengkapi pilihan ${priced.filter((a) => !a.s.combo).map((a) => bundle.groups[a.g]!.name).join(' dan ')} dulu.`)
      return
    }
    if (isLeaving()) return
    addBundleToCart(bundle.code, priced.map((a) => ({ group: a.g, code: a.product.code, combo: a.s.combo! })), qty)
    tell('cart', qty)
    if (go) { leave('/keranjang'); return }
    toast.success('Masuk keranjang.', { description: `${bundle.name} · ${qty} paket`, action: { label: 'Lihat', onClick: () => { window.location.href = '/keranjang' } } })
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <p className="text-2xl font-semibold">{complete ? rupiah(low) : priceRange(low, high)}</p>
      {normal > low && <>
        <p className="text-muted-foreground line-through">{rupiah(normal)}</p>
        <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">Hemat {rupiah(normal - low)}</span>
      </>}
    </div>

    {bundle.groups.map((group, g) => {
      const pick = picks[g]!
      const product = productOf(g)
      if (!group.products.length) return null
      return <fieldset key={g} className="space-y-3 rounded-xl border p-4">
        <legend className="px-1 text-sm font-medium">
          {group.optional === 'no' ? group.name : <label className="flex items-center gap-2">
            <input type="checkbox" className="size-4 accent-primary" checked={pick.on} disabled={!pick.code} onChange={(e) => set(g, { on: e.target.checked })} />
            {group.name} <span className="font-normal text-muted-foreground">(opsional)</span></label>}
        </legend>
        {(group.optional === 'no' || pick.on) && <>
          <div role="radiogroup" aria-label={group.name} className="grid gap-2 sm:grid-cols-2">{group.products.map((p) => {
            const on = pick.code === p.code
            const ok = sellable(p)
            const range = selection(p, p.groups.map(() => null), p.minQty)
            return <button key={p.code} type="button" role="radio" aria-checked={on} disabled={!ok} onClick={() => set(g, { code: p.code, chosen: fresh(p) })}
              className={cn('flex items-center gap-3 rounded-lg border p-2 text-left text-sm transition', on ? 'border-primary bg-primary/5 ring-1 ring-primary' : 'hover:border-foreground/40', !ok && 'cursor-not-allowed opacity-50')}>
              <span className="size-12 shrink-0 overflow-hidden rounded-md bg-muted">{p.images[0] ? <img src={`/media/${p.images[0]}`} alt="" className="size-full object-cover" />
                : <span className="grid size-full place-items-center text-muted-foreground/50"><ImageIcon className="size-4" /></span>}</span>
              <span className="min-w-0"><span className="line-clamp-2">{p.name}</span><span className="block text-xs text-muted-foreground">{ok ? priceRange(range.price ?? range.min, range.price ?? range.max) : 'Stok habis'}</span></span>
            </button>
          })}</div>
          {product?.groups.map((v, vi) => <div key={v.name} className="space-y-2">
            <p className={cn('text-sm', missing && pick.chosen[vi] === null ? 'text-destructive' : 'text-muted-foreground')}>{v.name}</p>
            <div className="flex flex-wrap gap-2">{v.options.map((option) => {
              const on = pick.chosen[vi] === option.ref
              const ok = optionAvailable(product, pick.chosen, vi, option.ref)
              return <button key={option.ref} type="button" aria-pressed={on} disabled={!ok && !on}
                onClick={() => set(g, { chosen: pick.chosen.map((value, i) => (i === vi ? (on ? null : option.ref) : value)) })}
                className={cn('min-h-9 min-w-11 rounded-lg border px-3 text-sm transition', on ? 'border-primary bg-primary/10 font-medium text-primary ring-1 ring-primary' : 'hover:border-foreground/40',
                  !ok && 'cursor-not-allowed text-muted-foreground line-through opacity-50')}>{option.name}</button>
            })}</div>
          </div>)}
        </>}
      </fieldset>
    })}

    <div className="flex items-center gap-4">
      <div className="flex items-center rounded-lg border">
        <Button type="button" variant="ghost" size="icon" className="size-10" aria-label="Kurangi" disabled={qty <= minQty} onClick={() => setWanted(qty - 1)}><Minus /></Button>
        <span className="w-12 text-center text-sm tabular-nums" aria-label="Jumlah">{qty}</span>
        <Button type="button" variant="ghost" size="icon" className="size-10" aria-label="Tambah" disabled={qty >= max} onClick={() => setWanted(qty + 1)}><Plus /></Button>
      </div>
      {soldOut && <p className="text-sm font-medium text-destructive">{unavailable ? 'Paket ini sedang tidak tersedia' : 'Stok pilihan ini habis'}</p>}
    </div>

    <div className="buy-bar fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
      <Button type="button" size="lg" variant="outline" className="h-12 flex-1 px-2 has-[>svg]:px-2 sm:has-[>svg]:px-4" disabled={soldOut} onClick={() => buy(false)}><ShoppingCart />Tambah ke Keranjang</Button>
      <Button type="button" size="lg" className="h-12 flex-1 px-2 sm:px-6" disabled={soldOut} onClick={() => buy(true)}>Beli Sekarang</Button>
    </div>
  </div>
}
