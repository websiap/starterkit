// The signed-in staff account's access in the browser, loaded by the client's `session` hook before the first page.
// It only hides what the API would refuse (permissions.ts).
import { useSyncExternalStore } from 'react'
import { can, type Access, type Permission } from './permissions'

type AccessState = Access & { pointsOn?: boolean; pointsOpen?: boolean; balanceOn?: boolean; hasBalance?: boolean; balanceUsed?: boolean; affiliateOn?: boolean; affiliateOpen?: boolean }

let access: AccessState = { full: false, permissions: [], pointsOn: false, pointsOpen: false, balanceOn: false, hasBalance: false, balanceUsed: false, affiliateOn: false, affiliateOpen: false }
const listeners = new Set<() => void>()
const emit = () => { for (const fn of listeners) fn() }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }

export async function loadAccess() {
  // On a failure the last known access stays: the server checks every request anyway.
  const response = await fetch('/api/admin/shopkit/access').catch(() => null)
  if (response?.ok) {
    access = await response.json() as AccessState
    emit()
  }
}
export const refreshAccess = loadAccess
export const currentAccess = (): Access => access
/** Whether the signed-in staff account has one of these permissions. */
export const allowed = (...any: Permission[]) => can(access, ...any)
/** Whether Poin Loyalitas is currently switched on. */
export const pointsOn = () => access.pointsOn === true
/** Whether Penukaran Hadiah should stay open (points on, or at least one waiting/approved request). */
export const pointsOpen = () => access.pointsOn === true || access.pointsOpen === true
/** React hook so pages re-render right after toggling points or closing the last open redemption. */
export const usePointsState = () => useSyncExternalStore(subscribe, () => `${pointsOn() ? 1 : 0}:${pointsOpen() ? 1 : 0}`)
/** Whether Saldo Pelanggan is currently switched on. */
export const balanceOn = () => access.balanceOn === true
/** Whether any customer currently holds a positive balance. */
export const hasBalance = () => access.hasBalance === true
/** Whether any order has ever used customer balance. */
export const balanceUsed = () => access.balanceUsed === true
export const useBalanceState = () => useSyncExternalStore(subscribe, () => `${balanceOn() ? 1 : 0}:${hasBalance() ? 1 : 0}:${balanceUsed() ? 1 : 0}`)
/** Whether Afiliasi is currently switched on. */
export const affiliateOn = () => access.affiliateOn === true
/** Whether Pelanggan > Afiliasi should stay visible (program on or at least one member exists). */
export const affiliateOpen = () => access.affiliateOn === true || access.affiliateOpen === true
export const useAffiliateState = () => useSyncExternalStore(subscribe, () => `${affiliateOn() ? 1 : 0}:${affiliateOpen() ? 1 : 0}`)
/** React hook returning the current access object, re-rendering after `loadAccess()` updates it. */
export const useAccess = (): Access => useSyncExternalStore(subscribe, () => access)
