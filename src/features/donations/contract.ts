// Shapes shared by the donations routes, the Durable Object and the browser. Pure.

export type DomainError = { error: string; status: 400 | 403 | 404 | 409 | 429 }

export type SignupInput = { name: string; whatsapp: string; password: string; email: string; consent: boolean }

/** The signed-in person's own profile. `null` fields are not set yet. */
export type Profile = {
  partyId: number
  name: string
  salutation: string
  whatsapp: string | null
  whatsappVerified: boolean
  email: string
  bio: string
  address: string
  bank: { name: string; account: string; holder: string } | null
}

export type ProfileInput = Pick<Profile, 'name' | 'salutation' | 'email' | 'bio' | 'address'>
export type BankInput = { name: string; account: string; holder: string; password: string }

const text = (value: unknown, max: number) => typeof value === 'string' && value.trim().length <= max ? value.trim() : null

/** Validates a profile edit; null when a field is missing or too long. */
export function profileInput(value: unknown): ProfileInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const name = text(input.name, 120)
  const salutation = text(input.salutation ?? '', 20)
  const email = text(input.email ?? '', 254)
  const bio = text(input.bio ?? '', 1000)
  const address = text(input.address ?? '', 500)
  if (!name || salutation === null || email === null || bio === null || address === null) return null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  return { name, salutation, email: email.toLowerCase(), bio, address }
}

/** Validates a bank change; the password is checked by the server. */
export function bankInput(value: unknown): BankInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const name = text(input.name, 60)
  const account = text(input.account, 40)
  const holder = text(input.holder, 120)
  if (!name || !account || !holder || !/^[0-9 -]{4,40}$/.test(account) || typeof input.password !== 'string' || input.password.length > 128) return null
  return { name, account: account.replace(/[ -]/g, ''), holder, password: input.password }
}

/** A row of the administrator's member list: an account, or a party whose login was deleted (`kind` none). */
export type Member = {
  key: string
  userId: number | null
  partyId: number | null
  name: string
  whatsapp: string | null
  whatsappVerified: boolean
  kind: 'admin' | 'cs' | 'member' | 'none'
  active: boolean
  canMarkPaid: boolean
}

export type StaffInput = { cs: boolean; canMarkPaid: boolean }

export function staffInput(value: unknown): StaffInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  if (typeof input.cs !== 'boolean' || (input.canMarkPaid !== undefined && typeof input.canMarkPaid !== 'boolean')) return null
  return { cs: input.cs, canMarkPaid: input.cs && input.canMarkPaid === true }
}

export type Roles = { admin: boolean; cs: { canMarkPaid: boolean } | null }
