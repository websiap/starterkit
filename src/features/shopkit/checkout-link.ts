// Berdu's checkout links, kept working for a store that moved here: `/checkout/new?p[0][id]=P-7gFhC&p[0][v]=0:2,1:2
// &p[0][c]=1&d=BUKA10` (`v` pairs a variation group's index with its option id, `c` is the quantity, `d` a coupon).
// Pure: the page's island turns the link into the browser's cart; prices and stock are checked as for any cart.
import type { CartLine } from './site/cart'

export const LINK_LIMITS = { lines: 50, qty: 1000, code: 40, coupon: 40 } as const

/** The cart lines and coupon of a checkout link. A line without a product code or with a broken `v` is left out. */
export function parseCheckoutLink(search: string): { lines: CartLine[]; coupon: string } {
  const params = new URLSearchParams(search)
  const raw = new Map<number, { id?: string; v?: string; c?: string }>()
  for (const [key, value] of params) {
    const match = /^p\[(\d{1,3})\]\[(id|v|c)\]$/.exec(key)
    if (!match) continue
    const index = Number(match[1])
    raw.set(index, { ...raw.get(index), [match[2]!]: value })
  }
  const lines: CartLine[] = []
  for (const [, line] of [...raw].sort(([a], [b]) => a - b)) {
    const code = line.id?.trim() ?? ''
    if (!code || code.length > LINK_LIMITS.code) continue
    const combo = comboOf(line.v ?? '')
    if (!combo) continue
    const qty = line.c === undefined || line.c === '' ? 1 : Number(line.c)
    if (!Number.isInteger(qty) || qty < 1) continue
    const same = lines.find((l) => l.code === code && l.combo.join() === combo.join())
    if (same) same.qty = Math.min(same.qty + qty, LINK_LIMITS.qty)
    else if (lines.length < LINK_LIMITS.lines) lines.push({ code, combo, qty: Math.min(qty, LINK_LIMITS.qty) })
  }
  return { lines, coupon: (params.get('d') ?? '').trim().slice(0, LINK_LIMITS.coupon) }
}

/** `0:2,1:5` → `[2, 5]`: every group from 0 up must have one option. Null when it does not. */
function comboOf(v: string): number[] | null {
  if (!v.trim()) return []
  const picked = new Map<number, number>()
  for (const pair of v.split(',')) {
    const match = /^\s*(\d{1,2}):(\d{1,9})\s*$/.exec(pair)
    if (!match || picked.has(Number(match[1]))) return null
    picked.set(Number(match[1]), Number(match[2]))
  }
  const combo: number[] = []
  for (let group = 0; group < picked.size; group++) {
    if (!picked.has(group)) return null
    combo.push(picked.get(group)!)
  }
  return combo
}
