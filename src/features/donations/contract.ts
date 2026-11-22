// Shapes shared by the donations routes, the Durable Object and the browser. Pure.

export type DomainError = { error: string; status: 400 | 403 | 404 | 409 | 429 }

export type SignupInput = { name: string; whatsapp: string; password: string; email: string; consent: boolean }

/** 6281234567890 → 0812-3456-7890 for Indonesian numbers; others with a +. Pure, for the browser and the server. */
export const showNumber = (digits: string) => digits.startsWith('62')
  ? `0${digits.slice(2)}`.replace(/^(\d{4})(\d{4})(\d+)$/, '$1-$2-$3')
  : `+${digits}`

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

/** Reverse WhatsApp verification (DESIGN §2): `verify` proves the login number, `change` proves a new one. */
export type CodePurpose = 'verify' | 'change'
export const CODE_PURPOSE_LABEL: Record<CodePurpose, string> = { verify: 'Verifikasi nomor akun', change: 'Ganti nomor akun' }

/** One open code of the caller: what it proves and how long it still waits. The code itself is shown once, at creation. */
export type MyCode = { id: number; purpose: CodePurpose; number: string; createdAt: number; expiresAt: number }

/** Validates a code request: `{ purpose: 'verify' }` or `{ purpose: 'change', number, password }`. */
export function codeRequestInput(value: unknown): { purpose: CodePurpose; number?: string; password?: string } | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  if (input.purpose === 'verify') return { purpose: 'verify' }
  if (input.purpose !== 'change') return null
  const number = typeof input.number === 'string' ? input.number.trim() : ''
  if (!number || number.length > 40 || typeof input.password !== 'string' || input.password.length > 128) return null
  return { purpose: 'change', number, password: input.password }
}

/** A code waiting in the CS queue: whose, which number it proves, and until when. */
export type PendingCode = {
  id: number
  name: string
  whatsapp: string | null
  number: string
  purpose: CodePurpose
  createdAt: number
  expiresAt: number
}

/** The CS or administrator action on one code: the message arrived (`match`, with the code) or it did not (`cancel`). */
export type CodeAction = 'match' | 'cancel'
export const isCodeAction = (value: unknown): value is CodeAction => value === 'match' || value === 'cancel'

/** A password reset a member asked CS for (DESIGN §2). The administrator sets the temporary password. */
export type ResetRequest = {
  id: number
  userId: number | null
  name: string
  whatsapp: string | null
  note: string
  requestedAt: number
  requestedBy: string
}

/** Validates a reset request: why the identity counts as confirmed (a call or message to the number on file). */
export function resetRequestInput(value: unknown): { userId: number; note: string } | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const userId = input.userId
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0 || !note || note.length > 500) return null
  return { userId, note }
}
