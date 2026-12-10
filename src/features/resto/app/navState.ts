import type { AuthUser } from '@/features/auth/contract'
import type { Me, MeCompany, MeOutlet, RestoRole } from '../contract'

// What the sidebar needs to show the active outlet's work (SPEC "Onboarding and navigation"): the signed-in account,
// its memberships, and the outlet last opened. Sidebar paths are fixed (`/app/resto/go/<screen>`), so the role at the
// active outlet decides which entries show; the pages and their API still check access themselves.

const KEY = 'resto.outlet'
const state: { user: AuthUser | null; me: Me | null } = { user: null, me: null }

export const setSessionUser = (user: AuthUser | null) => { state.user = user }
export const sessionUser = () => state.user
export const setMe = (me: Me | null) => { state.me = me }

/** Remembers the outlet just opened; true when it differs from the one remembered before (the sidebar must redraw). */
export function rememberOutlet(outletId: number): boolean {
  try {
    if (localStorage.getItem(KEY) === String(outletId)) return false
    localStorage.setItem(KEY, String(outletId))
    return true
  } catch { return false /* private mode */ }
}

/** The outlet last opened, if the account still has it; never another one in its place. */
export function activeOutlet(me: Me | null = state.me): { company: MeCompany; outlet: MeOutlet } | null {
  let id: number
  try { id = Number(localStorage.getItem(KEY)) } catch { return null }
  for (const company of me?.companies ?? []) {
    const outlet = company.outlets.find(o => o.id === id)
    if (outlet) return { company, outlet }
  }
  return null
}

export type Screen = 'cashier' | 'orders' | 'kitchen' | 'waiter' | 'shift' | 'history' | 'menu' | 'report' | 'settings'
const SELLING: RestoRole[] = ['company_admin', 'supervisor', 'cashier']
const MANAGING: RestoRole[] = ['company_admin', 'supervisor']
export const SCREEN_ROLES: Record<Screen, RestoRole[]> = {
  cashier: SELLING, orders: SELLING, shift: SELLING,
  kitchen: ['company_admin', 'supervisor', 'kitchen'],
  waiter: ['company_admin', 'supervisor', 'cashier', 'waiter'],
  history: MANAGING, menu: MANAGING, report: MANAGING, settings: MANAGING,
}

export function screenAllowed(screen: Screen, outlet: MeOutlet) {
  if (screen === 'waiter' && !outlet.flow.waiterScreen) return false
  return SCREEN_ROLES[screen].includes(outlet.role)
}

/** Where a screen of the active outlet lives. Menu is the company catalog for company admins, the outlet menu otherwise. */
export function screenPath(screen: Screen, company: MeCompany, outlet: MeOutlet) {
  const o = `/app/resto/o/${outlet.id}`
  switch (screen) {
    case 'history': return `${o}/audit`
    case 'menu': return company.admin ? `/app/resto/c/${company.id}/catalog` : `${o}/menu`
    case 'settings': return `${o}/config`
    default: return `${o}/${screen}`
  }
}

/** The screen a role starts on when opening an outlet. */
export const homeScreen = (outlet: MeOutlet): Screen =>
  outlet.role === 'kitchen' ? 'kitchen' : outlet.role === 'waiter' ? 'waiter' : 'cashier'

export const visibleFor = (screen: Screen) => () => {
  const active = activeOutlet()
  return !!active && screenAllowed(screen, active.outlet)
}

/**
 * A sidebar entry's link: the screen at the outlet last opened, so the starter highlights it on that page (it matches
 * by path prefix), or `/app/resto/go/<screen>` (the outlet picker) when there is none. Read on every sidebar render.
 */
export function livePath(screen: Screen) {
  const active = activeOutlet()
  return active && screenAllowed(screen, active.outlet) ? screenPath(screen, active.company, active.outlet) : `/app/resto/go/${screen}`
}
