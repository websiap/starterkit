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

export type VerificationStatus = 'draft' | 'review' | 'verified' | 'rejected' | 'banned'

/**
 * Personal identity verification: what a fundraiser needs before a payout (user decision 2026-11-22; there is no
 * organization verification). The documents in display order; `required` ones must be there to submit.
 */
export const VERIFICATION_SLOTS: { slot: string; label: string; required: boolean }[] = [
  { slot: 'ktp', label: 'KTP', required: true },
  { slot: 'selfie', label: 'Swafoto dengan KTP', required: true },
]

/** The typed fields, with labels; every field is required to submit. */
export const VERIFICATION_FIELDS: { field: string; label: string; max: number }[] = [
  { field: 'idName', label: 'Nama di KTP', max: 120 },
]

/** Keeps the known fields, trimmed; null when one is not text or too long. Empty fields are allowed in a draft. */
export function verificationDetails(value: unknown): Record<string, string> | null {
  const input = value && typeof value === 'object' ? value as Record<string, unknown> : null
  if (!input) return null
  const details: Record<string, string> = {}
  for (const { field, max } of VERIFICATION_FIELDS) {
    const text = input[field] ?? ''
    if (typeof text !== 'string' || text.trim().length > max) return null
    details[field] = text.trim()
  }
  return details
}

/** The member's own view: no document contents, only which slots are filled. */
export type MyVerification = {
  status: VerificationStatus
  details: Record<string, string>
  documents: string[]
  reason: string
}

export type VerificationRow = {
  id: number
  status: VerificationStatus
  name: string
  whatsapp: string | null
  documents: number
  submittedAt: number | null
  decidedAt: number | null
}

export type VerificationDetail = VerificationRow & {
  details: Record<string, string>
  reason: string
  party: { address: string; bank: string | null; whatsappVerified: boolean }
  slots: { slot: string; label: string; required: boolean; present: boolean }[]
  log: { at: number; actor: string; action: string; note: string }[]
}

export type VerificationAction = 'approve' | 'reject' | 'ban' | 'revoke' | 'unban'
export const isVerificationAction = (value: unknown): value is VerificationAction => ['approve', 'reject', 'ban', 'revoke', 'unban'].includes(value as string)
