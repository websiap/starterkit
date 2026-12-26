/** @jsxImportSource react */
import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus, ShoppingCart } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/ui/components/button'
import { cn } from '@/ui/utils'
import { minimumTotal, preorderLabel, priceRange, rupiah } from '../format'
import { optionAvailable, selection, type StoreProduct } from '../picker'
import { matches } from '../pricing'
import { itemId } from '../tracking'
import { addToCart } from './cart'
import { isLeaving, leave, track } from './track'

/** The product page's buy box: variation buttons, price and stock for the choice, quantity, and the two buy buttons. */
export function ProductBuy({ product, start }: { product: StoreProduct; start: (number | null)[] }) {
  const [chosen, setChosen] = useState(start)
  const [qty, setQty] = useState(product.minQty)
  const [missing, setMissing] = useState(false)
  const picked = selection(product, chosen, qty)
  const limited = product.trackStock && !product.allowBackorder
  const max = Math.min(product.maxQty ?? Infinity, limited && picked.stock != null ? picked.stock : Infinity)
  const maxQty = Number.isFinite(max) ? max : null
  const tiers = useMemo(() => picked.combo
    ? product.priceRules.filter((r) => r.minQty > 1 && matches(r.opts, picked.combo!)).sort((a, b) => a.minQty - b.minQty)
      .filter((r, i, all) => all.findIndex((x) => x.minQty === r.minQty) === i)
    : [], [picked.combo?.join(), product.priceRules])

  useEffect(() => {
    const price = picked.price ?? picked.min ?? 0
    track({ event: 'view', value: price, group: !picked.combo, items: [{ id: itemId(product.code, picked.combo ?? []), name: product.name, quantity: 1, price }] })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function choose(group: number, ref: number) {
    const next = chosen.map((value, i) => (i === group ? (value === ref ? null : ref) : value))
    setChosen(next)
    setMissing(false)
  }

  function buy(go: boolean) {
    if (!picked.combo) { setMissing(true); toast.error(`Pilih ${product.groups.filter((_, i) => chosen[i] === null).map((g) => g.name).join(' dan ')} dulu.`); return }
    if (!picked.buyable || isLeaving()) return
    const total = addToCart(product.code, picked.combo, qty, maxQty)
    const price = picked.price ?? 0
    track({ event: 'cart', value: price * qty, items: [{ id: itemId(product.code, picked.combo), name: product.name, quantity: qty, price }] })
    if (go) { leave('/keranjang'); return }
    toast.success('Masuk keranjang.', { description: `${product.name} · ${total} item`, action: { label: 'Lihat', onClick: () => { window.location.href = '/keranjang' } } })
  }

  const soldOut = picked.combo !== null && !picked.buyable
  const clampQty = (value: number) => setQty(Math.max(product.minQty, Math.min(value, maxQty ?? value)))

  return <div className="space-y-5">
    {product.preorder && <p className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
      <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs font-semibold text-white">PRE ORDER</span>{preorderLabel(product.preorder)}
    </p>}
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-2xl font-semibold">{picked.price !== undefined ? rupiah(picked.price) : priceRange(picked.min, picked.max)}</p>
        {picked.compareAt != null && picked.price !== undefined && picked.compareAt > picked.price && <>
          <p className="text-muted-foreground line-through">{rupiah(picked.compareAt)}</p>
          <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">Hemat {Math.round((1 - picked.price / picked.compareAt) * 100)}%</span>
        </>}
      </div>
      {picked.price !== undefined && product.minQty > 1 && <p className="text-sm text-muted-foreground">{minimumTotal(product.minQty, selection(product, chosen, product.minQty).price ?? picked.price)}</p>}
      {tiers.length > 0 && <ul className="flex flex-wrap gap-2 pt-1 text-xs">{tiers.map((t) => <li key={t.minQty} className="rounded-md border bg-muted/50 px-2 py-1">Beli ≥ {t.minQty}: <span className="font-semibold">{rupiah(t.price)}</span></li>)}</ul>}
    </div>

    {product.groups.map((group, g) => <fieldset key={group.name} className="space-y-2">
      <legend className={cn('text-sm font-medium', missing && chosen[g] === null && 'text-destructive')}>
        {group.name}{chosen[g] !== null && <span className="font-normal text-muted-foreground">: {group.options.find((o) => o.ref === chosen[g])?.name}</span>}
      </legend>
      <div className="flex flex-wrap gap-2">{group.options.map((option) => {
        const on = chosen[g] === option.ref
        const ok = optionAvailable(product, chosen, g, option.ref)
        return <button key={option.ref} type="button" aria-pressed={on} disabled={!ok && !on} onClick={() => choose(g, option.ref)}
          className={cn('min-h-10 min-w-12 rounded-lg border px-3.5 text-sm transition',
            on ? 'border-primary bg-primary/10 font-medium text-primary ring-1 ring-primary' : 'hover:border-foreground/40',
            !ok && 'cursor-not-allowed text-muted-foreground line-through opacity-50')}>{option.name}</button>
      })}</div>
    </fieldset>)}

    <div className="flex flex-wrap items-center gap-4">
      <div className="flex items-center rounded-lg border">
        <Button type="button" variant="ghost" size="icon" className="size-10" aria-label="Kurangi" disabled={qty <= product.minQty} onClick={() => clampQty(qty - 1)}><Minus /></Button>
        <input aria-label="Jumlah" inputMode="numeric" className="w-12 bg-transparent text-center text-sm tabular-nums outline-none" value={qty}
          onChange={(e) => { const n = Number.parseInt(e.target.value.replace(/\D/g, ''), 10); if (Number.isFinite(n)) clampQty(n) }} />
        <Button type="button" variant="ghost" size="icon" className="size-10" aria-label="Tambah" disabled={maxQty !== null && qty >= maxQty} onClick={() => clampQty(qty + 1)}><Plus /></Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {soldOut ? <span className="font-medium text-destructive">{product.preorder ? 'Kuota pre-order habis' : 'Stok habis'}</span>
          : picked.stock != null && limited ? `${product.preorder ? 'Kuota' : 'Stok'} ${picked.stock}` : null}
        {product.minQty > 1 && ` · Min. beli ${product.minQty}`}
        {product.maxQty && ` · Maks. ${product.maxQty}`}
      </p>
    </div>

    <div className="buy-bar fixed inset-x-0 bottom-0 z-20 flex gap-2 border-t bg-background/95 p-3 backdrop-blur md:static md:border-0 md:bg-transparent md:p-0">
      <Button type="button" size="lg" variant="outline" className="h-12 flex-1 px-2 has-[>svg]:px-2 sm:has-[>svg]:px-4" disabled={soldOut} onClick={() => buy(false)}><ShoppingCart />Tambah ke Keranjang</Button>
      <Button type="button" size="lg" className="h-12 flex-1 px-2 sm:px-6" disabled={soldOut} onClick={() => buy(true)}>Beli Sekarang</Button>
    </div>
  </div>
}
