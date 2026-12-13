// The cart, kept in this browser (localStorage). It holds only what was chosen; prices and stock always come from the
// server, which re-prices the cart and the order.
import type { BundleRef } from '../bundle'

/** `bundle`: the line is one pick of a bundle; its lines share a key and one quantity. */
export type CartLine = { code: string; combo: number[]; qty: number; bundle?: BundleRef }

const KEY = 'shopkit.cart'
const EVENT = 'shopkit:cart'

export function readCart(): CartLine[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((l): l is CartLine => !!l && typeof l.code === 'string' && Array.isArray(l.combo) && Number.isInteger(l.qty) && l.qty > 0) : []
  } catch { return [] }
}

export function writeCart(lines: CartLine[]) {
  localStorage.setItem(KEY, JSON.stringify(lines))
  window.dispatchEvent(new Event(EVENT))
}

const same = (a: CartLine, code: string, combo: number[]) => !a.bundle && a.code === code && a.combo.join() === combo.join()

/** Adds `qty` of a combination, merged with a line already there; `max` caps the line's total. Returns the line's new qty. */
export function addToCart(code: string, combo: number[], qty: number, max: number | null): number {
  const lines = readCart()
  const line = lines.find((l) => same(l, code, combo))
  const total = Math.min((line?.qty ?? 0) + qty, max ?? Number.MAX_SAFE_INTEGER)
  writeCart(line ? lines.map((l) => (l === line ? { ...l, qty: total } : l)) : [...lines, { code, combo, qty: total }])
  return total
}

/** Adds a bundle with these picks; the same picks again raise the quantity of the one already there. */
export function addBundleToCart(code: string, picks: { group: number; code: string; combo: number[] }[], qty: number) {
  const lines = readCart()
  const shape = (all: { group: number; code: string; combo: number[] }[]) => all.map((p) => `${p.group}:${p.code}:${p.combo.join()}`).sort().join('|')
  const keys = [...new Set(lines.flatMap((l) => (l.bundle?.code === code ? [l.bundle.key] : [])))]
  const key = keys.find((k) => shape(lines.flatMap((l) => (l.bundle?.key === k ? [{ group: l.bundle.group, code: l.code, combo: l.combo }] : []))) === shape(picks))
  if (key) { writeCart(lines.map((l) => (l.bundle?.key === key ? { ...l, qty: l.qty + qty } : l))); return }
  const fresh = [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, '0')).join('')
  writeCart([...lines, ...picks.map((p) => ({ code: p.code, combo: p.combo, qty, bundle: { code, key: fresh, group: p.group } }))])
}

/** Calls `listener` with the number of items now and whenever the cart changes, here or in another tab. */
export function onCartCount(listener: (count: number) => void) {
  const update = () => listener(readCart().reduce((sum, l) => sum + l.qty, 0))
  update()
  window.addEventListener(EVENT, update)
  window.addEventListener('storage', (e) => { if (e.key === KEY) update() })
}
