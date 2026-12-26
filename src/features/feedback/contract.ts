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

/** A product in the admins' list. `ai_ready`: a provider, its key, and a model for this product are set. */
export type AdminProduct = Product & { ai_ready: boolean }

/** What the AI really does in a product: the switch alone does not say it (`ai_enabled` starts on). */
export const aiState = ({ ai_enabled, ai_ready }: Pick<AdminProduct, 'ai_enabled' | 'ai_ready'>): 'on' | 'off' | 'not-set' => !ai_enabled ? 'off' : ai_ready ? 'on' : 'not-set'
export const AI_STATE_LABELS = { on: 'AI hidup', off: 'AI mati', 'not-set': 'AI belum diatur' } as const

/** What the staff pages (product list, workspace, Inbox) need of every product. */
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

// ---- Posts, votes, comments (phase 1) ----

export const POST_STATUSES = ['review', 'planned', 'progress', 'done', 'closed'] as const
export type PostStatus = (typeof POST_STATUSES)[number]
export const STATUS_LABELS: Record<PostStatus, string> = { review: 'Ditinjau', planned: 'Direncanakan', progress: 'Dikerjakan', done: 'Selesai', closed: 'Ditutup' }
export const POST_SOURCES = ['portal', 'widget', 'agent', 'staff', 'mcp'] as const
export type PostSource = (typeof POST_SOURCES)[number]
export const POST_SORTS = ['votes', 'newest', 'trending'] as const
export type PostSort = (typeof POST_SORTS)[number]

export const POST_LIMITS = { titleMin: 5, title: 120, body: 5000, comment: 2000, similar: 5, page: 30, bulk: 100, editWindowMs: 15 * 60 * 1000, query: 100 } as const

/** Who wrote a post or comment, as pages show it. A visitor never gets a team member's sign-in name (`staffName`). */
export type Author = { kind: 'visitor'; name: string; deleted: boolean } | { kind: 'staff'; name: string; deleted: boolean }

/** A post in a list (portal or staff). `voted`: the viewing visitor voted on it or on a post merged into it. */
export type PostSummary = {
  id: number
  product_id: number
  board_id: number
  slug: string
  title: string
  /** The body's first 300 characters (Markdown). */
  excerpt: string
  status: PostStatus
  pinned: boolean
  vote_count: number
  comment_count: number
  source: PostSource
  merged_into: number | null
  created_at: number
  status_changed_at: number
  voted: boolean
}

export type Comment = {
  id: number
  post_id: number
  parent_id: number | null
  author: Author
  body: string
  internal: boolean
  created_at: number
  edited_at: number | null
  deleted: boolean
  /** The viewing visitor wrote it and may still edit or delete it. */
  mine: boolean
}

/** One post with its comments. `merged` lists the posts merged into it ("Digabung dari"). */
export type PostDetail = PostSummary & {
  body: string
  author: Author | null
  board: { id: number; slug: string; name: string; is_public: boolean }
  merged: { id: number; slug: string; title: string }[]
  merged_into_post: { id: number; slug: string; title: string } | null
  comments: Comment[]
  /** The viewing visitor wrote it and may still edit or delete it (15 minutes, nobody else voted or commented). */
  editable: boolean
}

export type PostPage = { posts: PostSummary[]; next: string | null }
export type SimilarPost = { id: number; slug: string; title: string; status: PostStatus; vote_count: number }

/** Every way a post write can fail besides bad input. Routes turn each into a status and a sentence. */
export type PostFailure = 'missing' | 'board' | 'closed-board' | 'guests-off' | 'too-late' | 'same' | 'parent'

const nonObject = (value: unknown) => !value || typeof value !== 'object' || Array.isArray(value)

export type PostInput = { boardId: number; title: string; body: string }

export function parsePostInput(value: unknown): { input: PostInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const boardId = Number.isSafeInteger(raw.boardId) && (raw.boardId as number) > 0 ? raw.boardId as number : null
  if (boardId === null) errors.boardId = 'Pilih papannya.'
  const title = postTitle(raw.title)
  if ('error' in title) errors.title = title.error
  const body = text(POST_LIMITS.body, 'Detail')(raw.body ?? '')
  if ('error' in body) errors.body = body.error
  if (Object.keys(errors).length) return { errors }
  return { input: { boardId: boardId!, title: (title as { value: string }).value, body: (body as { value: string }).value } }
}

function postTitle(value: unknown): { value: string } | { error: string } {
  const title = text(POST_LIMITS.title, 'Judul', true)(value)
  if ('error' in title) return title
  return (title.value as string).length < POST_LIMITS.titleMin ? { error: `Judul minimal ${POST_LIMITS.titleMin} karakter.` } : { value: title.value as string }
}

/** A visitor's change of their own post. */
export type OwnPostPatch = { title: string; body: string }

export function parseOwnPostPatch(value: unknown): { patch: OwnPostPatch } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const title = postTitle(raw.title)
  if ('error' in title) errors.title = title.error
  const body = text(POST_LIMITS.body, 'Detail')(raw.body ?? '')
  if ('error' in body) errors.body = body.error
  return Object.keys(errors).length ? { errors } : { patch: { title: (title as { value: string }).value, body: (body as { value: string }).value } }
}

/** A staff change of a post: any of status, board, pin, title, body. */
export type StaffPostPatch = { status?: PostStatus; boardId?: number; pinned?: boolean; title?: string; body?: string }

export function parseStaffPostPatch(value: unknown): { patch: StaffPostPatch } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const patch: StaffPostPatch = {}
  const errors: Record<string, string> = {}
  for (const key of Object.keys(raw)) if (!['productId', 'status', 'boardId', 'pinned', 'title', 'body'].includes(key)) errors[key] = 'Kolom tidak dikenal.'
  if ('status' in raw) {
    if (POST_STATUSES.includes(raw.status as PostStatus)) patch.status = raw.status as PostStatus
    else errors.status = 'Status tidak valid.'
  }
  if ('boardId' in raw) {
    if (Number.isSafeInteger(raw.boardId) && (raw.boardId as number) > 0) patch.boardId = raw.boardId as number
    else errors.boardId = 'Pilih papannya.'
  }
  if ('pinned' in raw) {
    if (typeof raw.pinned === 'boolean') patch.pinned = raw.pinned
    else errors.pinned = 'Sematkan harus ya atau tidak.'
  }
  if ('title' in raw) {
    const title = postTitle(raw.title)
    if ('error' in title) errors.title = title.error
    else patch.title = title.value
  }
  if ('body' in raw) {
    const body = text(POST_LIMITS.body, 'Detail')(raw.body)
    if ('error' in body) errors.body = body.error
    else patch.body = body.value as string
  }
  if (!Object.keys(errors).length && !Object.keys(patch).length) errors.form = 'Tidak ada yang diubah.'
  return Object.keys(errors).length ? { errors } : { patch }
}

export type CommentInput = { body: string; parentId: number | null; internal: boolean }

/** A new comment. `internal` (a note only staff see) is refused by visitor routes. */
export function parseCommentInput(value: unknown): { input: CommentInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const body = text(POST_LIMITS.comment, 'Komentar', true)(raw.body)
  if ('error' in body) errors.body = body.error
  const parentId = raw.parentId ?? null
  if (parentId !== null && !(Number.isSafeInteger(parentId) && (parentId as number) > 0)) errors.parentId = 'Komentar yang dibalas tidak valid.'
  if (typeof (raw.internal ?? false) !== 'boolean') errors.internal = 'Catatan internal harus ya atau tidak.'
  if (Object.keys(errors).length) return { errors }
  return { input: { body: (body as { value: string }).value, parentId: parentId as number | null, internal: (raw.internal ?? false) as boolean } }
}

export function parseCommentBody(value: unknown): { body: string } | { error: string } {
  const body = text(POST_LIMITS.comment, 'Komentar', true)(nonObject(value) ? undefined : (value as Record<string, unknown>).body)
  return 'error' in body ? body : { body: body.value as string }
}

/** Filters of a post list. `cursor` is opaque (from the previous page's `next`). */
export type PostQuery = { boardId: number | null; status: PostStatus | null; sort: PostSort; search: string; cursor: string | null }

export function parsePostQuery(params: Record<string, string | undefined>): PostQuery | { error: string } {
  const boardId = params.board ? Number(params.board) : null
  if (boardId !== null && !(Number.isSafeInteger(boardId) && boardId > 0)) return { error: 'Papan tidak valid.' }
  const status = (params.status || null) as PostStatus | null
  if (status !== null && !POST_STATUSES.includes(status)) return { error: 'Status tidak valid.' }
  const sort = (params.sort || 'votes') as PostSort
  if (!POST_SORTS.includes(sort)) return { error: 'Urutan tidak valid.' }
  const search = (params.q ?? '').trim().slice(0, POST_LIMITS.query)
  const cursor = params.cursor && /^\d{1,6}$/.test(params.cursor) ? params.cursor : null
  return { boardId, status, sort, search, cursor }
}

// ---- Help center (phase 2) ----

export const ARTICLE_STATUSES = ['draft', 'published'] as const
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number]

export const HELP_LIMITS = {
  collectionName: 60, collectionDescription: 300, titleMin: 3, title: 150, summary: 300, body: 50_000, chunk: 1200,
  query: 100, results: 10, queries: 4, catalog: 200,
} as const

/** The collection every product starts with. */
export const DEFAULT_COLLECTION = { slug: 'mulai', name: 'Mulai' } as const
/** Slugs a collection may not take: the portal's `/bantuan/artikel/<slug>` would hide it. */
export const RESERVED_COLLECTION_SLUGS = ['artikel'] as const

export type Collection = {
  id: number
  product_id: number
  slug: string
  name: string
  description: string
  position: number
  is_public: boolean
  article_count: number
  published_count: number
}

export type CollectionInput = { name: string; description: string; isPublic: boolean }

export function parseCollection(value: unknown): { input: CollectionInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const name = text(HELP_LIMITS.collectionName, 'Nama koleksi', true)(raw.name)
  if ('error' in name) errors.name = name.error
  const description = text(HELP_LIMITS.collectionDescription, 'Deskripsi')(raw.description ?? '')
  if ('error' in description) errors.description = description.error
  if (typeof (raw.isPublic ?? true) !== 'boolean') errors.isPublic = 'Publik harus ya atau tidak.'
  if (Object.keys(errors).length) return { errors }
  return { input: { name: (name as { value: string }).value, description: (description as { value: string }).value, isPublic: (raw.isPublic ?? true) as boolean } }
}

/** An article in a list: everything but its body. */
export type ArticleSummary = {
  id: number
  product_id: number
  collection_id: number
  slug: string
  title: string
  summary: string
  status: ArticleStatus
  ai_allowed: boolean
  position: number
  helpful_yes: number
  helpful_no: number
  updated_at: number
  published_at: number | null
}

export type Article = ArticleSummary & {
  body: string
  collection: { id: number; slug: string; name: string; is_public: boolean }
  /** The viewing visitor's answer to "Apakah ini membantu?", or null. */
  helpful: boolean | null
}

export type ArticleInput = { collectionId: number; title: string; summary: string; body: string; status: ArticleStatus; aiAllowed: boolean }

function articleTitle(value: unknown): { value: string } | { error: string } {
  const title = text(HELP_LIMITS.title, 'Judul', true)(value)
  if ('error' in title) return title
  return (title.value as string).length < HELP_LIMITS.titleMin ? { error: `Judul minimal ${HELP_LIMITS.titleMin} karakter.` } : { value: title.value as string }
}

/** A new article, or a whole change of one (the editor sends every field). */
export function parseArticle(value: unknown): { input: ArticleInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const collectionId = Number.isSafeInteger(raw.collectionId) && (raw.collectionId as number) > 0 ? raw.collectionId as number : null
  if (collectionId === null) errors.collectionId = 'Pilih koleksinya.'
  const title = articleTitle(raw.title)
  if ('error' in title) errors.title = title.error
  const summary = text(HELP_LIMITS.summary, 'Ringkasan')(raw.summary ?? '')
  if ('error' in summary) errors.summary = summary.error
  const body = text(HELP_LIMITS.body, 'Isi')(raw.body ?? '')
  if ('error' in body) errors.body = body.error
  const status = raw.status ?? 'draft'
  if (!ARTICLE_STATUSES.includes(status as ArticleStatus)) errors.status = 'Status tidak valid.'
  if (typeof (raw.aiAllowed ?? true) !== 'boolean') errors.aiAllowed = 'Boleh dipakai AI harus ya atau tidak.'
  if (Object.keys(errors).length) return { errors }
  return { input: {
    collectionId: collectionId!, title: (title as { value: string }).value, summary: (summary as { value: string }).value,
    body: (body as { value: string }).value, status: status as ArticleStatus, aiAllowed: (raw.aiAllowed ?? true) as boolean,
  } }
}

/** One search result: the best matching piece of an article. */
export type HelpHit = {
  article_id: number
  slug: string
  title: string
  collection: string
  heading: string
  /** The matching text with the hit in context (plain text). */
  excerpt: string
}

/** Where an article or collection is seen: the portal and widget, the AI agent, or staff. */
export type HelpScope = 'public' | 'ai' | 'staff'

/** Every way a help or changelog write can fail besides bad input. Routes turn each into a status and a sentence. */
export type HelpFailure = 'missing' | 'collection' | 'has-articles' | 'order' | 'published' | 'posts' | 'admin'

// ---- Changelog (phase 2) ----

export const CHANGELOG_LIMITS = { version: 40, title: 150, body: 20_000, posts: 50, page: 20 } as const

export type ChangelogPost = { id: number; slug: string; title: string; status: PostStatus; vote_count: number; is_public: boolean }

export type ChangelogEntry = {
  id: number
  product_id: number
  slug: string
  version: string
  title: string
  body: string
  status: ArticleStatus
  published_at: number | null
  author: string | null
  created_at: number
  updated_at: number
  posts: ChangelogPost[]
}

export type ChangelogInput = { version: string; title: string; body: string; postIds: number[] }

export function parseChangelog(value: unknown): { input: ChangelogInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const version = text(CHANGELOG_LIMITS.version, 'Versi')(raw.version ?? '')
  if ('error' in version) errors.version = version.error
  const title = text(CHANGELOG_LIMITS.title, 'Judul', true)(raw.title)
  if ('error' in title) errors.title = title.error
  const body = text(CHANGELOG_LIMITS.body, 'Isi')(raw.body ?? '')
  if ('error' in body) errors.body = body.error
  const ids = raw.postIds ?? []
  const postIds = Array.isArray(ids) && ids.every(id => Number.isSafeInteger(id) && id > 0) ? [...new Set(ids as number[])] : null
  if (!postIds || postIds.length > CHANGELOG_LIMITS.posts) errors.postIds = `Pilih paling banyak ${CHANGELOG_LIMITS.posts} masukan.`
  if (Object.keys(errors).length) return { errors }
  return { input: { version: (version as { value: string }).value, title: (title as { value: string }).value, body: (body as { value: string }).value, postIds: postIds! } }
}

// ---- Widget origins (phase 3) ----

/**
 * Whether a page's `origin` may embed the product's widget: one of `domains` (one origin per line, as
 * `parseWidgetDomains` stores them), matched as CSP matches a source. A wildcard `https://*.host` matches the same
 * scheme with one or more labels before `.host` and the default port, never the bare `https://host` and never
 * `https://evilhost`. Self-contained on purpose: the widget loader embeds this function's source, so the loader, the
 * iframe's `postMessage` check, and the `frame-ancestors` header (`frameAncestors`) follow one matcher.
 */
export function originAllowed(origin: string, domains: string): boolean {
  const wanted = String(origin).toLowerCase()
  const lines = String(domains).split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim().toLowerCase()
    if (!line) continue
    if (line === wanted) return true
    const star = line.indexOf('://*.')
    if (star < 0) continue
    const scheme = line.slice(0, star + 3)
    const suffix = line.slice(star + 4)
    if (wanted.slice(0, scheme.length) !== scheme) continue
    const host = wanted.slice(scheme.length)
    if (host.length <= suffix.length || host.slice(host.length - suffix.length) !== suffix) continue
    if (/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host.slice(0, host.length - suffix.length))) return true
  }
  return false
}

/** The `frame-ancestors` sources of a product's widget page: its widget domains, or `'none'` when there are none. */
export const frameAncestors = (domains: string) => domains.split('\n').map(line => line.trim()).filter(Boolean).join(' ') || "'none'"

// ---- Conversations (phase 3) ----

export const CONVERSATION_STATUSES = ['ai', 'open', 'snoozed', 'closed'] as const
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number]
export const CONVERSATION_LABELS: Record<ConversationStatus, string> = { ai: 'Ditangani AI', open: 'Perlu dibalas', snoozed: 'Ditunda', closed: 'Selesai' }
export const MESSAGE_ROLES = ['visitor', 'ai', 'staff', 'system', 'note'] as const
export type MessageRole = (typeof MESSAGE_ROLES)[number]

/** Inbox filters: Perlu dibalas (open), Ditangani AI, Ditunda, Selesai, Semua. */
export const INBOX_FILTERS = ['open', 'ai', 'snoozed', 'closed', 'all'] as const
export type InboxFilter = (typeof INBOX_FILTERS)[number]

export const MESSAGE_LIMITS = { body: 4000, subject: 120, page: 100, list: 40, pageUrl: 500, pageTitle: 200, snoozeDays: 90 } as const

/** The system line of a conversation that waits for people. */
export const TEAM_REPLIES_HERE = 'Tim kami akan membalas di sini.'

export type Message = {
  id: number
  conversation_id: number
  seq: number
  role: MessageRole
  /** The staff member's name for `staff` and `note` ("Mantan anggota tim" when the account is gone); for a visitor never the sign-in name (`staffName`). */
  author: string | null
  client_id: string | null
  body: string
  cards: MessageCard[]
  created_at: number
}

/** What the AI's answer rests on or did, shown under it: an article or website page it read, or feedback it created, voted, or commented. */
export type MessageCard =
  | { type: 'source'; article_id: number; slug: string; title: string }
  | { type: 'page'; page_id: number; url: string; title: string }
  | { type: 'post'; post_id: number; slug: string; title: string; status: PostStatus; action: 'created' | 'voted' | 'commented' }

/** A conversation as its visitor sees it in the widget. */
export type VisitorConversation = {
  id: number
  status: ConversationStatus
  subject: string
  last_seq: number
  last_message_at: number
  /** Messages from the team, the AI, or the system the visitor has not read. */
  unread: number
  last_message: { role: MessageRole; body: string } | null
}

export type VisitorThread = { conversation: VisitorConversation; messages: Message[] }

/** One row of the staff Inbox. */
export type InboxItem = {
  id: number
  product_id: number
  status: ConversationStatus
  subject: string
  last_seq: number
  last_message_at: number
  /** A visitor wrote after the team last read it. */
  unread: boolean
  snooze_until: number | null
  visitor: { id: number; name: string; kind: 'guest' | 'sso' }
  excerpt: string
}

export type InboxPage = { items: InboxItem[]; next: string | null }

/** The visitor panel beside a thread. */
export type VisitorPanel = {
  id: number
  kind: 'guest' | 'sso'
  name: string
  email: string
  external_id: string | null
  created_at: number
  last_seen_at: number
  conversations: { id: number; subject: string; status: ConversationStatus; last_message_at: number }[]
  posts: { id: number; slug: string; title: string; status: PostStatus; vote_count: number }[]
  votes: { id: number; slug: string; title: string; status: PostStatus }[]
}

/** A conversation as staff see it: the row, its page, its visitor, and its messages (internal notes included). */
export type InboxThread = InboxItem & {
  page_url: string | null
  page_title: string | null
  /** Why it left the AI: `takeover`, `visitor`, `ai_error`, or the AI's own reason; with the support rule it followed. */
  handoff_reason: string | null
  handoff_rule: string | null
  /** A staff member asked to take over while the AI was answering. */
  takeover_pending: boolean
  created_at: number
  closed_at: number | null
  staff_read_seq: number
  visitor_panel: VisitorPanel
  messages: Message[]
}

/** Unread conversations (a visitor wrote after the team read it) in total and per product. */
export type InboxCounts = { total: number; products: Record<number, number> }

/** Every way a conversation write can fail besides bad input. */
export type ConversationFailure = 'missing' | 'ai' | 'closed' | 'busy'

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/

export type MessageInput = { body: string; clientId: string }

/** A message: its text and the browser's idempotency key (`client_id`, unique per conversation). */
export function parseMessageInput(value: unknown): { input: MessageInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const body = text(MESSAGE_LIMITS.body, 'Pesan', true)(raw.body)
  if ('error' in body) errors.body = body.error
  if (typeof raw.clientId !== 'string' || !CLIENT_ID.test(raw.clientId)) errors.clientId = 'ID pesan tidak valid. Muat ulang halaman.'
  if (Object.keys(errors).length) return { errors }
  return { input: { body: (body as { value: string }).value, clientId: raw.clientId as string } }
}

export type StartInput = MessageInput & { pageUrl: string | null; pageTitle: string | null }

/** The first message of a new conversation, with the host page it was written on (from the loader's `page`). */
export function parseStartInput(value: unknown): { input: StartInput } | { errors: Record<string, string> } {
  const parsed = parseMessageInput(value)
  if ('errors' in parsed) return parsed
  const raw = value as Record<string, unknown>
  const pageUrl = typeof raw.pageUrl === 'string' && /^https?:\/\//.test(raw.pageUrl) ? raw.pageUrl.slice(0, MESSAGE_LIMITS.pageUrl) : null
  const pageTitle = typeof raw.pageTitle === 'string' && raw.pageTitle.trim() ? raw.pageTitle.trim().slice(0, MESSAGE_LIMITS.pageTitle) : null
  return { input: { ...parsed.input, pageUrl, pageTitle } }
}

/** A staff reply or internal note. */
export type StaffMessageInput = MessageInput & { internal: boolean }

export function parseStaffMessage(value: unknown): { input: StaffMessageInput } | { errors: Record<string, string> } {
  const parsed = parseMessageInput(value)
  if ('errors' in parsed) return parsed
  const internal = (value as Record<string, unknown>).internal ?? false
  if (typeof internal !== 'boolean') return { errors: { internal: 'Catatan internal harus ya atau tidak.' } }
  return { input: { ...parsed.input, internal } }
}

/** A snooze end: a time in the future, at most 90 days ahead. */
export function parseSnooze(value: unknown, now = Date.now()): { until: number } | { error: string } {
  const until = nonObject(value) ? null : (value as Record<string, unknown>).until
  if (typeof until !== 'number' || !Number.isSafeInteger(until) || until <= now || until > now + MESSAGE_LIMITS.snoozeDays * 24 * 60 * 60 * 1000) {
    return { error: 'Waktu tunda tidak valid.' }
  }
  return { until }
}

/** The subject of a conversation: its first message on one line. */
export const subjectOf = (body: string) => body.replace(/\s+/g, ' ').trim().slice(0, MESSAGE_LIMITS.subject)

// ---- AI agent (phase 4) ----

/** The system lines of the AI's hand-offs and failures. */
export const HANDED_OFF = 'Diteruskan ke tim'
export const AI_FAILED = 'Maaf, asisten sedang bermasalah. Pesanmu sudah diteruskan ke tim.'
export const AI_LIMIT = 'Batas pesan ke asisten hari ini tercapai. Pesanmu sudah diteruskan ke tim.'

/** What a turn streams to the widget (`text/event-stream`, one JSON object per `data:` line). */
export type AgentEvent =
  | { t: 'thread'; thread: VisitorThread }
  | { t: 'message'; message: Message }
  | { t: 'status'; text: string }
  | { t: 'delta'; text: string }
  | { t: 'card'; card: MessageCard }
  | { t: 'handoff' }
  | { t: 'done' }
  | { t: 'error'; text: string }

/** An admin's test ("Uji asisten"): the history the browser keeps, ending with the visitor's message. */
export type AiTestMessage = { role: 'visitor' | 'ai'; body: string; posts: { post_id: number; title: string; action: string }[] }
export type AiTestInput = { messages: AiTestMessage[]; draft: { assistantName: string; model: string; instructions: string } }
export const AI_TEST_LIMITS = { messages: 20, posts: 3 } as const

/** `{ messages, draft: { assistantName, model, instructions } }`, the draft checked like the product's settings. */
export function parseAiTestInput(value: unknown): { input: AiTestInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const list = Array.isArray(raw.messages) ? raw.messages : []
  const messages: AiTestMessage[] = []
  for (const item of list.slice(-AI_TEST_LIMITS.messages)) {
    const entry = (nonObject(item) ? {} : item) as Record<string, unknown>
    const body = text(MESSAGE_LIMITS.body, 'Pesan', true)(entry.body)
    if ((entry.role !== 'visitor' && entry.role !== 'ai') || 'error' in body) { errors.messages = 'error' in body ? body.error : 'Riwayat tidak valid.'; break }
    const posts = (Array.isArray(entry.posts) ? entry.posts : []).slice(0, AI_TEST_LIMITS.posts).flatMap(post => {
      const card = (nonObject(post) ? {} : post) as Record<string, unknown>
      return Number.isSafeInteger(card.post_id) && typeof card.title === 'string' && typeof card.action === 'string'
        ? [{ post_id: card.post_id as number, title: card.title.slice(0, 200), action: card.action.slice(0, 20) }] : []
    })
    messages.push({ role: entry.role, body: body.value as string, posts })
  }
  if (!errors.messages && messages.at(-1)?.role !== 'visitor') errors.messages = 'Tulis pesan untuk diuji.'
  const draft = (nonObject(raw.draft) ? {} : raw.draft) as Record<string, unknown>
  const assistantName = SETTING_CHECKS.assistantName!(draft.assistantName)
  if ('error' in assistantName) errors.assistantName = assistantName.error
  const model = text(LIMITS.aiModel, 'Model AI')(draft.model ?? '')
  if ('error' in model) errors.aiModel = model.error
  const instructions = SETTING_CHECKS.aiInstructions!(draft.instructions ?? '')
  if ('error' in instructions) errors.aiInstructions = instructions.error
  if (Object.keys(errors).length) return { errors }
  const checkedText = (checked: ReturnType<Check>) => (checked as { value: string }).value
  return { input: { messages, draft: { assistantName: checkedText(assistantName), model: checkedText(model), instructions: checkedText(instructions) } } }
}

/** A result `search_help` gave in an admin's test, and which search found it. */
export type TraceHit = { kind: 'article' | 'page'; id: number; title: string; heading: string; via: ('keyword' | 'semantic')[] }

/** One tool call of an admin's test answer: its arguments and what it did. */
export type TraceStep = {
  tool: string
  args: Record<string, unknown>
  error?: string
  note?: string
  /** search_help: whether semantic search took part (off, not bound, or failed: false). */
  semantic?: boolean
  hits?: TraceHit[]
  /** read_article, read_page: what was read. */
  title?: string
  /** search_feedback: the posts found. */
  posts?: { post_id: number; title: string; status: PostStatus; votes: number }[]
}

/** An admin's test answer ("Uji asisten"): a turn's events, plus each tool call and the answer's usage. */
export type TestEvent = AgentEvent
  | { t: 'trace'; step: TraceStep }
  | { t: 'usage'; model: string; input: number; output: number; rounds: number; ms: number }

const sseEncoder = new TextEncoder()
/** One `text/event-stream` event of an AI turn. */
export const sseEvent = (event: TestEvent) => sseEncoder.encode(`data: ${JSON.stringify(event)}\n\n`)

export const RULE_LIMITS = { count: 20, title: 80, when: 500, instruction: 1000 } as const

/** A support rule: when the AI must hand the conversation to people. */
export type Rule = { id: number; product_id: number; title: string; when_text: string; instruction: string; enabled: boolean; position: number }
export type RuleInput = { title: string; whenText: string; instruction: string; enabled: boolean }

export function parseRule(value: unknown): { input: RuleInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const title = text(RULE_LIMITS.title, 'Judul', true)(raw.title)
  const when = text(RULE_LIMITS.when, 'Kapan berlaku', true)(raw.whenText)
  const instruction = text(RULE_LIMITS.instruction, 'Instruksi')(raw.instruction ?? '')
  if ('error' in title) errors.title = title.error
  if ('error' in when) errors.whenText = when.error
  if ('error' in instruction) errors.instruction = instruction.error
  if (typeof (raw.enabled ?? true) !== 'boolean') errors.enabled = 'Aktif harus ya atau tidak.'
  if (Object.keys(errors).length) return { errors }
  return { input: { title: (title as { value: string }).value, whenText: (when as { value: string }).value, instruction: (instruction as { value: string }).value, enabled: (raw.enabled ?? true) as boolean } }
}

// ---- AI usage (phase 5b) ----

/** The periods `/admin/feedback/ai` offers, in days. */
export const AI_USAGE_PERIODS = [7, 30, 90] as const
export type AiUsagePeriod = (typeof AI_USAGE_PERIODS)[number]
export const AI_PRICE_LIMITS = { model: 200, price: 1000 } as const

/**
 * AI turns of one product with one model on one local day. `answered`: turns that ended with an answer and were not
 * handed off; `handoffs` and `failures` count the others that went to people.
 */
export type AiUsageRow = {
  day: string; product_id: number; model: string
  turns: number; answered: number; handoffs: number; failures: number; tokens_in: number; tokens_out: number
}

/** A model's price in US dollars per million tokens, entered by an admin. */
export type AiPrice = { model: string; input_per_m: number; output_per_m: number; updated_at: number }

/** Everything `/admin/feedback/ai` shows about usage. */
export type AiUsageReport = {
  days: AiUsagePeriod
  /** The first local day of the period (`YYYY-MM-DD`); rows before it belong to the previous period. */
  from: string
  /** The last local day (today). */
  to: string
  /** Rows of this period and the previous one, by local day. */
  rows: AiUsageRow[]
  /** Each product's turns in the last 24 hours, the window its daily limit counts. */
  limits: { product_id: number; last_24h: number; limit: number }[]
  /** Admins' test answers ("Uji asisten") of this period, per product and model; not in `rows` or `limits`. */
  tests: { product_id: number; model: string; turns: number; tokens_in: number; tokens_out: number }[]
  /** Models with turns in the last 90 days, and every model with a price. */
  models: string[]
  prices: AiPrice[]
}

export type AiPriceInput = { model: string; inputPerM: number; outputPerM: number }

export function parseAiPrice(value: unknown): { input: AiPriceInput } | { errors: Record<string, string> } {
  if (nonObject(value)) return { errors: { form: 'Permintaan tidak valid.' } }
  const raw = value as Record<string, unknown>
  const errors: Record<string, string> = {}
  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  if (!model || model.length > AI_PRICE_LIMITS.model) errors.model = `Nama model wajib diisi, paling panjang ${AI_PRICE_LIMITS.model} karakter.`
  const price = (key: 'inputPerM' | 'outputPerM', label: string) => {
    const number = raw[key]
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > AI_PRICE_LIMITS.price) {
      errors[key] = `${label} harus angka 0 sampai ${AI_PRICE_LIMITS.price}.`
    }
  }
  price('inputPerM', 'Harga input')
  price('outputPerM', 'Harga output')
  if (Object.keys(errors).length) return { errors }
  return { input: { model, inputPerM: raw.inputPerM as number, outputPerM: raw.outputPerM as number } }
}

/** The estimated cost of rows in US dollars; tokens of a model without a price count nothing. */
export function usageCost(rows: Pick<AiUsageRow, 'model' | 'tokens_in' | 'tokens_out'>[], prices: Pick<AiPrice, 'model' | 'input_per_m' | 'output_per_m'>[]): number {
  const byModel = new Map(prices.map(price => [price.model, price]))
  let cost = 0
  for (const row of rows) {
    const price = byModel.get(row.model)
    if (price) cost += (row.tokens_in * price.input_per_m + row.tokens_out * price.output_per_m) / 1_000_000
  }
  return cost
}

// ---- Website as knowledge (phase 5a) ----

export const WEB_LIMITS = {
  sites: 5, pages: 200, url: 500, bytes: 2_000_000, timeoutMs: 10_000, text: 50_000, redirects: 3, sitemaps: 5,
  delayMs: 1000, maxDelayMs: 10_000, recrawlMs: 7 * 24 * 60 * 60 * 1000, results: 3,
} as const

export const WEB_PAGE_STATUSES = ['queued', 'done', 'skipped', 'failed'] as const
export type WebPageStatus = (typeof WEB_PAGE_STATUSES)[number]

/** A website the AI reads for one product, with its crawl's progress. */
export type WebSite = {
  id: number
  product_id: number
  url: string
  host: string
  status: 'idle' | 'crawling'
  /** Pages read in the last finished crawl. */
  page_count: number
  /** The current crawl's pages by status (all zero before the first crawl starts). */
  progress: Record<WebPageStatus, number>
  error: string | null
  crawled_at: number | null
  next_crawl_at: number | null
  created_at: number
}

export type WebPage = { id: number; url: string; title: string; status: WebPageStatus; error: string | null; fetched_at: number | null }

/** One search result from a website page (the AI's `search_help`). */
export type WebHit = { page_id: number; url: string; title: string; heading: string; excerpt: string }

/** The size of semantic search's vectors (`src/project/installer.json` creates the index with the same). */
export const SEMANTIC_DIMENSIONS = 256

/** Semantic search's state (`/admin/feedback/ai`): the switch, how much of the help is in the index, the last error. */
export type SemanticStatus = {
  enabled: boolean
  /** Chunks of help articles and website pages, and how many of them are in the index. */
  chunks: number
  indexed: number
  /** Vectors still to remove from the index. */
  deletes: number
  error: string | null
  error_at: number | null
  synced_at: number | null
}

/** A chunk the semantic search found, resolved with the same visibility as the keyword search. */
export type ChunkHit =
  | { chunk_id: number; source: 'article'; article_id: number; title: string; heading: string; excerpt: string }
  | { chunk_id: number; source: 'web'; page_id: number; url: string; title: string; heading: string; excerpt: string }

/** A page's text as the agent reads it. */
export type WebPageText = { id: number; url: string; title: string; text: string }

export type WebFailure = 'missing' | 'limit' | 'exists'

/**
 * A website's start address as an admin types it: `https://` is added when no scheme is given; http or https only,
 * no user name or password; the fragment is dropped.
 */
export function parseSiteUrl(value: unknown): { url: string; host: string } | { error: string } {
  if (typeof value !== 'string' || !value.trim()) return { error: 'Alamat situs wajib diisi.' }
  const typed = value.trim()
  if (typed.length > WEB_LIMITS.url) return { error: `Alamat situs paling panjang ${WEB_LIMITS.url} karakter.` }
  let url: URL
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`) } catch { return { error: 'Alamat situs tidak valid.' } }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { error: 'Alamat situs harus diawali http:// atau https://.' }
  if (url.username || url.password) return { error: 'Alamat situs tidak boleh berisi nama pengguna atau kata sandi.' }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') return { error: 'Alamat situs tidak valid.' }
  url.hash = ''
  return { url: url.href, host: url.host }
}
