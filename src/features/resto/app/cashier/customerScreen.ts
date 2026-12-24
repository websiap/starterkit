import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'
import type { CustomerDisplayConfig } from '../../contract'

// Which customer screen stands in front of this device. Kept on the device: the counter stays, the cashier changes.

export type DisplayInfo = { config: CustomerDisplayConfig; screens: { id: number; name: string }[] }

const CHANGED = 'resto:customer-screen'
const storageKey = (outletId: number) => `resto.customerScreen.${outletId}`
const stored = (outletId: number) => { try { return Number(localStorage.getItem(storageKey(outletId))) || null } catch { return null } }
const subscribe = (changed: () => void) => { window.addEventListener(CHANGED, changed); return () => window.removeEventListener(CHANGED, changed) }
const show = (outletId: number, billId: number | null, screenId: number | null) => fetch(`/api/resto/outlets/${outletId}/customer-display/active`, {
  method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ billId, screenId }),
}).catch(() => { /* optional display sync */ })

/** The outlet's customer display and the screen picked on this device (null: all of them). */
export function useCustomerScreen(outletId: number) {
  const display = useQuery<DisplayInfo>({ queryKey: [`/api/resto/outlets/${outletId}/customer-display`] })
  const saved = useSyncExternalStore(subscribe, () => stored(outletId))
  // A revoked screen is forgotten; until the list arrives the saved choice stands.
  const screenId = display.data && !display.data.screens.some((s) => s.id === saved) ? null : saved
  const choose = (next: number | null) => {
    // Leave the screen we drove empty. Not when going to "all": that request covers it, and the two could cross.
    if (screenId !== null && next !== null && screenId !== next) void show(outletId, null, screenId)
    try { if (next === null) localStorage.removeItem(storageKey(outletId)); else localStorage.setItem(storageKey(outletId), String(next)) } catch { /* private mode: stays on all */ }
    window.dispatchEvent(new Event(CHANGED))
  }
  return { config: display.data?.config, screens: display.data?.screens ?? [], screenId, choose, show: (billId: number | null) => void show(outletId, billId, screenId) }
}
