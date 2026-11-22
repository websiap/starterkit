// Shapes shared by the donations routes, the Durable Object and the browser. Pure.
import { formatAmount, isCurrency, parseAmount, type Currency } from './money'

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
  region: Region | null
  /** The profile photo's media path, or null when there is none. */
  photo: string | null
  bank: { name: string; account: string; holder: string } | null
}

export type ProfileInput = Pick<Profile, 'name' | 'salutation' | 'email' | 'bio' | 'address' | 'region'>
export type BankInput = { name: string; account: string; holder: string; password: string }

/** One administrative region of the wilayah.id reference data (INVENTORY 9.9). */
export type RegionItem = { code: string; name: string }

/** The structured part of an address. Each level needs its parent; every level is optional. */
export type Region = {
  province: RegionItem | null
  regency: RegionItem | null
  district: RegionItem | null
  village: RegionItem | null
}

const REGION_CODE = /^\d{2}(\.\d{2,4}){0,3}$/

const regionItem = (value: unknown): RegionItem | null => {
  if (!value || typeof value !== 'object') return null
  const { code, name } = value as Record<string, unknown>
  if (typeof code !== 'string' || !REGION_CODE.test(code)) return null
  if (typeof name !== 'string' || !name.trim() || name.length > 120) return null
  return { code, name: name.trim() }
}

/** Validates a structured address. Absent or null means "no region". A given but malformed level, or one that skips
 *  its parent, is invalid (null). An all-empty object is a valid cleared region. Pure. */
export function regionInput(value: unknown): Region | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object') return null
  const given = value as Record<string, unknown>
  const province = regionItem(given.province)
  const regency = regionItem(given.regency)
  const district = regionItem(given.district)
  const village = regionItem(given.village)
  if ((given.province != null && !province) || (given.regency != null && !regency) || (given.district != null && !district) || (given.village != null && !village)) return null
  if ((regency || district || village) && !province) return null
  if ((district || village) && !regency) return null
  if (village && !district) return null
  return { province, regency, district, village }
}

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
  // An absent key and an explicit null both mean "no region"; anything present must parse.
  const region = input.region === undefined ? null : regionInput(input.region)
  if (input.region !== undefined && input.region !== null && region === null) return null
  if (!name || salutation === null || email === null || bio === null || address === null) return null
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null
  return { name, salutation, email: email.toLowerCase(), bio, address, region }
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

// Campaigns and categories (docs/donations/DESIGN.md §3, phase 2).

/** Lifecycle of a campaign, separate from its visibility (`listed`). See the transition table in campaigns.ts. */
export type CampaignStatus = 'draft' | 'review' | 'published' | 'archived'
export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; variant: 'outline' | 'warning' | 'success' | 'secondary' }> = {
  draft: { label: 'Draf', variant: 'outline' },
  review: { label: 'Menunggu tinjauan', variant: 'warning' },
  published: { label: 'Terbit', variant: 'success' },
  archived: { label: 'Diarsipkan', variant: 'secondary' },
}

/** A category (INVENTORY 2.8): unique name and slug, a private flag that keeps its campaigns out of public listings,
 *  a display order, and how many campaigns use it. */
export type Category = { id: number; name: string; slug: string; private: boolean; position: number; campaigns: number }

/** What a category edit may change; a `move` swaps it with its neighbour in the display order. */
export type CategoryInput = { name?: string; private?: boolean; move?: 'up' | 'down' }

export function categoryInput(value: unknown): CategoryInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const patch: CategoryInput = {}
  if (input.name !== undefined) { const name = categoryName(input.name); if (!name) return null; patch.name = name }
  if (input.private !== undefined) { if (typeof input.private !== 'boolean') return null; patch.private = input.private }
  if (input.move !== undefined) { if (input.move !== 'up' && input.move !== 'down') return null; patch.move = input.move }
  return Object.keys(patch).length ? patch : null
}

/** A category name: trimmed, 1–60 characters. */
export const categoryName = (value: unknown) => typeof value === 'string' && value.trim() && value.trim().length <= 60 ? value.trim() : null

/** Browser-safe URL slug of a title: lower case letters, digits and single dashes, at most 60 characters. Pure. */
export const slugify = (value: string) => value.normalize('NFKD').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '')

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
/** A slug as typed by an administrator, or null. */
export const slugInput = (value: unknown) => typeof value === 'string' && SLUG.test(value) && value.length <= 60 ? value : null

/** The public path of a campaign: the short link shared in messages (INVENTORY 2.5). */
export const campaignPath = (slug: string) => `/k/${slug}`

/** A campaign deadline: the calendar date `YYYY-MM-DD` (the whole day counts, in the organization's timezone), or
 *  null for none. A date that does not exist (2026-02-30) is refused. */
export function deadlineDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null
}

const dayFormat = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
/** "30 Mar 2026" for a stored deadline date. Pure. */
export const showDeadline = (deadline: string | null) => deadline ? dayFormat.format(new Date(`${deadline}T00:00:00Z`)) : null

/** One campaign row of the administrator's list. Money is a canonical decimal string in the campaign's currency. */
export type CampaignRow = {
  id: number
  slug: string
  title: string
  categoryId: number
  category: string
  categoryPrivate: boolean
  status: CampaignStatus
  listed: boolean
  currency: Currency
  /** The progress target; null is an unlimited campaign. */
  target: string | null
  deadline: string | null
  updatedAt: number
}

export type CampaignDetail = CampaignRow & {
  location: string
  locationUrl: string
  shortPath: string
  story: string
  /** The campaign's page options (INVENTORY 2.25); null follows the institution-wide default. */
  menuType: 'tab' | 'list' | null
  readmore: boolean | null
  /** The cover image's media path, or null when there is none. */
  cover: string | null
  createdAt: number
  publishedAt: number | null
  archivedAt: number | null
}

/** The editable basics of a campaign. The story, form and payment settings arrive with later slices. */
export type CampaignInput = {
  slug: string
  title: string
  categoryId: number
  currency: Currency
  target: string | null
  deadline: string | null
  location: string
  locationUrl: string
  listed: boolean
}

/**
 * Validates a campaign edit. The target is canonicalised for its currency (`12.5` ringgit becomes `12.50`), and must
 * be positive. The address is a slug as typed. A map link is http(s) or empty. Null when anything is malformed.
 */
export function campaignInput(value: unknown): CampaignInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const title = text(input.title, 160)
  const slug = slugInput(input.slug)
  const location = text(input.location ?? '', 160)
  const locationUrl = text(input.locationUrl ?? '', 500)
  const categoryId = input.categoryId
  if (!title || !slug || location === null || locationUrl === null) return null
  if (typeof categoryId !== 'number' || !Number.isSafeInteger(categoryId) || categoryId <= 0) return null
  if (!isCurrency(input.currency)) return null
  const currency = input.currency
  const raw = input.target
  const units = raw === undefined || raw === null || raw === '' ? null : parseAmount(raw, currency)
  if (units !== null && units <= 0n) return null
  if (raw !== undefined && raw !== null && raw !== '' && units === null) return null
  const deadline = input.deadline === undefined || input.deadline === null || input.deadline === '' ? null : deadlineDate(input.deadline)
  if (input.deadline != null && input.deadline !== '' && deadline === null) return null
  if (locationUrl && !/^https?:\/\/[^\s]+$/i.test(locationUrl)) return null
  return {
    slug, title, categoryId, currency, target: units === null ? null : formatAmount(units, currency), deadline, location, locationUrl,
    listed: input.listed !== false,
  }
}

/** A lifecycle action an administrator may take (see TRANSITIONS in campaigns.ts). */
export type CampaignAction = 'submit' | 'publish' | 'return' | 'archive' | 'reopen'
export const isCampaignAction = (value: unknown): value is CampaignAction =>
  ['submit', 'publish', 'return', 'archive', 'reopen'].includes(value as string)

/** The campaign's page options (INVENTORY 2.25): how its public page arranges its sections, and whether a long story
 *  is cut with a "Baca selengkapnya" expander. Null follows the institution-wide defaults; a value overrides them.
 *  The whole schema is this fixed allowlist — a versioned shape, never free-form settings (DESIGN §6). */
export type PageOptionsInput = { menuType: 'tab' | 'list' | null; readmore: boolean | null }

export function pageOptionsInput(value: unknown): PageOptionsInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  // Exactly the two known keys, both present: the schema is fixed, so an unknown or missing key is a client bug.
  if (Object.keys(input).length !== 2 || !('menuType' in input) || !('readmore' in input)) return null
  const menuType = input.menuType
  if (menuType !== null && menuType !== 'tab' && menuType !== 'list') return null
  const readmore = input.readmore
  if (readmore !== null && typeof readmore !== 'boolean') return null
  return { menuType, readmore: readmore }
}

/** The campaign's story (INVENTORY 2.5): constrained rich text as an HTML source. The server sanitizes it on save
 *  (sanitize.ts), so this only checks that it is a string the editor could have sent. Empty clears the story. */
export function storyInput(value: unknown): string | null {
  return typeof value === 'string' && value.length <= 50_000 ? value : null
}

/** One campaign update ("kabar", INVENTORY 2.9): a title, a rich-text body, and the date it shows, which the team may
 *  set into the past (a report written late still shows on its week). */
export type CampaignUpdate = { id: number; title: string; body: string; shownAt: string; createdAt: number; updatedAt: number }

export type UpdateInput = { title: string; body: string; shownAt: string | null }

/** Validates an update. An absent or empty `shownAt` means today (UTC); a given one must be a real calendar date. */export function updateInput(value: unknown): UpdateInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const title = text(input.title, 160)
  if (!title || typeof input.body !== 'string' || input.body.length > 50_000) return null
  const raw = input.shownAt
  const shownAt = raw === undefined || raw === null || raw === '' ? null : deadlineDate(raw)
  if (raw != null && raw !== '' && shownAt === null) return null
  return { title, body: input.body, shownAt }
}

const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10)

/** The campaign's CS team (DESIGN §3 `campaign_cs`): who takes new donations, with what weight. `assigned` counts the
 *  donations given to this member so far; it grows in the donation transaction (phase 3). */
export type CampaignCs = { userId: number; name: string; weight: number; assigned: number; canMarkPaid: boolean }

/** What a CS membership edit may change: the weight, or null to remove the member from the campaign. */
export type CampaignCsInput = { weight: number | null }

/** Accepts `null` (remove) or `{ weight }`; `{ weight: null }` removes too. A weight is a whole number 1–1000. */
export function campaignCsInput(value: unknown): CampaignCsInput | null {
  if (value === null) return { weight: null }
  if (!value || typeof value !== 'object') return null
  const weight = (value as Record<string, unknown>).weight
  if (weight === null) return { weight: null }
  if (typeof weight !== 'number' || !Number.isSafeInteger(weight) || weight < 1 || weight > 1000) return null
  return { weight }
}

/** The CS tab of a campaign: its assigned members, and the CS members it could still assign. */
export type CampaignCsPage = { members: CampaignCs[]; eligible: { userId: number; name: string }[] }

/** A campaign as the public page shows it: published, or archived at its old link. No draft, no contact data. The
 *  story and updates are already sanitized on save; the page renders them as HTML. `menuType` and `readmore` are the
 *  effective page options: the campaign's override, else the institution-wide default (INVENTORY 2.25). */
export type PublicCampaign = {
  slug: string
  title: string
  category: string
  status: 'published' | 'archived'
  currency: Currency
  target: string | null
  deadline: string | null
  location: string
  locationUrl: string
  shortPath: string
  story: string
  menuType: 'tab' | 'list'
  readmore: boolean
  /** The cover image's media path, or null when there is none. */
  cover: string | null
  updates: { id: number; title: string; shownAt: string; body: string }[]
}

/** How much of the story is shown before "Baca selengkapnya" (INVENTORY 2.25 `readmore_description`). */
export const READMORE_LIMIT = 1200

/** The story's opening for the public page: when the page's readmore option says so and the story is long enough to
 *  be worth cutting, cut after a paragraph so no markup is broken; the page shows the rest behind an expander. */
export function readmoreCut(html: string, limit = READMORE_LIMIT): string | null {
  if (html.length <= limit) return null
  const cut = html.lastIndexOf('</p>', limit)
  return cut === -1 ? html.slice(0, limit) : html.slice(0, cut + 4)
}
