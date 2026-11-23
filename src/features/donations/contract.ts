// Shapes shared by the donations routes, the Durable Object and the browser. Pure.
import { fieldKey, FORM_ALLOCS, FORM_TYPES, MONEY_LIMIT, moneyOk, PAKET_UNITS, QURBAN_SHARES, ZAKAT_KINDS, variantAnswerInput, type FormAlloc, type FormConfig, type FormField, type FormSpec, type FormType, type VariantAnswer, type ZakatKind } from './form-meta'
import { formatAmount, isCurrency, parseAmount, type Currency } from './money'
import { whatsappNumber } from './whatsapp'

export type DomainError = { error: string; status: 400 | 401 | 403 | 404 | 409 | 429 }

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
  /** The campaign's donation form type (INVENTORY 3.1), as configured in the workspace. */
  formType: FormType | null
  /** The campaign's unique-code setting (INVENTORY 2.15). */
  uniqueCode: UniqueCodeSetting
  /** The campaign's distribution choices (INVENTORY 2.18, 2.24; PLAN phase 8 item 3): social proof and the CTA. */
  distribution: CampaignDistribution
  /** The campaign's own pixel ids (phase 8 item 4): each null column follows the institution, and an empty string on a
   *  set column means that tag is off for this campaign. */
  tracking: CampaignTracking
  /** The cover image's media path, or null when there is none. */
  cover: string | null
  createdAt: number
  publishedAt: number | null
  archivedAt: number | null
}

/** Where the social-proof card sits on the page (INVENTORY 2.18 `socialproof_position`). */
export const PROOF_POSITIONS = [
  { value: 'bottom-left', label: 'Kiri bawah' },
  { value: 'bottom-right', label: 'Kanan bawah' },
  { value: 'top-left', label: 'Kiri atas' },
  { value: 'top-right', label: 'Kanan atas' },
] as const
export type ProofPosition = (typeof PROOF_POSITIONS)[number]['value']

/** How a SocialProof card reads: a floating toast, a card with a heading, or one line that scrolls. */
export const PROOF_STYLES = [
  { value: 'toast', label: 'Kartu melayang' },
  { value: 'card', label: 'Kartu dengan judul' },
  { value: 'ticker', label: 'Satu baris berjalan' },
] as const
export type ProofStyle = (typeof PROOF_STYLES)[number]['value']

/** How the call to donate appears (INVENTORY 2.24): a bar that follows the page, inside the page, or a popup form. */
export const CTA_MODES = [
  { value: 'fixed', label: 'Bar mengikuti layar' },
  { value: 'inline', label: 'Di dalam halaman' },
  { value: 'popup', label: 'Popup formulir' },
] as const
export type CtaMode = (typeof CTA_MODES)[number]['value']

/** A campaign's distribution: its own social proof and call-to-action, over the institution-wide defaults. Every
 *  value is an allowlisted choice or a bounded string; nothing here is markup or a script. */
export type CampaignDistribution = {
  proofEnabled: boolean | null
  /** The card's text; `{nama}`, `{nominal}` and `{kampanye}` are filled from the real gift. */
  proofText: string
  proofPosition: ProofPosition | null
  ctaMode: CtaMode | null
  /** The generic external button (INVENTORY 2.24/2.26): a label, and a link the server cleans before rendering. */
  externalLabel: string
  externalUrl: string
}

const PROOF_TEXT_MAX = 200

/** A proof text: plain text only, no markup, trimmed and bounded. Empty follows the institution-wide text. */
export function proofText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[<>]/g, '').trim().slice(0, PROOF_TEXT_MAX) : ''
}

/** An external link: http(s) only, absolute, cleaned of whitespace. Anything else is cleared rather than rendered. */
export function externalUrl(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!/^https?:\/\/[^\s]+$/i.test(text) || text.length > 300) return ''
  try {
    const url = new URL(text)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString().slice(0, 300) : ''
  } catch { return '' }
}

/** Validates the distribution editor's payload; the whole shape must be present, so a client bug is a 400. */
export function distributionInput(value: unknown): CampaignDistribution | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const keys = ['proofEnabled', 'proofText', 'proofPosition', 'ctaMode', 'externalLabel', 'externalUrl']
  if (Object.keys(input).length !== keys.length || keys.some(key => !(key in input))) return null
  const proofEnabled = input.proofEnabled
  if (proofEnabled !== null && typeof proofEnabled !== 'boolean') return null
  if (input.proofPosition !== null && !PROOF_POSITIONS.some(entry => entry.value === input.proofPosition)) return null
  if (input.ctaMode !== null && !CTA_MODES.some(entry => entry.value === input.ctaMode)) return null
  if (typeof input.externalLabel !== 'string') return null
  return {
    proofEnabled,
    proofText: proofText(input.proofText),
    proofPosition: input.proofPosition as ProofPosition | null,
    ctaMode: input.ctaMode as CtaMode | null,
    externalLabel: input.externalLabel.trim().slice(0, 40),
    externalUrl: externalUrl(input.externalUrl),
  }
}

/** A campaign's tracking override (INVENTORY 2.17): the state column plus the three ids, all validated by their own
 *  shapes. The Conversion API credential is an institution-wide private setting, never a per-campaign value. */
export type CampaignTracking = {
  /** null follows the institution's switch; false turns every tag off on this campaign's page. */
  enabled: boolean | null
  metaPixelId: string
  tiktokPixelId: string
  gtmId: string
}

/** Validates the tracking override: the whole allowlisted shape, each id either empty or matching its provider's form. */
export function trackingInput(value: unknown): CampaignTracking | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const keys = ['enabled', 'metaPixelId', 'tiktokPixelId', 'gtmId']
  if (Object.keys(input).length !== keys.length || keys.some(key => !(key in input))) return null
  if (input.enabled !== null && typeof input.enabled !== 'boolean') return null
  const ids = ['metaPixelId', 'tiktokPixelId', 'gtmId'].map(key => typeof input[key] === 'string' ? (input[key] as string).trim() : null)
  if (ids.some(id => id === null || id.length > 32)) return null
  const [metaPixelId, tiktokPixelId, gtmId] = ids as [string, string, string]
  if (metaPixelId && !/^\d{6,20}$/.test(metaPixelId)) return null
  if (tiktokPixelId && !/^[A-Za-z0-9-]{6,32}$/.test(tiktokPixelId)) return null
  if (gtmId && !/^GTM-[A-Za-z0-9]{4,12}$/.test(gtmId.toUpperCase())) return null
  return { enabled: input.enabled as boolean | null, metaPixelId, tiktokPixelId, gtmId: gtmId.toUpperCase() }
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
  uniqueCode: UniqueCodeSetting
}

/** The per-campaign unique-code setting (INVENTORY 2.15): off, a fixed surcharge, or a random surcharge allocated
 *  transactionally per bank account and amount (DESIGN §4). Codes live in 1–999; 0 would mean no surcharge. */
export type UniqueCodeMode = 'off' | 'fixed' | 'random'
export type UniqueCodeSetting = { mode: UniqueCodeMode; fixed: number | null; min: number | null; max: number | null }

export function uniqueCodeInput(value: unknown): UniqueCodeSetting | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const mode = input.mode
  const int = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= 999 ? v : null
  if (mode === 'off') return { mode, fixed: null, min: null, max: null }
  if (mode === 'fixed') {
    const fixed = int(input.fixed)
    return fixed === null ? null : { mode, fixed, min: null, max: null }
  }
  if (mode === 'random') {
    const min = input.min === undefined || input.min === null || input.min === '' ? 1 : int(input.min)
    const max = input.max === undefined || input.max === null || input.max === '' ? 999 : int(input.max)
    if (min === null || max === null || min > max) return null
    return { mode, fixed: null, min, max }
  }
  return null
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
    uniqueCode: uniqueCodeInput(input.uniqueCode) ?? { mode: 'off', fixed: null, min: null, max: null },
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

/** The campaign's donation form (INVENTORY 3.1–3.11, the prototype's "Formulir donasi"): the variant, its
 *  configuration, the donor side, extra fields and the optional total formula, and the texts. Stored as a versioned
 *  validated configuration — this allowlist is the whole schema, never free-form settings (DESIGN §6). */
export type CampaignForm = FormSpec & { version: number; since: number | null }

const str = (value: unknown, max: number) => (typeof value === 'string' && value.length <= max ? value : null)
const bool = (value: unknown) => (typeof value === 'boolean' ? value : null)
const int = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null)

/** Validates one variant's configuration against its fixed allowlist. Returns null on any unknown key, wrong type,
 *  out-of-range money value or broken structure — a client bug, answered 400. */
export function formConfigInput(type: FormType, value: unknown): FormConfig | null {
  if (!value || typeof value !== 'object') return null
  const c = value as Record<string, unknown>
  // The editor echoes the discriminated `kind` back; it must agree with the type (the editor's copy round-trips it).
  if (c.kind !== undefined && c.kind !== type) return null
  const money = (v: unknown): number | null | 'bad' => {
    if (v === null) return null
    if (typeof v !== 'number' || !moneyOk(v)) return 'bad'
    return v
  }
  const moneyField = (v: unknown): number | null | 'bad' => {
    const m = money(v)
    return m === 'bad' || m === null ? m : m
  }
  switch (type) {
    case 'preset-card': case 'preset-list': {
      if (!Array.isArray(c.amounts) || c.amounts.length === 0 || c.amounts.length > 20) return null
      const amounts = []
      for (const raw of c.amounts) {
        if (!raw || typeof raw !== 'object') return null
        const row = raw as Record<string, unknown>
        const n = int(row.n)
        if (n === null || n <= 0 || n > MONEY_LIMIT) return null
        if (type === 'preset-list') {
          const l = str(row.l, 60)
          if (l === null) return null
          amounts.push({ n, l, pop: row.pop === true })
          if (Object.keys(row).some(k => !['n', 'l', 'pop'].includes(k))) return null
        } else {
          amounts.push({ n, pop: row.pop === true })
          if (Object.keys(row).some(k => !['n', 'pop'].includes(k))) return null
        }
      }
      const min = moneyField(c.min), max = moneyField(c.max)
      if (min === 'bad' || max === 'bad') return null
      if (Object.keys(c).some(k => !['kind', 'amounts', 'other', 'min', 'max'].includes(k))) return null
      return type === 'preset-card'
        ? { kind: 'preset-card', amounts: amounts as { n: number; pop: boolean }[], other: c.other === true, min, max }
        : { kind: 'preset-list', amounts: amounts as { n: number; l: string; pop: boolean }[], other: c.other === true, min, max }
    }
    case 'bebas': {
      const min = moneyField(c.min), max = moneyField(c.max), suggest = moneyField(c.suggest)
      if (min === 'bad' || max === 'bad' || suggest === 'bad') return null
      if (Object.keys(c).some(k => !['kind', 'min', 'max', 'suggest'].includes(k))) return null
      return { kind: 'bebas', min, max, suggest }
    }
    case 'paket': {
      const name = str(c.name, 60), price = int(c.price)
      if (name === null || name.trim() === '' || price === null || price <= 0 || price > MONEY_LIMIT) return null
      if (!PAKET_UNITS.includes(c.unit as (typeof PAKET_UNITS)[number])) return null
      const max = int(c.max)
      if (max !== null && (max < 1 || max > 10_000)) return null
      if (Object.keys(c).some(k => !['kind', 'name', 'price', 'unit', 'max'].includes(k))) return null
      return { kind: 'paket', name, price, unit: c.unit as (typeof PAKET_UNITS)[number], max }
    }
    case 'multi': {
      if (!Array.isArray(c.items) || c.items.length === 0 || c.items.length > 20) return null
      const items = []
      for (const raw of c.items) {
        if (!raw || typeof raw !== 'object') return null
        const row = raw as Record<string, unknown>
        const l = str(row.l, 60), n = int(row.n)
        if (l === null || l.trim() === '' || n === null || n <= 0 || n > MONEY_LIMIT) return null
        if (Object.keys(row).some(k => !['l', 'n'].includes(k))) return null
        items.push({ l, n })
      }
      const max = int(c.max)
      if (max !== null && (max < 1 || max > 10_000)) return null
      if (Object.keys(c).some(k => !['kind', 'items', 'max'].includes(k))) return null
      return { kind: 'multi', items, max }
    }
    case 'qurban': {
      if (!Array.isArray(c.animals) || c.animals.length === 0 || c.animals.length > 10) return null
      const animals = []
      for (const raw of c.animals) {
        if (!raw || typeof raw !== 'object') return null
        const row = raw as Record<string, unknown>
        const l = str(row.l, 60), n = int(row.n)
        if (l === null || l.trim() === '' || n === null || n <= 0 || n > MONEY_LIMIT) return null
        if (!QURBAN_SHARES.includes(row.share as (typeof QURBAN_SHARES)[number])) return null
        if (Object.keys(row).some(k => !['l', 'share', 'n'].includes(k))) return null
        animals.push({ l, share: row.share as (typeof QURBAN_SHARES)[number], n })
      }
      if (Object.keys(c).some(k => !['kind', 'animals'].includes(k))) return null
      return { kind: 'qurban', animals }
    }
    case 'zakat': {
      const gold = int(c.gold), grain = int(c.grain)
      if (gold === null || gold <= 0 || gold > MONEY_LIMIT || grain === null || grain <= 0 || grain > MONEY_LIMIT) return null
      if (!Array.isArray(c.kinds) || c.kinds.length === 0 || c.kinds.length > ZAKAT_KINDS.length) return null
      const kinds: ZakatKind[] = []
      for (const k of c.kinds) {
        if (typeof k !== 'string' || !ZAKAT_KINDS.includes(k as (typeof ZAKAT_KINDS)[number])) return null
        if (kinds.includes(k as (typeof ZAKAT_KINDS)[number])) return null
        kinds.push(k as (typeof ZAKAT_KINDS)[number])
      }
      if (Object.keys(c).some(k => !['kind', 'gold', 'grain', 'kinds'].includes(k))) return null
      return { kind: 'zakat', gold, grain, kinds }
    }
    case 'fitrah': {
      const price = int(c.price)
      if (price === null || price <= 0 || price > MONEY_LIMIT) return null
      const max = int(c.max)
      if (max !== null && (max < 1 || max > 10_000)) return null
      if (Object.keys(c).some(k => !['kind', 'price', 'max'].includes(k))) return null
      return { kind: 'fitrah', price, max }
    }
  }
}

/** Validates the whole form the editor sends. Every section is required with exactly its own keys — the schema is
 *  fixed, so an unknown or missing key is a client bug and answers 400. */
export function formInput(value: unknown): (Omit<FormSpec, 'config'> & { config: unknown; type: FormType }) | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  if (Object.keys(input).some(k => !['type', 'config', 'donor', 'fields', 'formula', 'texts'].includes(k))) return null
  const type = input.type
  if (typeof type !== 'string' || !FORM_TYPES.includes(type as FormType)) return null

  const donor = input.donor
  if (!donor || typeof donor !== 'object') return null
  const d = donor as Record<string, unknown>
  if (Object.keys(d).some(k => !['sapaan', 'sapaanOptions', 'anonim', 'anonimLabel', 'doa', 'email', 'login'].includes(k))) return null
  const sapaan = bool(d.sapaan), anonim = bool(d.anonim), doa = bool(d.doa), email = bool(d.email), login = bool(d.login)
  if (sapaan === null || anonim === null || doa === null || email === null || login === null) return null
  const sapaanOptions = str(d.sapaanOptions, 120), anonimLabel = str(d.anonimLabel, 60)
  if (sapaanOptions === null || anonimLabel === null) return null

  if (!Array.isArray(input.fields) || input.fields.length > 10) return null
  const fields: FormField[] = []
  const keys = new Set<string>(['total'])
  for (const raw of input.fields) {
    if (!raw || typeof raw !== 'object') return null
    const row = raw as Record<string, unknown>
    if (Object.keys(row).some(k => !['label', 'type', 'req', 'options'].includes(k))) return null
    const label = str(row.label, 80)
    if (label === null || label.trim() === '') return null
    if (row.type !== 'angka' && row.type !== 'teks' && row.type !== 'pilihan') return null
    const req = bool(row.req)
    if (req === null) return null
    let options: string[] = []
    if (row.type === 'pilihan') {
      if (!Array.isArray(row.options) || row.options.length < 2 || row.options.length > 10) return null
      for (const o of row.options) {
        const option = str(o, 60)
        if (option === null || option.trim() === '') return null
        options.push(option)
      }
    } else if (row.options !== undefined && (!Array.isArray(row.options) || row.options.length > 0)) return null
    if (row.type === 'angka') {
      const key = fieldKey(label)
      if (!key || keys.has(key)) return null
      keys.add(key)
    }
    fields.push({ label, type: row.type, req, options })
  }

  const formula = input.formula
  if (formula !== null && (!formula || typeof formula !== 'object')) return null
  let parsedFormula: { on: boolean; expr: string } | null = null
  if (formula) {
    const f = formula as Record<string, unknown>
    if (Object.keys(f).some(k => !['on', 'expr'].includes(k))) return null
    const on = bool(f.on), expr = str(f.expr, 200)
    if (on === null || expr === null) return null
    parsedFormula = { on, expr }
  }

  const texts = input.texts
  if (!texts || typeof texts !== 'object') return null
  const t = texts as Record<string, unknown>
  if (Object.keys(t).some(k => !['title', 'alloc', 'intro', 'info', 'button'].includes(k))) return null
  const title = str(t.title, 80), intro = str(t.intro, 300), info = str(t.info, 300), button = str(t.button, 40)
  if (title === null || intro === null || info === null || button === null) return null
  if (t.alloc !== null && (typeof t.alloc !== 'string' || !FORM_ALLOCS.includes(t.alloc as FormAlloc))) return null

  return { type: type as FormType, config: input.config, donor: { sapaan, sapaanOptions, anonim, anonimLabel, doa, email, login }, fields, formula: parsedFormula, texts: { title, alloc: (t.alloc ?? 'Donasi') as FormAlloc, intro, info, button } }
}

/** The names the total formula may use: `total` and every `angka` field's key. */
export const formulaNames = (fields: FormField[]) => ['total', ...fields.filter(f => f.type === 'angka').map(f => fieldKey(f.label))]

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
 *  effective page options: the campaign's override, else the institution-wide default (INVENTORY 2.25). The donation
 *  form is the campaign's current version: the box renders it and the checkout re-reads the same version. */
export type PublicCampaign = {
  id: number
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
  /** The deadline has passed in the organization's timezone: the page stays, but takes no donation (the checkout
   *  refuses one too). */
  ended: boolean
  /** The cover image's media path, or null when there is none. */
  cover: string | null
  updates: { id: number; title: string; shownAt: string; body: string }[]
  form: CampaignForm | null
  /** The confirmed total (the payable of the paid donations) and how many paid donations there are. A campaign
   *  without donations yet reports null and 0; the page shows an empty progress. */
  collected: string | null
  donors: number
  /** The collected share of the target, 0–100 with one decimal; null without a target. */
  progress: number | null
  /** The active manual-transfer bank accounts donors may pay to (INVENTORY 6.1); public on the invoice. */
  banks: { id: number; label: string; number: string; holder: string }[]
  /** The effective social proof of this page (INVENTORY 2.18): the campaign's choice, else the institution's. */
  proof: EffectiveProof
  /** The effective call to action (INVENTORY 2.24), and the generic external button when one is set. */
  cta: { mode: CtaMode; external: { label: string; url: string } | null }
}

/** The social proof a page actually shows: whether it is on, its text, where its card sits, and how it times itself. */
export type EffectiveProof = {
  enabled: boolean
  text: string
  position: ProofPosition
  style: ProofStyle
  /** Seconds before the first card, and between two cards. */
  delay: number
  interval: number
}

/** One card of the public campaign listing (the prototype's `pub-beranda.html`): published, listed, in a public
 *  category. The collected total is the payable of the paid donations; the card's progress uses it. */
export type PublicCampaignCard = {
  slug: string
  title: string
  category: string
  categorySlug: string
  /** The category's place in the team's order, so the listing's tabs follow it rather than the newest campaign. */
  categoryPosition: number
  currency: Currency
  target: string | null
  deadline: string | null
  cover: string | null
  /** The campaign's donation form type; the listing's zakat card links to a zakat campaign. */
  formType: FormType | null
  collected: string | null
  donors: number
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

/** The donor side of a donation submission (the box's step 2), already normalized. When the form requires login the
 *  contact comes from the donor's account at checkout, so those fields stay empty here. `answers` carries the custom
 *  fields' answers under their formula keys; an `angka` answer is a canonical decimal string. */
export type DonationDonor = {
  salutation: string
  name: string
  whatsapp: string
  email: string
  anonim: boolean
  prayer: string
  answers: Record<string, string>
}

/** Validates the donor side of a donation submission against the form's own options (INVENTORY 3.10–3.12): only the
 *  options the form switched on may carry a value, required custom fields must be answered, a choice answer must be
 *  one of the field's options and an `angka` answer a canonical number. The server recomputes the amounts elsewhere
 *  (form-meta's computeVariant); this only decides whose contact and answers may be stored. Pure. */
export function donationDonor(form: FormSpec, value: unknown, opts: { loggedIn: boolean; currency: Currency }): DonationDonor | DomainError {
  if (!value || typeof value !== 'object') return { error: 'Isi data donatur.', status: 400 }
  const input = value as Record<string, unknown>
  if (Object.keys(input).some(k => !['salutation', 'name', 'whatsapp', 'email', 'anonim', 'prayer', 'answers'].includes(k))) {
    return { error: 'Isi data donatur.', status: 400 }
  }
  const donor = form.donor
  const answers: Record<string, string> = {}
  const raw = input.answers && typeof input.answers === 'object' ? input.answers as Record<string, unknown> : {}
  for (const field of form.fields) {
    const key = fieldKey(field.label)
    const given = raw[key]
    if (given === undefined || given === '') {
      if (field.req) return { error: `Isi ${field.label}.`, status: 400 }
      continue
    }
    if (typeof given !== 'string') return { error: `Isi ${field.label}.`, status: 400 }
    if (field.type === 'pilihan' && !field.options.includes(given)) return { error: `Pilihan ${field.label} tidak tersedia.`, status: 400 }
    if (field.type === 'angka' && parseAmount(given, opts.currency) === null) return { error: `Isi ${field.label} dengan angka yang valid.`, status: 400 }
    if (field.type === 'teks' && given.length > 200) return { error: `${field.label} maksimal 200 karakter.`, status: 400 }
    answers[key] = given
  }
  if (Object.keys(raw).some(k => !form.fields.some(f => fieldKey(f.label) === k))) {
    return { error: 'Isi data donatur.', status: 400 }
  }
  const anonim = input.anonim === true
  if (anonim && !donor.anonim) return { error: 'Donasi anonim tidak tersedia di formulir ini.', status: 400 }
  const prayer = typeof input.prayer === 'string' ? input.prayer.trim() : ''
  if (prayer && !donor.doa) return { error: 'Doa tidak tersedia di formulir ini.', status: 400 }
  if (prayer.length > 280) return { error: 'Doa maksimal 280 karakter.', status: 400 }
  if (donor.login) {
    // The contact is the account's; the checkout takes it from the party (DESIGN §3). A guest is asked to sign in.
    if (!opts.loggedIn) return { error: 'Masuk untuk berdonasi di formulir ini.', status: 403 }
    return { salutation: '', name: '', whatsapp: '', email: '', anonim, prayer, answers }
  }
  const salutation = typeof input.salutation === 'string' ? input.salutation : ''
  const options = donor.sapaanOptions.split(',').map(o => o.trim()).filter(Boolean)
  if (salutation && (!donor.sapaan || !options.includes(salutation))) return { error: 'Sapaan tidak tersedia.', status: 400 }
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 120) return { error: 'Isi nama (maks. 120 karakter).', status: 400 }
  const whatsapp = typeof input.whatsapp === 'string' ? input.whatsapp : ''
  const number = whatsappNumber(whatsapp)
  if (!number) return { error: 'Isi nomor WhatsApp yang valid, misalnya 0812 3456 7890.', status: 400 }
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (email) {
    if (!donor.email) return { error: 'Email tidak tersedia di formulir ini.', status: 400 }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'Email tidak valid. Kosongkan bila tidak ada.', status: 400 }
  }
  return { salutation, name, whatsapp: number, email, anonim, prayer, answers }
}

/** A manual-transfer bank account (INVENTORY 6.1): the label donors see, the account number and the holder. */
export type PaymentAccount = { id: number; label: string; number: string; holder: string; active: boolean }
export type PaymentAccountInput = { label: string; number: string; holder: string; active: boolean }

export function paymentAccountInput(value: unknown): PaymentAccountInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const label = typeof input.label === 'string' ? input.label.trim() : ''
  const number = typeof input.number === 'string' ? input.number.trim() : ''
  const holder = typeof input.holder === 'string' ? input.holder.trim() : ''
  if (!label || label.length > 60 || !number || number.length > 40 || /\n/.test(number) || !holder || holder.length > 120) return null
  return { label, number, holder, active: input.active !== false }
}

/** What the box submits (DESIGN §4.1). The idempotency `key` is generated in the browser and kept across retries;
 *  everything else is re-validated server-side. The device/attribution data is read from the request, not the body. */
export type CheckoutInput = {
  key: string
  campaignId: number
  answer: VariantAnswer
  donor: unknown
  bankAccountId: number | null
  referralCode: string
  utm: UtmInput
  /** The event id the browser made when the donor started the checkout (optional). The Conversion API reuses it, so a
   *  browser event and the server's conversion for one gift dedupe instead of counting twice. */
  eventId: string
}

/** The six UTM fields (DESIGN §7, INVENTORY 4.6), trimmed and cut to the column's limit. Attribution is stored with
 *  the submission; a visit without a submission is not recorded, so every UTM number in a report is a submission. */
export type UtmInput = { source: string; medium: string; campaign: string; term: string; content: string; id: string }
export const UTM_LIMIT = 100
const UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content', 'id'] as const

export function utmInput(value: unknown): UtmInput {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const field = (name: (typeof UTM_KEYS)[number]) => {
    const raw = record[name]
    return typeof raw === 'string' ? raw.trim().slice(0, UTM_LIMIT) : ''
  }
  return { source: field('source'), medium: field('medium'), campaign: field('campaign'),
    term: field('term'), content: field('content'), id: field('id') }
}

const KEY_TEST = /^[A-Za-z0-9_-]{16,128}$/

export function checkoutInput(value: unknown): CheckoutInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const key = input.key
  if (typeof key !== 'string' || !KEY_TEST.test(key)) return null
  const campaignId = input.campaignId
  if (typeof campaignId !== 'number' || !Number.isSafeInteger(campaignId) || campaignId <= 0) return null
  const answer = variantAnswerInput(input.answer)
  if (!answer) return null
  const bankAccountId = input.bankAccountId
  if (bankAccountId !== null && (typeof bankAccountId !== 'number' || !Number.isSafeInteger(bankAccountId) || bankAccountId <= 0)) return null
  const referral = typeof input.referralCode === 'string' ? input.referralCode.trim() : ''
  const eventId = typeof input.eventId === 'string' && /^[A-Za-z0-9_.:-]{8,64}$/.test(input.eventId.trim()) ? input.eventId.trim() : ''
  return { key, campaignId, answer, donor: input.donor, bankAccountId, referralCode: referral.slice(0, 64), utm: utmInput(input.utm), eventId }
}

/** The checkout's answer: the invoice id and what the invoice page needs (the payable total, the bank to pay and
 *  the immutable item lines). `token` is the private invoice capability (DESIGN §4.1); it is derived from the
 *  idempotency key, so a retried request that lost its response gets the same token back. */
export type CheckoutBank = { label: string; number: string; holder: string }
export type CheckoutDonation = {
  invoice: string
  status: 'pending' | 'expired' | 'paid' | 'reversed'
  currency: Currency
  principal: string
  uniqueCode: number | null
  payable: string
  bank: CheckoutBank | null
  items: { label: string; qty: number; unit: string; total: string }[]
  createdAt: number
}
export type CheckoutResult = { donation: CheckoutDonation; token: string }

/** The private invoice page (DESIGN §6, the prototype's `pub-invoice.html`). One donation, opened either through
 *  the invoice capability (the exchanged cookie) or by its logged-in owner or an authorized member of staff. The
 *  proofs are the donor's transfer evidence and reports; none of them ever settles the donation. */
export type InvoiceProof = { id: number; hasFile: boolean; path: string | null; note: string; source: 'donor' | 'cs'; createdAt: number }
export type InvoiceView = {
  invoice: string
  status: 'pending' | 'expired' | 'paid' | 'reversed'
  currency: Currency
  principal: string
  uniqueCode: number | null
  payable: string
  bank: CheckoutBank | null
  items: { label: string; qty: number; unit: string; total: string }[]
  campaign: { id: number; title: string; slug: string }
  donorName: string
  createdAt: number
  paidAt: number | null
  /** When the unique-code surcharge stops being held for this donation (null without a code). */
  allocationExpiresAt: number | null
  proofs: InvoiceProof[]
  /** The organization's support number (`donations.csWhatsapp`), digits for a `wa.me` link; null when closed. */
  support: string | null
  /** How the page was opened; the capability view also learns when its link stops working. */
  view: 'capability' | 'owner' | 'staff'
  capabilityExpiresAt: number | null
}
export type ExchangedCapability = { invoice: string; expiresAt: number | null }

/** A "sudah transfer" report without a file: a note is required, so the report says something. */
export type ReportTransferInput = { note: string }
export const reportTransferInput = (value: unknown): ReportTransferInput | null => {
  const note = value && typeof value === 'object' ? (value as Record<string, unknown>).note : null
  return typeof note === 'string' && note.trim().length >= 3 && note.trim().length <= 500 ? { note: note.trim() } : null
}

/** The staff donation queue (DESIGN §4.5): one row per donation, scoped by role — an admin sees every donation,
 *  a CS only the ones assigned to them. The amounts are canonical; the pages format them. */
export type StaffDonation = {
  id: number
  invoice: string
  campaignId: number
  campaignTitle: string
  status: 'pending' | 'expired' | 'paid' | 'reversed'
  currency: Currency
  principal: string
  uniqueCode: number | null
  payable: string
  donorName: string
  whatsapp: string
  anonim: boolean
  createdAt: number
  paidAt: number | null
  assignedCs: number | null
  assignedCsName: string | null
  proofs: number
}
export type MoneyEventView = {
  id: number
  kind: 'receipt' | 'reversal'
  /** Signed, canonical: a receipt is positive, a reversal negative. */
  amount: string
  reference: string
  reason: string
  source: 'manual'
  actorName: string
  createdAt: number
}
export type StaffDonationDetail = Omit<StaffDonation, 'proofs'> & {
  items: { label: string; qty: number; unit: string; total: string }[]
  answers: { label: string; value: string }[]
  prayer: string | null
  proofs: InvoiceProof[]
  events: MoneyEventView[]
}

/** The one settlement action an authorized member of staff may take on one donation. A confirmation takes the
 *  bank reference it was matched against; a reversal must say why. */
export type SettlementInput = { action: 'confirm' | 'reverse'; reference?: string; reason?: string }
export const settlementInput = (value: unknown): SettlementInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const action = v.action
  if (action !== 'confirm' && action !== 'reverse') return null
  const text = (key: string) => (typeof v[key] === 'string' ? (v[key] as string).trim() : undefined)
  const reference = text('reference')
  const reason = text('reason')
  if (reference !== undefined && (reference.length < 1 || reference.length > 120)) return null
  if (action === 'reverse' && (reason === undefined || reason.length < 3 || reason.length > 500)) return null
  if (reason !== undefined && reason.length > 500) return null
  return { action, reference, reason }
}

/** A contact: one WhatsApp number, normalized to its stored digits. `optedOut` holds scheduled and group
 *  messages back (the donor's own tasks still go); `blocked` is never contacted again. */
export type Contact = {
  id: number
  whatsapp: string
  name: string
  salutation: string
  source: 'donation' | 'manual' | 'import' | 'migration'
  groups: { id: number; name: string }[]
  optedOut: boolean
  optOutNote: string
  blocked: boolean
  blockedNote: string
  createdAt: number
}

/** A contact group. `csVisible` groups are the ones a CS may see and message; the rest are administrator bookkeeping. */
export type ContactGroup = { id: number; name: string; csVisible: boolean; members: number; optedOut: number }

export type ContactList = {
  groups: ContactGroup[]
  contacts: (Contact & { paidCount: number; paidTotal: string | null; currency: 'IDR' | 'MYR' | null })[]
  total: number
}

export type ContactInput = {
  name: string
  whatsapp: string
  salutation?: string
  groups: number[]
  optedOut?: boolean
  optOutNote?: string
  blocked?: boolean
  blockedNote?: string
}
export const contactInput = (value: unknown): ContactInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const name = typeof v.name === 'string' ? v.name.trim() : ''
  if (name.length < 1 || name.length > 120) return null
  if (typeof v.whatsapp !== 'string') return null
  const salutation = typeof v.salutation === 'string' ? v.salutation.trim() : ''
  if (salutation.length > 40) return null
  if (!Array.isArray(v.groups) || v.groups.some(g => !Number.isSafeInteger(g) || (g as number) <= 0)) return null
  const optOutNote = typeof v.optOutNote === 'string' ? v.optOutNote.trim() : ''
  if (optOutNote.length > 200) return null
  const blockedNote = typeof v.blockedNote === 'string' ? v.blockedNote.trim() : ''
  if (blockedNote.length > 200) return null
  return {
    name, whatsapp: v.whatsapp, salutation: salutation || undefined, groups: v.groups as number[],
    optedOut: v.optedOut === true, optOutNote: optOutNote || undefined,
    blocked: v.blocked === true, blockedNote: blockedNote || undefined,
  }
}

export type GroupInput = { name: string; csVisible: boolean }
export const groupInput = (value: unknown): GroupInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const name = typeof v.name === 'string' ? v.name.trim() : ''
  if (name.length < 1 || name.length > 80) return null
  return { name, csVisible: v.csVisible === true }
}

/** A CS task: one rendered message for one recipient, sent from the CS's own WhatsApp. Opening the wa.me link
 *  records nothing — marking it sent or skipped does, and eligibility is rechecked at both moments. */
export type TaskKind = 'new_donation' | 'proof' | 'success' | 'receipt_link' | 'followup' | 'broadcast'
export type TaskView = {
  id: number
  kind: TaskKind
  stage: number | null
  templateName: string
  donationId: number | null
  invoice: string | null
  campaignTitle: string | null
  amount: string | null
  currency: 'IDR' | 'MYR' | null
  contactId: number
  contactName: string
  contactSalutation: string
  whatsapp: string
  scheduleId: number | null
  occurrenceId: number | null
  assignee: number | null
  assigneeName: string | null
  state: 'open' | 'sent' | 'skipped' | 'dropped' | 'cancelled'
  resultNote: string
  appearAt: number
  createdAt: number
  actedAt: number | null
  actorName: string | null
}

/** One task as the compose dialog shows it: the message, the checks rechecked now, and whether marking is
 *  possible. A failed check drops the task instead of letting a stale message go out. */
export type TaskDetail = {
  task: TaskView
  message: string
  checks: { label: string; ok: boolean }[]
}

export type TaskMarkInput = { result: 'sent' | 'skipped'; message?: string; reason?: string }
export const taskMarkInput = (value: unknown): TaskMarkInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.result !== 'sent' && v.result !== 'skipped') return null
  const message = typeof v.message === 'string' ? v.message.trim() : undefined
  if (message !== undefined && (message.length < 1 || message.length > 3000)) return null
  const reason = typeof v.reason === 'string' ? v.reason.trim() : undefined
  if (reason !== undefined && (reason.length < 3 || reason.length > 300)) return null
  if (v.result === 'skipped' && reason === undefined) return null
  return { result: v.result, message, reason }
}

export type TemplateView = { id: number; kind: TaskKind; stage: number | null; name: string; body: string; updatedAt: number }
export type TemplateInput = { kind: TaskKind; stage: number | null; name: string; body: string }
export const templateInput = (value: unknown): TemplateInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const kinds: TaskKind[] = ['new_donation', 'proof', 'success', 'receipt_link', 'followup', 'broadcast']
  if (typeof v.kind !== 'string' || !kinds.includes(v.kind as TaskKind)) return null
  const name = typeof v.name === 'string' ? v.name.trim() : ''
  const body = typeof v.body === 'string' ? v.body.trim() : ''
  if (name.length < 1 || name.length > 80 || body.length < 1 || body.length > 2000) return null
  const stage = v.stage === null ? null : typeof v.stage === 'number' && Number.isInteger(v.stage) && v.stage >= 1 && v.stage <= 5 ? v.stage : null
  if (v.kind === 'followup' && stage === null) return null
  if (v.kind !== 'followup' && v.stage != null) return null
  return { kind: v.kind as TaskKind, stage, name, body }
}

/** A task CS creates by hand: so far only a fresh invoice link for one donation. */
export type TaskCreateInput = { kind: 'receipt_link'; donationId: number }
export const taskCreateInput = (value: unknown): TaskCreateInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.kind !== 'receipt_link') return null
  const donationId = v.donationId
  if (typeof donationId !== 'number' || !Number.isSafeInteger(donationId) || donationId <= 0) return null
  return { kind: 'receipt_link', donationId }
}

/** One of the five follow-up stages (DESIGN §5): a delay after checkout, the followup template it renders, and
 *  its on/off switch. */
export type FollowupStageView = { stage: number; delayHours: number; templateId: number; templateName: string; enabled: boolean }
export type StageInput = { delayHours: number; templateId: number; enabled: boolean }
export const stageInput = (value: unknown): StageInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const delayHours = v.delayHours
  if (typeof delayHours !== 'number' || !Number.isSafeInteger(delayHours) || delayHours < 1 || delayHours > 8760) return null
  const templateId = v.templateId
  if (typeof templateId !== 'number' || !Number.isSafeInteger(templateId) || templateId <= 0) return null
  if (typeof v.enabled !== 'boolean') return null
  return { delayHours, templateId, enabled: v.enabled }
}

/** A message schedule (PLAN phase 5 item 3): a rule that turns into occurrences, each occurrence into a batch of
 *  tasks for one contact group. `weekday` 0 = Sunday … 6 = Saturday; `monthday` clamps to the month's last day. */
export type ScheduleView = {
  id: number; name: string; groupId: number; groupName: string; templateId: number; templateName: string
  rule: 'once' | 'daily' | 'weekly' | 'monthly'; weekday: number | null; monthday: number | null
  time: string; timezone: string; startAt: string; batchSize: number; batchDelayMinutes: number
  assignee: number | null; assigneeName: string | null; paused: boolean; version: number
}
export type ScheduleInput = {
  name: string; groupId: number; templateId: number; rule: 'once' | 'daily' | 'weekly' | 'monthly'
  weekday: number | null; monthday: number | null; time: string; timezone: string; startAt: string
  batchSize: number; batchDelayMinutes: number; assignee: number | null; paused: boolean
}
export const scheduleInput = (value: unknown): ScheduleInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const name = typeof v.name === 'string' ? v.name.trim() : ''
  if (name.length < 1 || name.length > 80) return null
  const groupId = v.groupId
  if (typeof groupId !== 'number' || !Number.isSafeInteger(groupId) || groupId <= 0) return null
  const templateId = v.templateId
  if (typeof templateId !== 'number' || !Number.isSafeInteger(templateId) || templateId <= 0) return null
  const rules = ['once', 'daily', 'weekly', 'monthly'] as const
  if (typeof v.rule !== 'string' || !rules.includes(v.rule as ScheduleInput['rule'])) return null
  const rule = v.rule as ScheduleInput['rule']
  let weekday: number | null = null
  if (rule === 'weekly') {
    if (typeof v.weekday !== 'number' || !Number.isInteger(v.weekday) || v.weekday < 0 || v.weekday > 6) return null
    weekday = v.weekday
  }
  let monthday: number | null = null
  if (rule === 'monthly') {
    if (typeof v.monthday !== 'number' || !Number.isInteger(v.monthday) || v.monthday < 1 || v.monthday > 31) return null
    monthday = v.monthday
  }
  const time = typeof v.time === 'string' && /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v.time) ? v.time : null
  if (!time) return null
  const timezone = typeof v.timezone === 'string' && v.timezone.trim().length >= 1 && v.timezone.trim().length <= 40 ? v.timezone.trim() : null
  if (!timezone) return null
  const startAt = typeof v.startAt === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v.startAt) ? v.startAt : null
  if (!startAt) return null
  const batchSize = v.batchSize
  if (typeof batchSize !== 'number' || !Number.isSafeInteger(batchSize) || batchSize < 1 || batchSize > 500) return null
  const batchDelayMinutes = v.batchDelayMinutes
  if (typeof batchDelayMinutes !== 'number' || !Number.isSafeInteger(batchDelayMinutes) || batchDelayMinutes < 0 || batchDelayMinutes > 1440) return null
  const assignee = v.assignee === null || v.assignee === undefined ? null
    : typeof v.assignee === 'number' && Number.isSafeInteger(v.assignee) && v.assignee > 0 ? v.assignee : null
  if (typeof v.paused !== 'boolean') return null
  return { name, groupId, templateId, rule, weekday, monthday,
    time, timezone, startAt, batchSize, batchDelayMinutes, assignee, paused: v.paused }
}

/** One row of the job queue (PLAN phase 5 item 1): what the alarm core holds about a piece of work. */
export type JobRow = {
  id: number; kind: string; effect: 'internal' | 'destructive' | 'external'; dedupeKey: string
  state: 'pending' | 'leased' | 'succeeded' | 'failed' | 'unknown' | 'cancelled'
  attempts: number; maxAttempts: number; dueAt: number; leaseUntil: number | null
  lastError: string | null; providerRef: string | null; createdAt: number; updatedAt: number; finishedAt: number | null
}

/** The operator screen's data: the dispatch fence and the queue (filtered), with per-state counts. */
export type JobOpsView = {
  paused: boolean
  jobs: JobRow[]
  counts: Record<'pending' | 'leased' | 'succeeded' | 'failed' | 'unknown' | 'cancelled', number>
}

/** `{ action: 'retry', ack?: true }` — the retry of an `unknown` job needs the duplicate-risk acknowledgment. */
export type JobActionInput = { action: 'retry'; ack?: boolean }
export const jobActionInput = (value: unknown): JobActionInput | null => {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (v.action !== 'retry') return null
  return { action: 'retry', ack: v.ack === true }
}

/** The dashboard's filters (PLAN phase 7): a WIB window, optional campaign/CS, a referral code, paid-only.
 *  `fundraiser` stays empty until phase 6 supplies the enrollment list behind its dropdown. */
export type ReportFilter = {
  fromDay: string
  toDay: string
  campaignId: number | null
  csId: number | null
  fundraiser: string
  paidOnly: boolean
}

export type ReportDay = { day: string; principal: string; count: number }
export type ReportBucket = { label: string; count: number }
export type ReportCampaignRow = { id: number; title: string; submissions: number; paid: number; principal: string }
export type ReportCsRow = { id: number; name: string; submissions: number; paid: number; principal: string; hoursToPaid: number | null }
/** The UTM table's rows: filled by the UTM slice, empty before it. */
export type ReportUtmRow = { source: string; medium: string; campaign: string; submissions: number; paid: number; principal: string }

/** One currency's part of the report. Currencies are never summed together. */
export type ReportSection = {
  currency: 'IDR' | 'MYR'
  submissions: number
  paid: number
  waiting: number
  reversed: number
  paidPrincipal: string
  paidUnique: string
  waitingPayable: string
  /** paid ÷ all non-trash submissions (0–1). */
  closingRate: number
  /** paid principal ÷ paid count. */
  averagePaid: string
  daily: ReportDay[]
  timeToPay: ReportBucket[]
  methods: ReportBucket[]
  devices: ReportBucket[]
  utm: ReportUtmRow[]
  byCampaign: ReportCampaignRow[] | null
  byCs: ReportCsRow[] | null
}

export type ReportView = {
  from: string
  to: string
  fundraiserAvailable: boolean
  campaigns: { id: number; title: string }[]
  staff: { id: number; name: string }[]
  sections: ReportSection[]
}

/** An export row (PLAN phase 7 item 4): the legacy 30-field coverage over the same scoped read as the report, with
 *  principal, unique code, fee and payable as separate money columns and their currency explicit. Written to XLSX in
 *  the browser; amounts are stored-unit decimal strings, as everywhere else over HTTP. */
export type ReportExportRow = {
  invoice: string
  campaign: string
  status: string
  createdAt: number
  paidAt: number | null
  name: string
  salutation: string
  whatsapp: string
  email: string
  anonim: boolean
  prayer: string
  currency: Currency
  principal: string
  uniqueCode: string
  fee: string
  payable: string
  method: string
  bankLabel: string
  bankNumber: string
  bankHolder: string
  assignedCs: string
  referralCode: string
  utmSource: string
  utmMedium: string
  utmCampaign: string
  utmTerm: string
  utmContent: string
  utmId: string
  deviceKind: string
  deviceOs: string
}

/** One page of export rows and the total the filter matches, so the browser knows when to stop paging. */
export type ReportExportPage = { total: number; rows: ReportExportRow[] }

/** "2 menit lalu" for a public donation list (the prototype's recent-donations rows). Pure; the past only. */
export function timeAgo(epochMs: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - epochMs) / 1000))
  if (seconds < 60) return 'baru saja'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} menit lalu`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} jam lalu`
  const days = Math.round(hours / 24)
  if (days < 30) return `${days} hari lalu`
  const months = Math.round(days / 30)
  return months < 12 ? `${months} bulan lalu` : `${Math.round(months / 12)} tahun lalu`
}

// --- Embeds and listings (PLAN phase 8 item 1, DESIGN §6 "Public distribution and analytics") ----------------

/** The four listing layouts the prototype's listing offers (INVENTORY 13.1). */
export const LISTING_STYLES = [
  { value: 'grid', label: 'Grid' },
  { value: 'list', label: 'Daftar' },
  { value: 'slider', label: 'Slider' },
  { value: 'expandable', label: 'Bisa diperluas' },
] as const
export type ListingStyle = (typeof LISTING_STYLES)[number]['value']

/** Where a listing takes its campaigns from: one category, or a hand-picked set in the team's own order. */
export const LISTING_SOURCES = [
  { value: 'category', label: 'Kategori' },
  { value: 'campaigns', label: 'Pilihan & urutan manual' },
] as const
export type ListingSource = (typeof LISTING_SOURCES)[number]['value']

/** A stored listing definition. `key` is the opaque public address of its embed, never its row id. */
export type Listing = {
  id: number
  key: string
  name: string
  style: ListingStyle
  source: ListingSource
  categoryId: number | null
  categoryName: string
  campaigns: { id: number; title: string }[]
  initialLimit: number
  loadMore: boolean
  columns: number
  mobileColumns: number
  cta: boolean
}

export type ListingInput = Omit<Listing, 'id' | 'key' | 'categoryName' | 'campaigns'> & { campaignIds: number[] }

const oneOf = <T extends string>(options: readonly { value: T }[], value: unknown): value is T =>
  typeof value === 'string' && options.some(option => option.value === value)

/** Reads and bounds one listing definition. An unknown style, source, limit or column count is a client bug (400). */
export function listingInput(value: unknown): ListingInput | null {
  if (!value || typeof value !== 'object') return null
  const input = value as Record<string, unknown>
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 80) return null
  if (!oneOf(LISTING_STYLES, input.style) || !oneOf(LISTING_SOURCES, input.source)) return null
  const whole = (raw: unknown, low: number, high: number) =>
    typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= low && raw <= high ? raw : null
  const initialLimit = whole(input.initialLimit, 1, 48)
  const columns = whole(input.columns, 1, 4)
  const mobileColumns = whole(input.mobileColumns, 1, 2)
  if (initialLimit === null || columns === null || mobileColumns === null) return null
  const categoryId = input.categoryId === null || input.categoryId === undefined ? null : whole(input.categoryId, 1, Number.MAX_SAFE_INTEGER)
  if (input.categoryId !== null && input.categoryId !== undefined && categoryId === null) return null
  const ids = Array.isArray(input.campaignIds) ? input.campaignIds : []
  const campaignIds = ids.map(id => whole(id, 1, Number.MAX_SAFE_INTEGER))
  if (campaignIds.some(id => id === null) || new Set(campaignIds).size !== campaignIds.length || campaignIds.length > 48) return null
  if (input.source === 'category' && categoryId === null) return null
  if (input.source === 'campaigns' && campaignIds.length === 0) return null
  return {
    name, style: input.style, source: input.source, categoryId, campaignIds: campaignIds as number[],
    initialLimit, loadMore: input.loadMore !== false, columns, mobileColumns, cta: input.cta !== false,
  }
}

/** A listing as its embed renders it: the matching campaigns already in order, and how many there are in total so
 *  the page can offer "Muat lebih banyak". */
export type PublicListing = {
  key: string
  name: string
  style: ListingStyle
  columns: number
  mobileColumns: number
  loadMore: boolean
  initialLimit: number
  /** How many campaigns one "Muat lebih banyak" adds. */
  step: number
  cta: boolean
  page: number
  total: number
  campaigns: PublicCampaignCard[]
}

/** One real paid donation the public may see (INVENTORY 13.3, 13.5): the donor's public name — "Hamba Allah" when
 *  the gift is anonymous — its principal amount, the campaign it went to and when it was confirmed. Never a contact,
 *  a prayer author or any private identifier. */
export type PublicDonation = {
  name: string
  amount: string
  currency: Currency
  campaignSlug: string
  campaignTitle: string
  paidAt: number
  prayer: string
}

/** A totals fragment (INVENTORY 13.3): the confirmed money and donor counts, per currency, optionally for one year
 *  or one campaign. Currencies are never summed into one number. */
export type PublicTotals = {
  year: number | null
  campaign: { slug: string; title: string } | null
  sections: { currency: Currency; collected: string; donors: number; donations: number; campaigns: number }[]
}
