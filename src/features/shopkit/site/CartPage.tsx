/** @jsxImportSource react */
import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, ImageIcon, Loader2, Minus, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/ui/components/button'
import { toast } from 'sonner'
import { cn } from '@/ui/utils'
import type { PricedCart, PricedLine } from '../cart-pricing'
import { formatNumber, preorderLabel, rupiah } from '../format'
import { readCart, writeCart, type CartLine } from './cart'

const idOf = (l: { code: string; combo: number[]; bundle?: CartLine['bundle'] | null }) => `${l.code}:${l.combo.join()}:${l.bundle ? `${l.bundle.key}:${l.bundle.group}` : ''}`
const same = (a: Parameters<typeof idOf>[0], b: Parameters<typeof idOf>[0]) => idOf(a) === idOf(b)

/** The cart after the server no longer recognised a bundle: its picks become ordinary lines, merged with the same ones. */
function unbundled(lines: CartLine[], gone: Set<string>): CartLine[] {
  const out: CartLine[] = []
  for (const { bundle, ...line } of lines) {
    const next: CartLine = bundle && !gone.has(bundle.key) ? { ...line, bundle } : line
    const there = next.bundle ? undefined : out.find((l) => same(l, next))
    if (there) there.qty += next.qty
    else out.push(next)
  }
  return out
}
const kg = (grams: number) => `${formatNumber(Math.round(grams / 10) / 100)} kg`

/** `/keranjang`: the browser's cart, priced by the server on every change. */
export function CartPage() {
  const [lines, setLines] = useState<CartLine[]>(() => readCart())
  const [cart, setCart] = useState<PricedCart | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const asked = useRef(0)

  const reprice = useCallback(async (current: CartLine[]) => {
    const ticket = ++asked.current
    setBusy(true)
    try {
      const response = await fetch('/api/shopkit/cart', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines: current }) })
      if (!response.ok) throw new Error()
      const priced = await response.json() as PricedCart
      if (ticket !== asked.current) return
      // The priced lines keep the request's order.
      const gone = new Map(current.flatMap((line, i) => (line.bundle && !priced.lines[i]?.bundle ? [[line.bundle.key, priced.lines[i]?.message ?? '']] : [])))
      if (gone.size) {
        const next = unbundled(current, new Set(gone.keys()))
        writeCart(next)
        setLines(next)
        for (const message of new Set(gone.values())) if (message) toast.info(message)
        return void reprice(next)
      }
      setCart(priced)
      setError('')
      // Keep the browser's cart at the quantities the server allowed.
      const fixed = current.map((line) => { const p = priced.lines.find((l) => same(l, line)); return p && p.problem === 'qty' ? { ...line, qty: p.qty } : line })
      if (fixed.some((line, i) => line.qty !== current[i]!.qty)) { writeCart(fixed); setLines(fixed) }
    } catch {
      if (ticket === asked.current) setError('Gagal memuat harga. Periksa koneksi, lalu muat ulang halaman.')
    } finally {
      if (ticket === asked.current) setBusy(false)
    }
  }, [])

  useEffect(() => { void reprice(lines) }, [])
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === 'shopkit.cart') { const next = readCart(); setLines(next); void reprice(next) } }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [reprice])

  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  function update(next: CartLine[]) {
    setLines(next)
    writeCart(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void reprice(next), 300)
  }
  const setQty = (line: CartLine, qty: number) => update(lines.map((l) => (same(l, line) ? { ...l, qty } : l)))
  const remove = (line: CartLine) => update(lines.filter((l) => !same(l, line)))

  if (lines.length === 0) return <div className="mx-auto max-w-md space-y-3 py-16 text-center">
    <p className="text-lg font-medium">Keranjang masih kosong</p>
    <p className="text-sm text-muted-foreground">Yuk, pilih produk yang kamu suka.</p>
    <Button asChild><a href="/produk">Lihat produk</a></Button>
  </div>
  if (!cart) return error ? <p role="alert" className="py-10 text-center text-destructive">{error}</p>
    : <p role="status" className="flex items-center justify-center gap-2 py-16 text-muted-foreground"><Loader2 className="size-4 animate-spin" />Memuat keranjang…</p>

  const priced = (line: CartLine) => cart.lines.find((l) => same(l, line))
  const blocked = cart.lines.some((l) => l.problem === 'gone' || l.problem === 'sold_out')

  return <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
    <div className="space-y-3">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <ul className="divide-y rounded-xl border bg-card">{lines.map((line, i) => {
        const p = priced(line)
        if (line.bundle) {
          const { key } = line.bundle
          if (lines.findIndex((l) => l.bundle?.key === key) !== i) return null
          const picks = cart.lines.filter((l) => l.bundle?.key === key)
          return <li key={`bundle:${key}`}>{picks.length ? <Bundle picks={picks} onQty={(qty) => update(lines.map((l) => (l.bundle?.key === key ? { ...l, qty } : l)))}
            onRemove={() => update(lines.filter((l) => l.bundle?.key !== key))} /> : <div className="p-4 text-sm text-muted-foreground">Memuat…</div>}</li>
        }
        return <li key={idOf(line)}>{p ? <Line line={p} onQty={(qty) => setQty(line, qty)} onRemove={() => remove(line)} /> : <div className="p-4 text-sm text-muted-foreground">Memuat…</div>}</li>
      })}</ul>
      <a href="/produk" className="inline-block text-sm text-primary hover:underline">← Lanjut belanja</a>
    </div>

    <aside className="lg:sticky lg:top-24 lg:self-start">
      <div className="cart-bar fixed inset-x-0 bottom-0 z-20 space-y-3 border-t bg-background/95 p-4 backdrop-blur lg:static lg:rounded-xl lg:border lg:bg-card lg:p-5">
        <h2 className="hidden font-semibold lg:block">Ringkasan</h2>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-muted-foreground">Subtotal ({cart.count} item)</dt><dd className="font-semibold tabular-nums">{rupiah(cart.subtotal)}</dd></div>
          <div className="hidden justify-between lg:flex"><dt className="text-muted-foreground">Berat</dt><dd className="tabular-nums">{kg(cart.grams)}</dd></div>
        </dl>
        <p className="hidden text-xs text-muted-foreground lg:block">Ongkos kirim dan pembayaran dipilih di halaman checkout.</p>
        {blocked && <p className="flex gap-1.5 text-xs text-destructive"><AlertTriangle className="size-4 shrink-0" />Hapus produk yang tidak tersedia untuk melanjutkan.</p>}
        <Button asChild={cart.ready && !busy} size="lg" className="h-12 w-full" disabled={!cart.ready || busy}>
          {cart.ready && !busy ? <a href="/checkout">Lanjut ke Checkout</a> : <span>{busy ? 'Menghitung…' : 'Lanjut ke Checkout'}</span>}
        </Button>
      </div>
    </aside>
  </div>
}

function Line({ line, onQty, onRemove }: { line: PricedLine; onQty: (qty: number) => void; onRemove: () => void }) {
  const dead = line.problem === 'gone' || line.problem === 'sold_out'
  const link = line.slug && line.problem !== 'gone' ? `/produk/${line.slug}` : undefined
  return <div className="flex gap-3 p-3 sm:gap-4 sm:p-4">
    <a href={link} className={cn('size-20 shrink-0 overflow-hidden rounded-lg border bg-muted sm:size-24', dead && 'opacity-50')}>
      {line.image ? <img src={`/media/${line.image}`} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-muted-foreground/50"><ImageIcon className="size-6" /></span>}
    </a>
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {link ? <a href={link} className={cn('line-clamp-2 text-sm font-medium hover:underline', dead && 'text-muted-foreground')}>{line.name}</a> : <p className="text-sm font-medium text-muted-foreground">{line.name}</p>}
          {line.variant && <p className="text-xs text-muted-foreground">{line.variant}</p>}
          {line.preorder && <p className="text-xs font-medium text-amber-700 dark:text-amber-400">Pre Order · {preorderLabel(line.preorder)}</p>}
        </div>
        <Button type="button" variant="ghost" size="icon" className="-mr-2 -mt-1 size-8 shrink-0" aria-label={`Hapus ${line.name}`} onClick={onRemove}><Trash2 /></Button>
      </div>
      {line.message && <p className={cn('text-xs', dead ? 'text-destructive' : 'text-amber-700 dark:text-amber-400')}>{line.message}</p>}
      {!dead && <div className="mt-auto flex flex-wrap items-end justify-between gap-2">
        <Stepper qty={line.qty} min={line.minQty} max={line.maxQty} onQty={onQty} />
        <div className="ml-auto text-right">
          <p className="text-xs text-muted-foreground">{rupiah(line.price)} / item{line.compareAt && line.compareAt > line.price && <span className="ml-1 line-through">{rupiah(line.compareAt)}</span>}</p>
          <p className="font-semibold tabular-nums">{rupiah(line.subtotal)}</p>
        </div>
      </div>}
    </div>
  </div>
}

function Stepper({ qty, min, max, onQty }: { qty: number; min: number; max: number | null; onQty: (qty: number) => void }) {
  return <div className="flex items-center rounded-lg border">
    <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Kurangi" disabled={qty <= min} onClick={() => onQty(qty - 1)}><Minus /></Button>
    <span className="w-9 text-center text-sm tabular-nums" aria-label="Jumlah">{qty}</span>
    <Button type="button" variant="ghost" size="icon" className="size-8" aria-label="Tambah" disabled={max !== null && qty >= max} onClick={() => onQty(qty + 1)}><Plus /></Button>
  </div>
}

/** One bundle: its picks, with one quantity and one price. */
function Bundle({ picks, onQty, onRemove }: { picks: PricedLine[]; onQty: (qty: number) => void; onRemove: () => void }) {
  const dead = picks.some((p) => p.problem === 'gone' || p.problem === 'sold_out')
  const name = picks[0]!.bundle!.name
  const { qty } = picks[0]!
  const sum = (of: (p: PricedLine) => number) => picks.reduce((total, p) => total + of(p), 0)
  const price = sum((p) => p.price)
  const before = sum((p) => Math.max(p.compareAt ?? 0, p.price))
  const limits = picks.flatMap((p) => (p.maxQty === null ? [] : [p.maxQty]))
  return <div className="space-y-3 p-3 sm:p-4">
    <div className="flex items-start justify-between gap-2">
      <p className={cn('text-sm font-medium', dead && 'text-muted-foreground')}><span className="mr-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs text-primary">Paket</span>{name}</p>
      <Button type="button" variant="ghost" size="icon" className="-mr-2 -mt-1 size-8 shrink-0" aria-label={`Hapus ${name}`} onClick={onRemove}><Trash2 /></Button>
    </div>
    <ul className="space-y-2">{picks.map((p) => <li key={idOf(p)} className="flex items-center gap-3 text-sm">
      <span className={cn('size-12 shrink-0 overflow-hidden rounded-md border bg-muted', dead && 'opacity-50')}>
        {p.image ? <img src={`/media/${p.image}`} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-muted-foreground/50"><ImageIcon className="size-4" /></span>}</span>
      <span className="min-w-0"><span className="block truncate">{p.name}</span>{p.variant && <span className="block text-xs text-muted-foreground">{p.variant}</span>}
        {p.message && <span className={cn('block text-xs', dead ? 'text-destructive' : 'text-amber-700 dark:text-amber-400')}>{p.message}</span>}</span>
    </li>)}</ul>
    {!dead && <div className="flex flex-wrap items-end justify-between gap-2">
      <Stepper qty={qty} min={Math.max(...picks.map((p) => p.minQty))} max={limits.length ? Math.min(...limits) : null} onQty={onQty} />
      <div className="ml-auto text-right">
        <p className="text-xs text-muted-foreground">{rupiah(price)} / paket{before > price && <span className="ml-1 line-through">{rupiah(before)}</span>}</p>
        <p className="font-semibold tabular-nums">{rupiah(price * qty)}</p>
      </div>
    </div>}
  </div>
}
