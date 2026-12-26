// Shapes shared by the installer's routes and its page.
import { DEFAULT_TAG_ICON, isAppIcon, type AppIconKey } from './icons'
import { isHttpsUrl } from './site'

/** A secret of a release, from its .dev.vars.example (scripts/lib/dev-vars-template.ts). */
export type ReleaseSecret = { name: string; generate: string | null; prompt: boolean; min: number; help: string }

export type VectorizeMetric = 'cosine' | 'euclidean' | 'dot-product'
export type VectorizeMetadataIndex = { propertyName: string; indexType: 'string' | 'number' | 'boolean' }
/** The shape of a Vectorize index a release binds; fixed once the index exists, except that metadata indexes may be added. */
export type VectorizeIndex = { binding: string; dimensions: number; metric: VectorizeMetric; metadataIndexes: VectorizeMetadataIndex[] }

/** release.json, written by scripts/release.ts. */
export type Release = {
  format: 1
  usecase: string
  version: string
  commit: string
  title: string | null
  description: string | null
  workerName: string
  migrations: string[]
  secrets: ReleaseSecret[]
  r2Buckets: { binding: string; bucketName: string }[]
  durableObjects: { name: string; class_name: string }[]
  /** Vectorize indexes the release needs, by binding (absent in older releases): what wrangler.json cannot hold. */
  vectorize?: VectorizeIndex[]
  worker: { gzipBytes: number; freePlan: boolean }
  /** What this version changed, from the project's src/project/release-notes.md (absent in older releases). Plain text. */
  notes?: string | null
}

/**
 * A release as members see it: the version an admin offers, with the admin's title, description, icon, and
 * screenshot over the release's own, and the version's release notes.
 */
export type Offer = Release & {
  title: string
  tags: string[]
  featured: boolean
  icon: AppIconKey
  /** The screenshot's URL, or null. */
  screenshot: string | null
  /** This version's release notes (shownNotes), or null. */
  notes: string | null
  /** Bytes of the release zip (Worker, static assets, and release files), or null when the zip is missing. */
  packageBytes: number | null
}

/** One version of an app, as its history shows it. */
export type ReleaseChange = {
  version: string
  /** When the version became available here (ISO), or null when that is not known. */
  date: string | null
  notes: string | null
}
/** GET /api/releases/:usecase: the offer, and every version up to it, newest first. */
export type OfferDetail = Offer & { changes: ReleaseChange[] }

/** What an upgrade from `running` brings, newest first. */
export const changesSince = (changes: ReleaseChange[], running: string) => changes.filter(change => compareVersions(change.version, running) > 0)

const megabytes = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

/** The catalog card's size line: the compressed Worker, and the whole download (its static assets too) when known. */
export const releaseSize = ({ worker, packageBytes }: Pick<Offer, 'worker' | 'packageBytes'>) =>
  `Worker ${megabytes(worker.gzipBytes)} terkompresi${packageBytes ? ` · paket ${megabytes(packageBytes)}` : ''}`

// Said by name (R2) only where the member has to find it at Cloudflare.
export const R2_NOTICE = 'Menyimpan foto atau berkas. Cloudflare meminta metode pembayaran untuk mengaktifkan penyimpanannya; pemakaian di atas jatah gratis ditagih.'
export const CLOUDFLARE_SIGNUP = 'https://dash.cloudflare.com/sign-up'
/** Opening it gives an account that has none its workers.dev subdomain. */
export const WORKERS_DASHBOARD = 'https://dash.cloudflare.com/?to=/:account/workers-and-pages'
export const R2_DASHBOARD = 'https://dash.cloudflare.com/?to=/:account/r2/overview'
export const TOKEN_NOTICE = 'WebSIAP meneruskan permintaan Anda ke Cloudflare menggunakan token. Jika Anda mengaktifkan sinkronisasi, browser mengenkripsi token sebelum disimpan di WebSIAP.'

/** GET /api/releases: published apps (featured first, then sort and title) and the tags attached to them. */
export type Catalog = { releases: Offer[]; tags: PublicTag[] }

/** Typed to delete one's own account. */
export const DELETE_WORD = 'HAPUS'
/** Cloudflare's list of permissions given on its own page (OAuth), and of API tokens the member made. */
export const CLOUDFLARE_GRANTS = 'https://dash.cloudflare.com/?to=/profile/access-management/authorization'
export const CLOUDFLARE_TOKENS = 'https://dash.cloudflare.com/profile/api-tokens'

/** GET /api/installer/account: what deleting the signed-in account removes and leaves (account.ts). */
export type OwnAccount = {
  id: number
  name: string
  /** The Google email, or the user name. */
  login: string
  /** What is still needed besides DELETE_WORD: the password, signing in with Google again, or nothing. */
  confirm: 'password' | 'google' | 'none'
  lastAdmin: boolean
  /** Whether a synced Cloudflare permission is stored. */
  vault: boolean
  apps: { usecase: string; host: string }[]
  /** How long WebSIAP keeps downloaded backups; null while the owner has not decided. */
  backupDays: number | null
}
/** POST /api/installer/account/delete. `withdrawn`: how the permissions sent along ended at Cloudflare. */
export type DeletedAccount = { success: true; withdrawn: 'none' | 'done' | 'failed' }

/** The install form of an app, straight from its page: that page already showed what the details drawer would. */
export const installPath = (usecase: string) => `/app/pasang?${new URLSearchParams({ app: usecase, pasang: '1' })}`
/** The app whose install form an address asks for; null for the catalog, or an app the catalog does not offer. */
export const installTarget = (params: URLSearchParams, releases: Offer[]) =>
  params.get('pasang') === '1' ? releases.find(entry => entry.usecase === params.get('app')) ?? null : null

/** GET /api/installer/config. */
export type InstallerConfig = { oauthClientId: string | null }

/** GET /api/probe?host=...: the installed app's version and, with `setup=1`, whether it still needs setup (null if unknown). */
export type Probe = { status: number | null; version: { usecase: string | null; version: string; commit: string; migrations: string[]; capabilities?: string[] } | null; setup?: boolean | null }

/** A failed check is not evidence of downtime. A management token is not needed to probe the app. */
export function installationStatus(probe: Probe | null | undefined) {
  if (probe === undefined) return 'Memeriksa…'
  if (!probe) return 'Status belum diketahui'
  if (probe.setup) return 'Belum siap digunakan'
  return probe.version ? 'Aktif' : 'Tidak bisa dihubungi'
}

const hasCapability = ({ version }: Probe, usecase: string, capability: string) =>
  version?.usecase === usecase && Array.isArray(version.capabilities) && version.capabilities.includes(capability)

export const canRecoverAdmin = (probe: Probe, usecase: string) => probe.setup === false && hasCapability(probe, usecase, 'admin-recovery')
/** The app's build serves /api/backup/export once its Worker has a BACKUP_EXPORT_CODE. */
export const canExportBackup = (probe: Probe, usecase: string) => hasCapability(probe, usecase, 'backup-export')
/** A code the installer sets on a Worker: `<expiry, Unix seconds>.<64 hex>`. */
export const CODE = /^\d{10}\.[a-f0-9]{64}$/

export const USECASE = /^[a-z0-9][a-z0-9-]*$/
export const VERSION = /^\d+\.\d+\.\d+$/
export const ACCOUNT_ID = /^[0-9a-f]{32}$/
export const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
/** What deleting an app left (POST /api/installations/uninstall): R2 buckets and Vectorize indexes kept, custom domains not removed, the kit. */
export type UninstallResult = { buckets: string[]; indexes: string[]; domains: string[]; kit: 'deleted' | 'kept' | 'none' | 'failed' }
/** The recovery kit's Workers KV namespace in the member's account (deploy/kit.ts). */
export const kitNamespaceTitle = (workerName: string) => `${workerName}-kit`
export const WORKERS_DEV_HOST = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.workers\.dev$/

/** An app a member installed or upgraded through the installer: metadata only, never a token or a secret. */
export type Installation = {
  id: number
  account_id: string
  account_name: string
  worker_name: string
  usecase: string
  version: string
  host: string
  custom_domain: string | null
  created_at: string
  updated_at: string
}

/** POST /api/installations, after an install or upgrade succeeded. The server checks it against Cloudflare. */
export type InstallationInput = { accountId: string; workerName: string; usecase: string; version: string }

/** What the server records once Cloudflare confirmed the input. */
export type InstallationRecord = InstallationInput & { accountName: string; host: string }

/** GET /api/installations: the member's apps, the offered release of each of their usecases (hidden ones too), and the usecases with a public history. */
export type MyInstallations = { installations: Installation[]; offers: Record<string, Offer>; histories: string[] }

export const TAG_LIMITS = { slug: 40, name: 40, maxPerApp: 10 } as const
export const TAG_SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/

/** Admin-managed tag for grouping apps on the landing page and catalog. */
export type Tag = {
  slug: string
  name: string
  icon: AppIconKey
  sort: number
  /** Shown as a filter chip on the landing page and main catalog when used by at least one visible app. */
  pinned: boolean
  /** Its apps are for technical people: the landing page puts them last, folded. */
  technical: boolean
  created_at: string
  updated_at: string
}

export type PublicTag = Pick<Tag, 'slug' | 'name' | 'icon' | 'sort' | 'pinned' | 'technical'>
export type AdminTag = Tag & { appCount: number }
export type TagInput = { slug: string; name: string; icon: AppIconKey; sort: number; pinned: boolean; technical: boolean }
/** `technical` left out keeps what is saved. */
export type TagUpdateInput = Omit<TagInput, 'slug' | 'technical'> & { technical?: boolean }

export function slugifyTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, TAG_LIMITS.slug)
    .replace(/-+$/g, '')
}

export function parseTagInput(value: unknown): { data: TagInput } | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tag tidak valid.' }
  const { name, slug, icon = DEFAULT_TAG_ICON, sort = 0, pinned = false, technical = false } = value as Record<string, unknown>
  if (typeof name !== 'string') return { error: 'Isi nama tag (maks. 40 karakter).' }
  const cleanName = name.trim()
  if (!cleanName || cleanName.length > TAG_LIMITS.name) return { error: 'Isi nama tag (maks. 40 karakter).' }
  const rawSlug = typeof slug === 'string' && slug.trim() ? slug.trim().toLowerCase() : slugifyTag(cleanName)
  if (!rawSlug) return { error: 'Nama tag harus memuat huruf atau angka.' }
  if (typeof slug === 'string' && slug.trim() && !TAG_SLUG.test(rawSlug)) {
    return { error: 'Kode tag hanya boleh huruf kecil, angka, dan tanda hubung.' }
  }
  if (!TAG_SLUG.test(rawSlug)) return { error: 'Kode tag tidak valid.' }
  if (!isAppIcon(icon)) return { error: 'Ikon tag tidak valid.' }
  if (typeof sort !== 'number' || !Number.isInteger(sort) || Math.abs(sort) > 10_000) return { error: 'Urutan tag harus berupa bilangan bulat.' }
  if (typeof pinned !== 'boolean') return { error: 'Status filter tag tidak valid.' }
  if (typeof technical !== 'boolean') return { error: 'Status kelompok teknis tidak valid.' }
  return { data: { slug: rawSlug, name: cleanName, icon, sort, pinned, technical } }
}

export function parseTagUpdateInput(value: unknown): { data: TagUpdateInput } | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'Data tag tidak valid.' }
  const { name, icon, sort, pinned, technical } = value as Record<string, unknown>
  if (typeof name !== 'string') return { error: 'Isi nama tag (maks. 40 karakter).' }
  const cleanName = name.trim()
  if (!cleanName || cleanName.length > TAG_LIMITS.name) return { error: 'Isi nama tag (maks. 40 karakter).' }
  if (!isAppIcon(icon)) return { error: 'Ikon tag tidak valid.' }
  if (typeof sort !== 'number' || !Number.isInteger(sort) || Math.abs(sort) > 10_000) return { error: 'Urutan tag harus berupa bilangan bulat.' }
  if (typeof pinned !== 'boolean') return { error: 'Status filter tag tidak valid.' }
  if (technical !== undefined && typeof technical !== 'boolean') return { error: 'Status kelompok teknis tidak valid.' }
  return { data: { name: cleanName, icon, sort, pinned, technical } }
}

/** When an app sends data to a service outside its owner's Cloudflare account. */
export const SENT_WHEN = { selalu: 'Selalu', tombol: 'Saat tombolnya ditekan', nyala: 'Hanya kalau Anda nyalakan' } as const
export type DataSent = { service: string; what: string; when: keyof typeof SENT_WHEN }

/** What an app's own page says beyond its release; null or an empty list leaves that part out. */
export type AppPage = {
  /** One line for lists. */
  summary: string | null
  /** The page's opening sentence. */
  tagline: string | null
  audience: string[]
  features: string[]
  demo_url: string | null
  data_sent: DataSent[]
  /** The version somebody checked `data_sent` against, or null: never checked, which is not "nothing is sent". */
  data_sent_version: string | null
}
export const EMPTY_PAGE: AppPage = { summary: null, tagline: null, audience: [], features: [], demo_url: null, data_sent: [], data_sent_version: null }
export const PAGE_LIMITS = {
  summary: 80, tagline: 160, demoUrl: 200,
  audience: { rows: 6, length: 100 }, features: { rows: 12, length: 120 },
  sent: { rows: 12, service: 60, what: 160 },
} as const

/** Validates untrusted page data. Empty lines are dropped, and runs of spaces become one. */
export function parseAppPage(value: unknown): { data: AppPage } | { error: string } {
  const invalid = { error: 'Data halaman aplikasi tidak valid.' }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid
  const { summary, tagline, audience, features, demo_url, data_sent, data_sent_version } = value as Record<string, unknown>
  const line = (field: unknown) => typeof field === 'string' ? field.replace(/\s+/g, ' ').trim() : null
  const lines = (field: unknown) => Array.isArray(field) && field.every(item => typeof item === 'string') ? field.map(item => line(item)!).filter(Boolean) : null
  for (const field of [summary, tagline, demo_url, data_sent_version]) if (field !== null && typeof field !== 'string') return invalid
  const [cleanSummary, cleanTagline, url] = [line(summary) || null, line(tagline) || null, line(demo_url) || null]
  if ((cleanSummary?.length ?? 0) > PAGE_LIMITS.summary) return { error: 'Ringkasan maksimal 80 karakter.' }
  if ((cleanTagline?.length ?? 0) > PAGE_LIMITS.tagline) return { error: 'Kalimat pembuka maksimal 160 karakter.' }
  const [cleanAudience, cleanFeatures] = [lines(audience), lines(features)]
  if (!cleanAudience || !cleanFeatures) return invalid
  const fits = (list: string[], limit: { rows: number; length: number }) => list.length <= limit.rows && list.every(item => item.length <= limit.length)
  if (!fits(cleanAudience, PAGE_LIMITS.audience)) return { error: 'Untuk siapa: isi paling banyak 6 baris, masing-masing 100 karakter.' }
  if (!fits(cleanFeatures, PAGE_LIMITS.features)) return { error: 'Yang bisa dilakukan: isi paling banyak 12 baris, masing-masing 120 karakter.' }
  if (url && !isHttpsUrl(url)) return { error: 'Alamat demo harus diawali https://.' }
  if (!Array.isArray(data_sent)) return invalid
  if (data_sent.length > PAGE_LIMITS.sent.rows) return { error: 'Maksimal 12 layanan per aplikasi.' }
  const sent: DataSent[] = []
  for (const row of data_sent as unknown[]) {
    if (!row || typeof row !== 'object') return invalid
    const { service, what, when } = row as Record<string, unknown>
    const [cleanService, cleanWhat] = [line(service), line(what)]
    if (!cleanService || !cleanWhat) return { error: 'Isi nama layanan dan data yang dikirim.' }
    if (cleanService.length > PAGE_LIMITS.sent.service || cleanWhat.length > PAGE_LIMITS.sent.what) return { error: 'Nama layanan maksimal 60 karakter, data yang dikirim maksimal 160.' }
    if (typeof when !== 'string' || !Object.hasOwn(SENT_WHEN, when)) return invalid
    sent.push({ service: cleanService, what: cleanWhat, when: when as DataSent['when'] })
  }
  if (data_sent_version !== null && (!VERSION.test(data_sent_version as string) || (data_sent_version as string).length > 32)) return { error: 'Versi yang diperiksa tidak ada.' }
  return { data: { summary: cleanSummary, tagline: cleanTagline, audience: cleanAudience, features: cleanFeatures, demo_url: url, data_sent: sent, data_sent_version: data_sent_version as string | null } }
}

/** A picture on an app's page, kept in the RELEASES bucket at `key`. `caption` is its alternative text too. */
export type Screenshot = { id: number; key: string; caption: string; kind: 'hp' | 'laptop'; sort: number }
export type ScreenshotInput = Pick<Screenshot, 'caption' | 'kind' | 'sort'>
export const SCREENSHOT_LIMITS = { perApp: 8, caption: 80 } as const

export function parseScreenshotInput(value: unknown): { data: ScreenshotInput } | { error: string } {
  const { caption, kind, sort = 0 } = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>
  const clean = typeof caption === 'string' ? caption.replace(/\s+/g, ' ').trim() : ''
  if (!clean) return { error: 'Isi keterangan gambar.' }
  if (clean.length > SCREENSHOT_LIMITS.caption) return { error: 'Keterangan gambar maksimal 80 karakter.' }
  if (kind !== 'hp' && kind !== 'laptop') return { error: 'Pilih layar HP atau laptop.' }
  if (typeof sort !== 'number' || !Number.isInteger(sort) || Math.abs(sort) > 10_000) return { error: 'Urutan gambar harus berupa bilangan bulat.' }
  return { data: { caption: clean, kind, sort } }
}

/** The public page with what changed in each version of an app. */
export const historyPath = (usecase: string) => `/aplikasi/${usecase}/perubahan`

/** The public URL of a file under `_media/`. Every upload has a new name, so it never changes. */
export const mediaUrl = (key: string) => `/api/media/${key.replace(/^_media\//, '')}`

/** An admin's choices for one usecase (a row of installer_apps). */
export type AppSettings = {
  usecase: string
  /** Listed in the catalog and on the landing page. New usecases are hidden until an admin publishes them. */
  visible: boolean
  /** The pinned version in manual mode. */
  offered_version: string | null
  follow_latest: boolean
  /** Over the release's own title and description; null keeps the release's. */
  title: string | null
  description: string | null
  sort: number
  featured: boolean
  icon: AppIconKey
  /** Ordered tag slugs attached to this app (max 10). */
  tags: string[]
  /** The screenshot's key in the RELEASES bucket, or null. */
  screenshot_key: string | null
  page: AppPage
  /** In the admin's order. */
  screenshots: Screenshot[]
  updated_at: string
}

/** The public URL of an app's screenshot; the file name in `?v=` makes a new upload a new URL. */
export const screenshotUrl = (usecase: string, key: string) => `/api/media/${usecase}/screenshot?v=${encodeURIComponent(key.split('/').pop()!)}`

/** PUT /api/admin/releases/:usecase. `page` left out keeps what is saved. */
export type AppInput = Pick<AppSettings, 'visible' | 'offered_version' | 'follow_latest' | 'title' | 'description' | 'sort' | 'featured' | 'icon' | 'tags'> & { page?: AppPage }

export const APP_LIMITS = { title: 80, description: 500, notes: 2000 } as const

/** The notes a version shows: the admin's text, else the text that came with the release, else none. */
export const shownNotes = (admin: string | undefined, fromPackage: string | null | undefined): string | null => admin?.trim() || fromPackage || null

/** `notes` of a release.json, which is not trusted for shape: null unless it is text within the limit. */
export function parsePackageNotes(value: unknown): string | null {
  const text = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : ''
  return text.length <= APP_LIMITS.notes ? text || null : null
}

export function parseTagList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null
  const cleanTags: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || !TAG_SLUG.test(item)) return null
    if (!seen.has(item)) {
      seen.add(item)
      cleanTags.push(item)
    }
  }
  return cleanTags.length <= TAG_LIMITS.maxPerApp ? cleanTags : null
}

/** Validates untrusted input, all but `page` (parseAppPage). A visible app in manual mode needs a pinned version. */
export function parseAppInput(value: unknown): AppInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { visible, offered_version, follow_latest = false, title, description, sort, featured, icon, tags = [] } = value as Record<string, unknown>
  // A string (trimmed, empty → null), null, or undefined when it is neither.
  const text = (field: unknown) => field === null || field === undefined ? null : typeof field === 'string' ? (field.trim() || null) : undefined
  const cleanTitle = text(title)
  const cleanDescription = text(description)
  if (typeof visible !== 'boolean' || typeof featured !== 'boolean' || !isAppIcon(icon)) return null
  if (typeof follow_latest !== 'boolean') return null
  if (offered_version !== null && (typeof offered_version !== 'string' || offered_version.length > 32 || !VERSION.test(offered_version))) return null
  if (cleanTitle === undefined || cleanDescription === undefined) return null
  if ((cleanTitle?.length ?? 0) > APP_LIMITS.title || (cleanDescription?.length ?? 0) > APP_LIMITS.description) return null
  if (typeof sort !== 'number' || !Number.isInteger(sort) || Math.abs(sort) > 10_000) return null
  const cleanTags = parseTagList(tags)
  if (!cleanTags) return null
  if (visible && !follow_latest && !offered_version) return null
  return { visible, offered_version, follow_latest, title: cleanTitle, description: cleanDescription, sort, featured, icon, tags: cleanTags }
}

/**
 * One usecase in the admin's release list: what the bucket has, and the admin's choices (null: never saved). `notes`
 * are the admin's by version, `packageNotes` those that came with the releases (absent from a site older than them).
 */
export type AdminApp = { usecase: string; versions: string[]; latest: Release; latestCompleteVersion: string | null; settings: AppSettings | null; notes: Record<string, string>; packageNotes?: Record<string, string> }

/** GET /api/admin/installations. */
export type AdminInstallation = Installation & { username: string }
export type InstallationsSummary = { usecase: string; version: string; count: number }[]

/** Validates untrusted input. Null when a field is missing or malformed. */
export function parseInstallationInput(value: unknown): InstallationInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { accountId, workerName, usecase, version } = value as Record<string, unknown>
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId)) return null
  if (typeof workerName !== 'string' || !WORKER_NAME.test(workerName)) return null
  if (typeof usecase !== 'string' || !USECASE.test(usecase) || usecase.length > 63) return null
  if (typeof version !== 'string' || !VERSION.test(version) || version.length > 32) return null
  return { accountId, workerName, usecase, version }
}

/** Compares two MAJOR.MINOR.PATCH versions. */
export function compareVersions(a: string, b: string) {
  const [x, y] = [a, b].map(version => version.split('.').map(Number))
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return x![i]! - y![i]!
  return 0
}

/**
 * A member's token vault (docs/installer/accounts-usage-vault.md): their remembered API tokens, encrypted in the
 * browser with a key derived from a passphrase the server never sees. The server stores and returns it as is.
 * `version` counts writes: a write names the version it replaces, so two devices never overwrite each other.
 */
export type Vault = { salt: string; iterations: number; data: string; version: number }
export const VAULT_LIMITS = { minIterations: 100_000, maxIterations: 5_000_000, maxData: 65_536 } as const
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
export const VAULT_DATA = /^v1:[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}$/

/** A vault write `{ salt, iterations, data, version }`, `version` being the one it replaces (0: none yet), or null. Pure. */
export function parseVaultInput(value: unknown): Vault | null {
  if (!value || typeof value !== 'object') return null
  const { salt, iterations, data, version } = value as Record<string, unknown>
  if (typeof salt !== 'string' || salt.length !== 24 || !BASE64.test(salt)) return null
  if (typeof iterations !== 'number' || !Number.isSafeInteger(iterations) || iterations < VAULT_LIMITS.minIterations || iterations > VAULT_LIMITS.maxIterations) return null
  if (typeof data !== 'string' || data.length > VAULT_LIMITS.maxData || !VAULT_DATA.test(data)) return null
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) return null
  return { salt, iterations, data, version }
}

/**
 * One Cloudflare account's resource usage (usage.ts), from the GraphQL Analytics API with the member's token. Daily
 * numbers cover today in UTC (when Cloudflare's free allowances reset), monthly ones the month so far, stored sizes the
 * last day's largest. `gaps` names what Cloudflare did not answer (a product the account has never used, say).
 */
export type UsageReport = {
  day: string
  monthStart: string
  daily: { workerRequests: number; workerErrors: number; workerCpuP99Ms: number | null; doRequests: number; doGbSeconds: number; doRowsRead: number; doRowsWritten: number; aiNeurons: number }
  monthly: { r2ClassA: number; r2ClassB: number; vectorizeQueried: number }
  stored: { doBytes: number; r2Bytes: number; vectorizeDimensions: number }
  workers: { name: string; requests: number; errors: number; cpuP99Ms: number | null; doRequests: number; doBytes: number }[]
  buckets: { name: string; bytes: number; classA: number; classB: number }[]
  indexes: { name: string; dimensions: number; queried: number }[]
  gaps: string[]
}
export type UsageKey = keyof UsageReport['daily'] | keyof UsageReport['monthly'] | 'doBytes' | 'r2Bytes' | 'vectorizeDimensions'

/**
 * The Workers Free allowances, as Cloudflare's pricing pages gave them on 2026-12-06 (Workers, Durable Objects, R2,
 * Workers AI, Vectorize). Shown as a reference only: a Paid account has other included amounts, and usage is not a bill.
 * Sizes in bytes, counting a GB as 10^9.
 * `workerCpuP99Ms` is intentionally excluded: it is a per-request performance metric (1% slowest requests such as
 * PBKDF2 login or cron/alarm bursts), not a consumable quota that halts an account when >10 ms.
 */
export const FREE_ALLOWANCE: Partial<Record<UsageKey, number>> = {
  workerRequests: 100_000, doRequests: 100_000, doGbSeconds: 13_000, doRowsRead: 5_000_000, doRowsWritten: 100_000,
  aiNeurons: 10_000, r2ClassA: 1_000_000, r2ClassB: 10_000_000, vectorizeQueried: 30_000_000,
  doBytes: 5e9, r2Bytes: 10e9, vectorizeDimensions: 5_000_000,
}
