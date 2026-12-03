// Shared by client and server: no React, Hono, or database imports.

export const LIMITS = { productName: 80, slug: 40, boardName: 60, boardDescription: 300, widgetDomains: 20, origin: 200, ssoSecret: 200, aiModel: 100 } as const

/** A slug from a name: lowercase ASCII letters, digits, and single dashes (the approach of `usecase/event`). */
export function slugify(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, LIMITS.slug).replace(/-+$/, '')
}
export const isSlug = (value: unknown): value is string =>
  typeof value === 'string' && value.length >= 2 && value.length <= LIMITS.slug && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)

// ---- Product settings (the `settings JSON` column) ----

export const LAUNCHER_ALIGNS = ['right', 'left'] as const
/** When the visitor closes the panel: no close button, back to a small "Bantuan" tab, or hidden until a reload. */
export const LAUNCHER_CLOSE = ['none', 'collapse', 'hide'] as const

/** Per-product options kept as JSON on `fb_products`. Every key has a default, so a new key never needs a migration. */
export type ProductSettings = {
  color: string
  portalTitle: string
  allowGuests: boolean
  ssoLoginUrl: string
  widgetEnabled: boolean
  launcherAlign: (typeof LAUNCHER_ALIGNS)[number]
  launcherBottom: number
  launcherSide: number
  launcherClose: (typeof LAUNCHER_CLOSE)[number]
  greeting: string
  assistantName: string
  aiInstructions: string
  aiMessagesPerVisitorDay: number
  aiTurnsPerDay: number
}

/** The colours a product may pick (the prototype's), teal first: the default. */
export const PRODUCT_COLORS = ['#0d7680', '#990f3d', '#1f5f8b', '#2f6b2f', '#7a4b00', '#5b3a8c'] as const
export const DEFAULT_COLOR: string = PRODUCT_COLORS[0]

export const DEFAULT_SETTINGS: ProductSettings = {
  color: DEFAULT_COLOR,
  portalTitle: 'Masukan & Bantuan',
  allowGuests: true,
  ssoLoginUrl: '',
  widgetEnabled: true,
  launcherAlign: 'right',
  launcherBottom: 20,
  launcherSide: 20,
  launcherClose: 'collapse',
  greeting: 'Halo! Ada yang bisa kami bantu?',
  assistantName: 'Asisten',
  aiInstructions: '',
  aiMessagesPerVisitorDay: 30,
  aiTurnsPerDay: 1000,
}

type Check = (value: unknown) => { value: unknown } | { error: string }
const text = (max: number, label: string, required = false): Check => (value) => {
  if (typeof value !== 'string') return { error: `${label} harus berupa teks.` }
  const trimmed = value.trim()
  if (required && !trimmed) return { error: `${label} wajib diisi.` }
  return trimmed.length > max ? { error: `${label} maksimal ${max} karakter.` } : { value: trimmed }
}
const flag = (label: string): Check => (value) => typeof value === 'boolean' ? { value } : { error: `${label} harus ya atau tidak.` }
const integer = (min: number, max: number, label: string): Check => (value) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? { value } : { error: `${label} harus angka ${min}–${max}.` }
const oneOf = <T extends string>(values: readonly T[], label: string): Check => (value) =>
  values.includes(value as T) ? { value } : { error: `${label} tidak valid.` }
const httpsUrl = (label: string): Check => (value) => {
  if (value === '') return { value }
  if (typeof value !== 'string' || value.length > 500) return { error: `${label} tidak valid.` }
  try { return new URL(value).protocol === 'https:' ? { value } : { error: `${label} harus diawali https://.` } } catch { return { error: `${label} tidak valid.` } }
}

const SETTING_CHECKS: Record<keyof ProductSettings, Check> = {
  color: (value) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? { value: value.toLowerCase() } : { error: 'Warna harus kode hex, misalnya #0d7680.' },
  portalTitle: text(80, 'Judul portal', true),
  allowGuests: flag('Izinkan tamu'),
  ssoLoginUrl: httpsUrl('URL login SSO'),
  widgetEnabled: flag('Widget aktif'),
  launcherAlign: oneOf(LAUNCHER_ALIGNS, 'Posisi tombol'),
  launcherBottom: integer(0, 200, 'Jarak bawah'),
  launcherSide: integer(0, 200, 'Jarak samping'),
  launcherClose: oneOf(LAUNCHER_CLOSE, 'Perilaku tutup'),
  greeting: text(200, 'Sapaan', true),
  assistantName: text(40, 'Nama asisten', true),
  aiInstructions: text(4000, 'Instruksi tambahan'),
  aiMessagesPerVisitorDay: integer(1, 1000, 'Pesan AI per pengguna per hari'),
  aiTurnsPerDay: integer(1, 100_000, 'Giliran AI per hari'),
}

/** Stored settings over the defaults; a stored key that no longer passes its check falls back to its default. */
export function readSettings(json: string): ProductSettings {
  let stored: Record<string, unknown> = {}
  try { const parsed = JSON.parse(json); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed } catch { /* defaults */ }
  const settings = { ...DEFAULT_SETTINGS } as Record<string, unknown>
  for (const [key, check] of Object.entries(SETTING_CHECKS)) {
    if (!(key in stored)) continue
    const checked = check(stored[key])
    if ('value' in checked) settings[key] = checked.value
  }
  return settings as ProductSettings
}

/** Checks a partial change of settings (unknown keys refused). Returns the checked values or errors by key. */
export function parseSettingsPatch(value: unknown): { patch: Partial<ProductSettings> } | { errors: Record<string, string> } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { errors: { settings: 'Pengaturan tidak valid.' } }
  const patch: Record<string, unknown> = {}
  const errors: Record<string, string> = {}
  for (const [key, raw] of Object.entries(value)) {
    const check = SETTING_CHECKS[key as keyof ProductSettings]
    if (!check) { errors[key] = 'Pengaturan tidak dikenal.'; continue }
    const checked = check(raw)
    if ('value' in checked) patch[key] = checked.value
    else errors[key] = checked.error
  }
  return Object.keys(errors).length ? { errors } : { patch: patch as Partial<ProductSettings> }
}

// ---- Widget domains ----

/**
 * One origin per line: `https://host[:port]`, or a wildcard subdomain `https://*.host` (CSP rules: one or more labels
 * before the dot, never the bare domain). `http://` only for localhost. Returns the normalized lines or an error.
 */
export function parseWidgetDomains(value: unknown): { domains: string } | { error: string } {
  if (typeof value !== 'string') return { error: 'Domain widget tidak valid.' }
  const lines = [...new Set(value.split(/\r?\n/).map(line => line.trim().toLowerCase().replace(/\/+$/, '')).filter(Boolean))]
  if (lines.length > LIMITS.widgetDomains) return { error: `Domain widget maksimal ${LIMITS.widgetDomains} baris.` }
  const label = '[a-z0-9]([a-z0-9-]*[a-z0-9])?'
  const origin = new RegExp(`^https://(\\*\\.)?${label}(\\.${label})+(:\\d{1,5})?$`)
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/
  const bad = lines.find(line => line.length > LIMITS.origin || !(origin.test(line) || local.test(line)))
  return bad ? { error: `"${bad}" bukan origin yang valid. Tulis seperti https://app.contoh.com atau https://*.contoh.com.` } : { domains: lines.join('\n') }
}

// ---- Products ----

/** A product as staff see it. `sso_configured` instead of the secret, which never leaves the server. */
export type Product = {
  id: number
  slug: string
  name: string
  widget_domains: string
  sso_configured: boolean
  ai_enabled: boolean
  ai_model: string | null
  settings: ProductSettings
  position: number
  archived_at: number | null
  logo_version: number | null
  created_at: number
  updated_at: number
}

/** What the product switcher and the staff pages need of every product. */
export type ProductSummary = Pick<Product, 'id' | 'slug' | 'name' | 'archived_at' | 'logo_version'> & { color: string }

export type ProductCreateInput = { name: string; slug: string; color: string }

export function parseProductCreate(value: unknown): { input: ProductCreateInput } | { errors: Record<string, string> } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const name = text(LIMITS.productName, 'Nama produk', true)(raw.name)
  if ('error' in name) errors.name = name.error
  if (!isSlug(raw.slug)) errors.slug = `Slug 2–${LIMITS.slug} karakter: huruf kecil, angka, dan tanda hubung.`
  const color = SETTING_CHECKS.color(raw.color ?? DEFAULT_COLOR)
  if ('error' in color) errors.color = color.error
  if (Object.keys(errors).length) return { errors }
  return { input: { name: (name as { value: string }).value, slug: raw.slug as string, color: (color as { value: string }).value } }
}

/** A change of a product. The slug never changes; the SSO secret has its own route. */
export type ProductPatch = { name?: string; widgetDomains?: string; aiEnabled?: boolean; aiModel?: string | null; settings?: Partial<ProductSettings> }

export function parseProductPatch(value: unknown): { patch: ProductPatch } | { errors: Record<string, string> } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const patch: ProductPatch = {}
  const errors: Record<string, string> = {}
  for (const key of Object.keys(raw)) if (!['name', 'widgetDomains', 'aiEnabled', 'aiModel', 'settings'].includes(key)) errors[key] = 'Kolom tidak dikenal.'
  if ('name' in raw) {
    const name = text(LIMITS.productName, 'Nama produk', true)(raw.name)
    if ('error' in name) errors.name = name.error
    else patch.name = name.value as string
  }
  if ('widgetDomains' in raw) {
    const domains = parseWidgetDomains(raw.widgetDomains)
    if ('error' in domains) errors.widgetDomains = domains.error
    else patch.widgetDomains = domains.domains
  }
  if ('aiEnabled' in raw) {
    if (typeof raw.aiEnabled === 'boolean') patch.aiEnabled = raw.aiEnabled
    else errors.aiEnabled = 'AI aktif harus ya atau tidak.'
  }
  if ('aiModel' in raw) {
    const model = raw.aiModel === null ? { value: '' } : text(LIMITS.aiModel, 'Model AI')(raw.aiModel)
    if ('error' in model) errors.aiModel = model.error
    else patch.aiModel = (model.value as string) || null
  }
  if ('settings' in raw) {
    const settings = parseSettingsPatch(raw.settings)
    if ('errors' in settings) for (const [key, error] of Object.entries(settings.errors)) errors[`settings.${key}`] = error
    else patch.settings = settings.patch
  }
  return Object.keys(errors).length ? { errors } : { patch }
}

/** An SSO secret: at least 32 characters, or null to turn SSO off. */
export function parseSsoSecret(value: unknown): { secret: string | null } | { error: string } {
  if (value === null) return { secret: null }
  if (typeof value !== 'string' || value.length < 32 || value.length > LIMITS.ssoSecret || /\s/.test(value)) return { error: 'Secret SSO minimal 32 karakter tanpa spasi.' }
  return { secret: value }
}

// ---- Boards ----

export type Board = {
  id: number
  product_id: number
  slug: string
  name: string
  description: string
  position: number
  is_public: boolean
  accepts_posts: boolean
  post_count: number
}

/** The boards every new product starts with. */
export const DEFAULT_BOARDS = [
  { slug: 'saran-fitur', name: 'Saran fitur', description: 'Ide dan permintaan fitur baru.' },
  { slug: 'laporan-bug', name: 'Laporan bug', description: 'Sesuatu tidak berjalan sebagaimana mestinya.' },
  { slug: 'perbaikan', name: 'Perbaikan', description: 'Usulan untuk membuat fitur yang ada lebih baik.' },
] as const

export type BoardInput = { name: string; description: string; isPublic: boolean; acceptsPosts: boolean }

export function parseBoard(value: unknown): { input: BoardInput } | { errors: Record<string, string> } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const name = text(LIMITS.boardName, 'Nama papan', true)(raw.name)
  if ('error' in name) errors.name = name.error
  const description = text(LIMITS.boardDescription, 'Deskripsi')(raw.description ?? '')
  if ('error' in description) errors.description = description.error
  if (typeof (raw.isPublic ?? true) !== 'boolean') errors.isPublic = 'Publik harus ya atau tidak.'
  if (typeof (raw.acceptsPosts ?? true) !== 'boolean') errors.acceptsPosts = 'Terima masukan harus ya atau tidak.'
  if (Object.keys(errors).length) return { errors }
  return { input: { name: (name as { value: string }).value, description: (description as { value: string }).value, isPublic: (raw.isPublic ?? true) as boolean, acceptsPosts: (raw.acceptsPosts ?? true) as boolean } }
}
