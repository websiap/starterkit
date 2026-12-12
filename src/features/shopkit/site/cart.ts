// The cart, kept in this browser (localStorage). It holds only what was chosen; prices and stock always come from the
// server, which re-prices the cart and the order.
export type CartLine = { code: string; combo: number[]; qty: number }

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

const same = (a: CartLine, code: string, combo: number[]) => a.code === code && a.combo.join() === combo.join()

/** Adds `qty` of a combination, merged with a line already there; `max` caps the line's total. Returns the line's new qty. */
export function addToCart(code: string, combo: number[], qty: number, max: number | null): number {
  const lines = readCart()
  const line = lines.find((l) => same(l, code, combo))
  const total = Math.min((line?.qty ?? 0) + qty, max ?? Number.MAX_SAFE_INTEGER)
  writeCart(line ? lines.map((l) => (l === line ? { ...l, qty: total } : l)) : [...lines, { code, combo, qty: total }])
  return total
}

/** Calls `listener` with the number of items now and whenever the cart changes, here or in another tab. */
export function onCartCount(listener: (count: number) => void) {
  const update = () => listener(readCart().reduce((sum, l) => sum + l.qty, 0))
  update()
  window.addEventListener(EVENT, update)
  window.addEventListener('storage', (e) => { if (e.key === KEY) update() })
}
