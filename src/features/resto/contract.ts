// Shared by client and server: roles, error shape, and input parsers for ids, money, and quantities.

export const OUTLET_ROLES = ['supervisor', 'cashier', 'waiter', 'kitchen'] as const
export type OutletRole = (typeof OUTLET_ROLES)[number]
/** `company_admin` is a company-wide membership flag; the others are per-outlet assignments. */
export type RestoRole = 'company_admin' | OutletRole

export type RestoError = { error: string; status: number }

/** The outlet and role the current user acts as. `outletId` is absent for company-level scope. */
export type Access = { companyId: number; outletId?: number; role: RestoRole }

export type MeOutlet = { id: number; code: string; name: string; active: boolean; role: RestoRole }
export type MeCompany = { id: number; name: string; admin: boolean; outlets: MeOutlet[] }
export type Me = { companies: MeCompany[] }

/**
 * Company admin satisfies every need; a supervisor also satisfies cashier needs (SPEC: supervisors perform
 * cashier operations); every other role satisfies only itself.
 */
export function satisfies(role: RestoRole, need: RestoRole): boolean {
  if (role === 'company_admin') return true
  if (role === 'supervisor') return need === 'supervisor' || need === 'cashier'
  return role === need
}

// Money is rupiah as a non-negative integer. With these caps price x quantity and sums of any realistic
// bill stay far below Number.MAX_SAFE_INTEGER (9e15).
export const MAX_MONEY = 10_000_000_000
export const MAX_QTY = 1000

export function parseMoney(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_MONEY ? value : null
}

export function parseQty(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= MAX_QTY ? value : null
}

/** A positive integer id, given as a number or as the plain digit string of a URL parameter. */
export function parseId(value: unknown): number | null {
  const id = typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) ? Number(value) : value
  return typeof id === 'number' && Number.isSafeInteger(id) && id >= 1 ? id : null
}
