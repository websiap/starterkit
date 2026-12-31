// Pelanggan (pure: no database): types, labels, and the staff form's checks. Types as in Berdu: Bisa Login (has a
// password), Tamu (made by a guest checkout), Manual (added by staff).
import { isAddress } from '@/features/mail/contract'
import type { FieldErrors } from './contract'
import { looseEmail, validPhone } from './order'

export type CustomerType = 'login' | 'guest' | 'manual'
export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = { login: 'Bisa Login', guest: 'Tamu', manual: 'Manual' }
export const CUSTOMER_TABS = [{ value: '', label: 'Semua' }, { value: 'login', label: 'Bisa Login' }, { value: 'guest', label: 'Tamu' }, { value: 'manual', label: 'Manual' }] as const

export const CUSTOMER_CODE = /^C-[A-Za-z0-9]{5}$/
export const CUSTOMER_LIMITS = { name: 80, email: 120, phone: 20, tags: 20, tag: 40, notes: 2000, addresses: 10, address: 300 } as const

export type CustomerAddress = { id: number; name: string; phone: string; district: string; region: string; address: string; postalCode: string }
export type CustomerAddressInput = { id: number | null; name: string; phone: string; district: string; address: string; postalCode: string }

export type ResellerGroup = { id: number; name: string; notes: string; members: number; created_at: number; inPointsFor?: boolean; onlyPointsGroup?: boolean }
export type ResellerGroupInput = { name: string; notes: string }
export const RESELLER_LIMITS = { name: 60, notes: 500 } as const

export function parseResellerGroup(value: unknown): { value: ResellerGroupInput } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const name = text(v.name), notes = text(v.notes)
  const errors: Record<string, string> = {}
  if (!name || name.length > RESELLER_LIMITS.name) errors.name = `Isi nama grup (maks. ${RESELLER_LIMITS.name} karakter).`
  if (notes.length > RESELLER_LIMITS.notes) errors.notes = `Catatan maks. ${RESELLER_LIMITS.notes} karakter.`
  return Object.keys(errors).length ? { errors } : { value: { name, notes } }
}

export type CustomerSummary = {
  id: number; code: string; name: string; email: string; phone: string; type: CustomerType; order_count: number; total_spent: number; created_at: number
}
export type CustomerOrder = { number: string; total: number | null; payment_status: string; shipping_status: string; created_at: number }
export type Customer = {
  code: string; firstName: string; lastName: string; email: string; phone: string; newsletter: boolean; type: CustomerType
  tags: string[]; notes: string; addresses: CustomerAddress[]; createdAt: number
  resellerGroup: { id: number; name: string } | null
  orderCount: number; totalSpent: number; orders: CustomerOrder[]; events: CustomerEvent[]
}
export type CustomerEvent = { type: string; detail: string; actor: string | null; at: number }
export const CUSTOMER_EVENT_LABELS: Record<string, string> = { login_as: 'Login Sebagai Pelanggan', password_set: 'Password diatur staf' }
/** The staff form. Bisa Login comes from a password (the customer's signup or Ubah Password), not from this form. */
export type CustomerInput = {
  firstName: string; lastName: string; email: string; phone: string; newsletter: boolean; type: CustomerType
  tags: string[]; notes: string; addresses: CustomerAddressInput[]
  resellerGroupId: number | null
}

const text = (v: unknown) => typeof v === 'string' ? v.trim() : ''
export const validEmail = (email: string) => isAddress(email) && email.length <= CUSTOMER_LIMITS.email
/** Accepts addresses stored under the pre-0.2.1 loose regex (login, reset lookup, and unchanged edits). */
export const validLookupEmail = (email: string) => looseEmail(email) && email.length <= CUSTOMER_LIMITS.email

export function parseCustomer(value: unknown, opts?: { allowLooseEmail?: boolean }): { value: CustomerInput } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (!Array.isArray(v.addresses) || !Array.isArray(v.tags)) return null
  const L = CUSTOMER_LIMITS
  const errors: Record<string, string> = {}
  const firstName = text(v.firstName), lastName = text(v.lastName), email = text(v.email).toLowerCase(), phone = text(v.phone), notes = text(v.notes)
  if (!firstName || firstName.length > L.name) errors.firstName = 'Isi nama depan.'
  if (lastName.length > L.name) errors.lastName = `Paling banyak ${L.name} karakter.`
  const emailOk = opts?.allowLooseEmail ? validLookupEmail : validEmail
  if (email && !emailOk(email)) errors.email = 'Isi email yang benar.'
  if (phone && !validPhone(phone)) errors.phone = 'Isi nomor telepon yang benar.'
  if (notes.length > L.notes) errors.notes = `Catatan paling banyak ${L.notes} karakter.`
  const type = v.type === 'guest' || v.type === 'login' ? v.type : 'manual'
  const tags = [...new Set((v.tags as unknown[]).map(text).filter(Boolean))]
  if (tags.length > L.tags || tags.some((t) => t.length > L.tag)) errors.tags = `Paling banyak ${L.tags} tag, masing-masing ${L.tag} karakter.`
  const addresses: CustomerAddressInput[] = []
  if (v.addresses.length > L.addresses) errors.addresses = `Paling banyak ${L.addresses} alamat.`
  for (const raw of (v.addresses as unknown[]).slice(0, L.addresses)) {
    const a = (raw ?? {}) as Record<string, unknown>
    const id = a.id === null || a.id === undefined ? null : Number.isInteger(a.id) ? a.id as number : NaN
    if (Number.isNaN(id)) return null
    const entry = { id, name: text(a.name), phone: text(a.phone), district: text(a.district), address: text(a.address), postalCode: text(a.postalCode) }
    if (!entry.name || entry.name.length > L.name || !/^\d{2}\.\d{2}\.\d{2}$/.test(entry.district) || !entry.address || entry.address.length > L.address
      || (entry.phone && !validPhone(entry.phone)) || (entry.postalCode && !/^\d{5}$/.test(entry.postalCode))) errors.addresses = 'Lengkapi setiap alamat: nama, kecamatan, dan alamat.'
    addresses.push(entry)
  }
  const group = v.resellerGroupId ?? null
  if (group !== null && !(Number.isInteger(group) && (group as number) > 0)) return null
  if (Object.keys(errors).length) return { errors }
  return { value: { firstName, lastName, email, phone, newsletter: v.newsletter === true, type, tags, notes, addresses, resellerGroupId: group as number | null } }
}

/** What a signed-in customer sees on `/akun`: its profile, saved addresses, and orders with their invoice links. */
export type Account = {
  code: string; firstName: string; lastName: string; email: string; phone: string; newsletter: boolean; type: CustomerType
  /** Opened by staff through Login Sebagai Pelanggan. */
  asStaff: boolean
  addresses: CustomerAddress[]
  orders: { number: string; total: number | null; payment_status: string; shipping_status: string; created_at: number; url: string }[]
}
/** The customer's own form on `/akun`. The email stays: it is how the customer signs in. */
export type AccountInput = { firstName: string; lastName: string; phone: string; newsletter: boolean; addresses: CustomerAddressInput[] }

export function parseAccount(value: unknown): { value: AccountInput } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const parsed = parseCustomer({ ...(value as object), email: '', type: 'manual', tags: [], notes: '' })
  if (!parsed || 'errors' in parsed) return parsed
  const { firstName, lastName, phone, newsletter, addresses } = parsed.value
  return { value: { firstName, lastName, phone, newsletter, addresses } }
}

export type SignupInput = { firstName: string; lastName: string; email: string; password: string; newsletter: boolean }
export const PASSWORD_MIN = 8

export function parseSignup(value: unknown): { value: SignupInput } | FieldErrors | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.password !== 'string') return null
  const name = text(v.name).replace(/\s+/g, ' '), email = text(v.email).toLowerCase()
  const errors: Record<string, string> = {}
  if (!name || name.length > CUSTOMER_LIMITS.name * 2) errors.name = 'Isi nama.'
  if (!validEmail(email)) errors.email = 'Isi email yang benar.'
  if (!validNewPassword(v.password)) errors.password = `Password minimal ${PASSWORD_MIN} karakter.`
  if (Object.keys(errors).length) return { errors }
  const [firstName, ...rest] = name.split(' ')
  return { value: { firstName: firstName!.slice(0, CUSTOMER_LIMITS.name), lastName: rest.join(' ').slice(0, CUSTOMER_LIMITS.name), email, password: v.password as string, newsletter: v.newsletter === true } }
}
export const validNewPassword = (value: unknown): value is string => typeof value === 'string' && value.length >= PASSWORD_MIN && value.length <= 128

/**
 * Same-origin redirect path for `?next=` (blocks `//`, `/\`, backslashes, control chars, whitespace, and foreign origins).
 * Mirrors `safeNext` in `src/features/auth/routes/api/auth/google/[action].ts` plus a URL origin check.
 */
export function safeNextPath(value: string | null | undefined, origin: string, fallback = '/akun'): string {
  if (!value || !/^\/(?![/\\])[^\\\s\x00-\x1f\x7f]*$/.test(value)) return fallback
  try {
    const parsed = new URL(value, origin)
    if (parsed.origin !== origin) return fallback
    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`
    if (!/^\/(?![/\\])/.test(normalized)) return fallback
    if (new URL(normalized, origin).origin !== origin) return fallback
    return normalized
  } catch {
    return fallback
  }
}
