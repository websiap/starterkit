// Counting an order once (SPEC, "Once per order"). The invoice page itself runs no tags, because its address holds the
// order's secret: it asks the server to count the order, and hands the answer to `/terima-kasih`.
import { CHOICE_KEY, mayTrack, PURCHASE_KEY, readChoice, THANKS, type TrackedPurchase, type TrackingMode } from '../tracking'

/** `mode`: the order may be counted. Nothing is asked or marked when this browser does not allow tracking. */
export async function countPurchase(order: { number: string; secret: string; count: TrackingMode | null }) {
  if (order.count === null || self !== top) return
  try {
    if (!mayTrack(readChoice(localStorage.getItem(CHOICE_KEY), Date.now()), order.count)) return
    sessionStorage.setItem(PURCHASE_KEY, 'null') // where the answer must go: tried before the server marks the order
    const response = await fetch(`/api/shopkit/invoice/${encodeURIComponent(order.number)}/purchase`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret: order.secret }) })
    const { purchase } = await response.json() as { purchase?: TrackedPurchase | null }
    if (!purchase) return sessionStorage.removeItem(PURCHASE_KEY)
    sessionStorage.setItem(PURCHASE_KEY, JSON.stringify(purchase))
    window.location.href = THANKS
  } catch { /* storage or network closed: the invoice page works the same */ }
}
