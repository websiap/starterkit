// Shared by client and server: roles, error shape, and input parsers for ids, money, and quantities.

export const OUTLET_ROLES = ['supervisor', 'cashier', 'waiter', 'kitchen'] as const
export type OutletRole = (typeof OUTLET_ROLES)[number]
/** `company_admin` is a company-wide membership flag; the others are per-outlet assignments. */
export type RestoRole = 'company_admin' | OutletRole

export const ROLE_LABELS: Record<RestoRole, string> = { company_admin: 'Admin perusahaan', supervisor: 'Supervisor', cashier: 'Kasir', waiter: 'Pelayan', kitchen: 'Dapur' }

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

// ---- Company, outlet, and member inputs ----

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
const onlyKeys = (input: Record<string, unknown>, allowed: string[]) => Object.keys(input).every(key => allowed.includes(key))

function text(value: unknown, min: number, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length >= min && trimmed.length <= max ? trimmed : null
}

export type Company = { id: number; name: string }
export type Outlet = { id: number; code: string; name: string; address: string; timezone: string; active: boolean }
export type Member = { userId: number; username: string; admin: boolean; active: boolean; outlets: { outletId: number; role: OutletRole }[] }

export const parseCompanyName = (value: unknown) => text(value, 1, 100)

export type OutletInput = { code: string; name: string; address: string }
/** New outlet: uppercase letters and digits only, 2 to 8 characters. */
export function parseNewOutlet(value: unknown): OutletInput | null {
  if (!isRecord(value) || !onlyKeys(value, ['code', 'name', 'address'])) return null
  const code = typeof value.code === 'string' ? value.code.trim().toUpperCase() : ''
  const name = text(value.name, 1, 100)
  const address = value.address === undefined ? '' : text(value.address, 0, 300)
  return /^[A-Z0-9]{2,8}$/.test(code) && name && address !== null ? { code, name, address } : null
}

/** Outlet edits; the code never changes after creation. */
export function parseOutletEdit(value: unknown): { name?: string; address?: string } | null {
  if (!isRecord(value) || !onlyKeys(value, ['name', 'address']) || !Object.keys(value).length) return null
  const result: { name?: string; address?: string } = {}
  if ('name' in value) { const name = text(value.name, 1, 100); if (!name) return null; result.name = name }
  if ('address' in value) { const address = text(value.address, 0, 300); if (address === null) return null; result.address = address }
  return result
}

/** Membership edits are only the two flags. Credentials are never editable here. */
export function parseMemberEdit(value: unknown): { admin?: boolean; active?: boolean } | null {
  if (!isRecord(value) || !onlyKeys(value, ['admin', 'active']) || !Object.keys(value).length) return null
  const result: { admin?: boolean; active?: boolean } = {}
  for (const key of ['admin', 'active'] as const) {
    if (key in value) { if (typeof value[key] !== 'boolean') return null; result[key] = value[key] }
  }
  return result
}

export function parseOutletRole(value: unknown): OutletRole | null {
  return typeof value === 'string' && (OUTLET_ROLES as readonly string[]).includes(value) ? value as OutletRole : null
}
