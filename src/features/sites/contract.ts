// Shared by client and server: no React, Hono, or database imports.
import type { AuthRole } from '@/features/auth/contract'
import { isAddress } from '@/features/mail/contract'
import connectorBuild from './connector.json'

export type SiteStatus = 'pending' | 'connected' | 'error' | 'paused'

/** A site as the API returns it. The private key never leaves the Durable Object. */
export type Site = {
  id: number
  name: string
  url: string | null
  ajax_url: string | null
  status: SiteStatus
  error: string | null
  public_key: string
  login_user: string | null
  notes: string
  last_sync_at: string | null
  created_at: string
  /** A job of the site is queued or running: pages look again every 3 seconds until it is done. */
  busy: boolean
  /** From the last sync; null before the first. `updates` leaves out the ignored ones (SPEC section 10). */
  wp: string | null
  php: string | null
  updates: number | null
  tags: string[]
  /** The client the site belongs to (SPEC section 11), at most one. */
  client_id: number | null
  client_name: string | null
}

/** Who acts: a signed-in account. Only an admin sees or changes sites (SPEC section 2). */
export type Actor = { id: number; role: AuthRole; name: string }

export const SITE_LIMITS = { name: 100, url: 2000, notes: 5000, tag: 40, tags: 10, component: 150 } as const

export const SITE_MESSAGES = {
  notFound: 'Situs tidak ditemukan.',
  badAddress: 'Alamat situs harus HTTPS dan bisa dibuka dari internet.',
  alreadyConnected: 'Situs ini sudah terhubung.',
  badCode: 'Kode koneksi tidak berlaku. Buat kode baru di dashboard.',
  notEnrolled: 'Situs belum terhubung. Tempel kode koneksi di WordPress situs.',
  paused: 'Situs sedang dijeda.',
  cannotPause: 'Hanya situs yang terhubung yang bisa dijeda.',
  badTags: 'Tag maksimal 10, masing-masing 1 sampai 40 karakter.',
  badNotes: 'Catatan maksimal 5000 karakter.',
  badState: 'Jawaban situs tidak lengkap. Perbarui Connector Jagawp di situs.',
  notConnected: 'Situs tidak terhubung. Coba sinkronkan atau hubungkan ulang.',
  noLoginUser: 'Pilih pengguna untuk WP Admin dulu.',
  notAdmin: 'Pengguna login bukan administrator di situs ini. Pilih pengguna lain.',
  noItems: 'Pilih minimal satu pembaruan.',
  fileMods: 'Situs ini melarang perubahan file (DISALLOW_FILE_MODS).',
  checksum: 'Situs menolak zip connector karena checksum-nya berbeda. Coba lagi; bila tetap gagal, unduh connector dari dashboard dan pasang manual.',
  connectorFolder: 'Connector di situs terpasang di folder selain jagawp-connector. Pasang ulang connector dari dashboard secara manual.',
  noPackage: 'Lisensi plugin ini tidak aktif atau pembaruannya harus dilakukan manual.',
  noUpdate: 'Pembaruan ini sudah tidak tersedia di situs. Sinkronkan lagi.',
  credentials: 'Situs meminta kredensial FTP untuk mengubah file. Atur FS_METHOD di wp-config.php situs.',
  unchanged: 'Versi di situs tidak berubah.',
  nothingQueued: 'Pembaruan yang dipilih sudah tidak tersedia atau sedang berjalan. Sinkronkan lagi.',
  batchNotFound: 'Tugas pembaruan tidak ditemukan.',
  notSynced: 'Situs belum disinkronkan. Sinkronkan dulu.',
  manageOld: 'Connector Jagawp di situs ini terlalu lama untuk fitur ini. Perbarui connector dulu.',
  badManage: 'Pilih plugin atau tema dan tindakannya.',
  componentGone: 'Komponen ini tidak ada lagi di situs. Sinkronkan lagi.',
  alreadyActive: 'Komponen ini sudah aktif.',
  alreadyInactive: 'Komponen ini sudah nonaktif.',
  connectorSelf: 'Connector Jagawp tidak bisa dinonaktifkan dari dashboard.',
  pluginActive: 'Nonaktifkan plugin ini dulu sebelum menghapusnya.',
  activeTheme: 'Tema aktif tidak bisa dihapus.',
  parentTheme: 'Tema ini induk dari tema aktif, jadi tidak bisa dihapus.',
  manageRunning: 'Tindakan untuk komponen ini sedang berjalan.',
  manageUnchanged: 'Status di situs tidak berubah.',
  alreadyInstalled: 'Sudah terpasang di situs.',
  notOnWporg: 'Plugin atau tema ini tidak ditemukan di wordpress.org.',
  rollbackOrigin: 'Versi lama hanya tersedia untuk plugin dan tema dari wordpress.org.',
  noPrevious: 'Versi sebelumnya tidak tercatat atau sudah berubah. Sinkronkan lagi.',
  rollbackFolder: 'Komponen ini tidak terpasang di folder yang dipakai wordpress.org, jadi versi lamanya tidak bisa dipasang.',
  noVersion: 'wordpress.org tidak lagi menyediakan versi itu.',
  badIgnore: 'Pilih pembaruan plugin, tema, atau WordPress yang akan diabaikan.',
  nothingIgnored: 'Pembaruan yang dipilih sudah tidak tersedia di situs. Sinkronkan lagi.',
  notIgnoredNow: 'Pembaruan yang dipilih tidak sedang diabaikan.',
  badSearch: 'Pilih plugin atau tema, dan tulis kata kunci yang lebih pendek.',
  wporgDown: 'wordpress.org tidak menjawab. Coba lagi sebentar lagi.',
  badClient: 'Isi nama klien 1 sampai 100 karakter, email yang valid atau kosong, dan catatan maksimal 5000 karakter.',
  clientNotFound: 'Klien tidak ditemukan.',
  noClient: 'Klien yang dipilih tidak ada lagi. Muat ulang halaman.',
  badSchedule: 'Isi nama jadwal, pilih satu situs atau satu tag, hari, jam, zona waktu yang dikenal, dan minimal satu jenis pembaruan.',
  scheduleNotFound: 'Jadwal tidak ditemukan.',
  badMaintenance: 'Isi judul (maksimal 100 karakter) dan pesan (maksimal 500 karakter) untuk pengunjung.',
  cleanupIncomplete: 'Belum semua terhapus: waktu pembersihan habis. Jalankan lagi untuk sisanya.',
  badCleanup: 'Pilih minimal satu hal untuk dibersihkan. Jumlah revisi yang disimpan antara 0 dan 1000.',
  badUsersQuery: 'Pencarian, peran, atau halaman pengguna tidak valid.',
  badNewUser: 'Isi username, email, dan peran pengguna baru.',
  badUserChange: 'Pilih peran yang akan dipakai pengguna ini.',
  badReassign: 'Pilih pengguna lain yang akan menerima konten pengguna ini.',
  lastAdmin: 'Minimal harus ada satu administrator.',
  userExists: 'Username ini sudah dipakai di situs.',
  emailExists: 'Email ini sudah dipakai pengguna lain di situs.',
  badLogin: 'Username tidak valid. Pakai huruf, angka, dan karakter . - _ @ saja.',
  badEmail: 'Alamat email tidak valid.',
  badRole: 'Peran ini tidak ada di situs.',
  noUser: 'Pengguna ini sudah tidak ada di situs. Muat ulang daftar.',
  noReassign: 'Pengguna tujuan sudah tidak ada di situs. Pilih pengguna lain.',
  noPost: 'Pos ini sudah tidak ada di situs. Muat ulang daftar.',
  postsOld: 'Connector Jagawp di situs ini belum bisa mengelola pos dan halaman. Perbarui connector dulu.',
  noCategory: 'Kategori ini sudah tidak ada di situs.',
  badSlug: 'Slug tidak valid. Pakai huruf atau angka.',
  badPostTime: 'Waktu itu tidak ada di jam situs ini. Pilih waktu lain.',
  pastPostTime: 'Waktu itu sudah lewat di situs ini. Pilih waktu lain, atau terbitkan sekarang.',
  noPostPermission: 'Pengguna login tidak boleh melakukan ini di WordPress.',
  badAuthor: 'Penulis ini tidak boleh menulis pos di situs itu.',
  badContent: 'Situs menolak isi tulisan ini. Perbarui connector Jagawp di situs, lalu coba lagi.',
  badArticleImage: 'Gambar yang diterima situs tidak sama dengan yang dikirim. Tidak ada yang diterbitkan.',
  articleOpen: 'Draf tulisan ini sedang dibuka di editor WordPress. Tutup dulu di sana, lalu kirim ulang.',
  articleBusy: 'Situs masih mengerjakan tulisan ini.',
} as const

/** Why the rest of a site's items were cancelled (SPEC section 7). */
export const homeBrokeAfter = (name: string) => `Dihentikan: beranda bermasalah setelah memperbarui ${name}.`

/** A site's name: trimmed, 1 to 100 characters. Null when it is not. */
export function parseSiteName(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const name = value.trim()
  return name && name.length <= SITE_LIMITS.name ? name : null
}

// Address check, adapted from flowkit's `apps/ssrf.ts`: the Worker only calls sites that are public and HTTPS.
// The URL parser has already turned numeric forms (`2130706433`, `0x7f.1`, `::ffff:127.0.0.1`) into the canonical
// dotted or hex form checked below. A public name that resolves to a private address is left to Cloudflare, which
// does not let a Worker reach private networks.
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain', 'ip6-localhost', 'ip6-loopback', 'metadata', 'instance-data'])
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa', '.test', '.invalid', '.example']

function isReservedIpv4(host: string): boolean {
  const m = IPV4.exec(host)
  if (!m) return false
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])]
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) // shared address space (CGNAT)
    || (a === 169 && b === 254) // link-local, cloud metadata
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) // IETF protocol assignments, documentation
    || (a === 198 && (b === 18 || b === 19)) // benchmarking
    || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) // documentation
}

/** Every IPv6 literal is refused: WordPress sites are reached by name, and that leaves no mapped or tunnelled form to miss. */
const isIpv6 = (host: string) => host.startsWith('[')

/** A public `https://` address without credentials, or null. Used for a site's home address and its `admin-ajax.php`. */
export function parseSiteAddress(value: unknown): URL | null {
  if (typeof value !== 'string' || !value.trim() || value.length > SITE_LIMITS.url) return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (!host.includes('.') || BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some(suffix => host.endsWith(suffix))) return null
  if (isIpv6(host) || isReservedIpv4(host)) return null
  return url
}

/** A connection code is valid 30 minutes and works once (SPEC section 4). */
export const ENROLL_TOKEN_MS = 30 * 60_000

/** What the add and reconnect dialogs show once. `public_key` is the key the code installs. */
export type EnrollTicket = { site: Site; code: string; public_key: string; expires_at: string }

/** What the connector sends to `POST /api/connector/enroll` (wordpress/jagawp-connector/includes/enroll.php). */
export type EnrollInput = { token: string; site: number; home_url: string; ajax_url: string; user: string; wp: string; php: string; connector: string }

/** The result of removing a site: whether the connector forgot its key. */
export type RemoveResult = { removed: true; forgotten: boolean }

const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value : null

/**
 * Checks what a connector sent. Addresses are normalized: no query or fragment, the home address without a trailing
 * slash. Returns a message when the input cannot be used.
 */
export function parseEnrollInput(value: unknown): EnrollInput | { error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: SITE_MESSAGES.badCode }
  const v = value as Record<string, unknown>
  if (typeof v.token !== 'string' || !/^[a-f0-9]{64}$/.test(v.token) || !Number.isSafeInteger(v.site) || (v.site as number) < 1) return { error: SITE_MESSAGES.badCode }
  const home = parseSiteAddress(v.home_url)
  const ajax = parseSiteAddress(v.ajax_url)
  if (!home || !ajax || !ajax.pathname.endsWith('/admin-ajax.php')) return { error: SITE_MESSAGES.badAddress }
  const user = text(v.user, 60)
  if (!user) return { error: SITE_MESSAGES.badCode }
  return {
    token: v.token, site: v.site as number,
    home_url: `${home.origin}${home.pathname}`.replace(/\/+$/, ''),
    ajax_url: `${ajax.origin}${ajax.pathname}`,
    user, wp: text(v.wp, 40) ?? '', php: text(v.php, 40) ?? '', connector: text(v.connector, 40) ?? '',
  }
}

// Sync (SPEC section 5): what the connector's `state` action answers (wordpress/jagawp-connector/includes/commands.php),
// kept as one snapshot per site.

/**
 * A plugin or theme. `file` is what WordPress updates it by (plugin file, theme stylesheet). `origin` is `wporg` when
 * wordpress.org hosts it, by WordPress's own update data (null for premium and own components, and from connectors before
 * 0.3.0); a plugin hosted there has wordpress.org's `slug` (from 0.3.0), another its folder's or file's name. `parent` is a
 * child theme's parent theme. `previous` is what the dashboard recorded, not the site's answer (`withPrevious`): the
 * version this one replaced, the last time the version went up between two syncs.
 */
export type Component = {
  file: string; slug: string; name: string; version: string; active: boolean; update: string | null; package: boolean | null
  origin: 'wporg' | null; parent: string | null; previous: string | null
}

export type Snapshot = {
  wp: string; php: string; db: string; connector: string
  /** True when the connector can update itself (`update` with kind `connector`, 0.2.0 and later). */
  self_update: boolean
  /** False when the site forbids file changes (DISALLOW_FILE_MODS): updates cannot install. */
  file_mods: boolean
  plugins: Component[]; themes: Component[]
  /** The WordPress version on offer, or null. */
  core: string | null
  /** How many translation updates are waiting. */
  translations: number
  admins: string[]
  /** Maintenance mode (SPEC section 10); off, with the default words, from a connector that does not say. */
  maintenance: Maintenance
}

export type UpdateKind = 'plugin' | 'theme' | 'translation' | 'core' | 'connector'
export type Update = { kind: UpdateKind; file: string; name: string; from: string; to: string }
/** An update's entry in the activity log. */
export const updateAction = (kind: UpdateKind): ActivityAction => kind === 'core' ? 'Perbarui WordPress'
  : `Perbarui ${UPDATE_KIND_LABEL[kind].toLowerCase() as 'plugin' | 'tema' | 'terjemahan' | 'connector'}`

/** What an update is called in the activity log and in messages: "Yoast SEO 27.1 → 27.3"; a translation update has no versions. */
export const updateTarget = (update: Update) => update.kind === 'translation' ? update.name : `${update.name} ${update.from} → ${update.to}`

/** The connector this dashboard serves at `CONNECTOR_ZIP` (wordpress/jagawp-connector/build.ts): offered to older sites. */
export const CONNECTOR: { version: string; sha256: string } = connectorBuild
/** Where the connector's update installs it from: sites with a connector before 0.2.0 are updated by hand. */
export const CONNECTOR_FILE = 'jagawp-connector/jagawp-connector.php'

/** Whether the site's connector is older than the dashboard's; `self` when it can update itself (0.2.0 and later). */
export function connectorUpdate(snapshot: Pick<Snapshot, 'connector' | 'self_update'>): 'self' | 'manual' | null {
  if (compareVersions(snapshot.connector, CONNECTOR.version) >= 0) return null
  return snapshot.self_update ? 'self' : 'manual'
}
export const UPDATE_KIND_LABEL: Record<UpdateKind, string> = { plugin: 'Plugin', theme: 'Tema', translation: 'Terjemahan', core: 'WordPress', connector: 'Connector' }

/** A site's updates, in the order they are installed (SPEC section 7): plugins, themes, translations, core, connector. */
export function updatesOf(snapshot: Snapshot): Update[] {
  const components = (kind: 'plugin' | 'theme', list: Component[]) => list.filter(c => c.update)
    .map(c => ({ kind, file: c.file, name: c.name, from: c.version, to: c.update! }))
  return [
    ...components('plugin', snapshot.plugins),
    ...components('theme', snapshot.themes),
    ...snapshot.translations ? [{ kind: 'translation' as const, file: 'translations', name: `${snapshot.translations} terjemahan`, from: '', to: '' }] : [],
    ...snapshot.core ? [{ kind: 'core' as const, file: 'wordpress', name: 'WordPress', from: snapshot.wp, to: snapshot.core }] : [],
    ...connectorUpdate(snapshot) === 'self'
      ? [{ kind: 'connector' as const, file: CONNECTOR_FILE, name: 'Jagawp Connector', from: snapshot.connector, to: CONNECTOR.version }] : [],
  ]
}

const SPECIAL: Record<string, number> = { dev: 0, alpha: 1, a: 1, beta: 2, b: 2, rc: 3, pl: 1000000, p: 1000000 }
/** A version's parts: a number becomes 10 or more; a label ranks below it as in PHP's version_compare (pl above). */
function parts(version: string): number[] {
  return version.trim().toLowerCase().replace(/([a-z])(\d)|(\d)([a-z])/g, '$1$3.$2$4').split(/[.\-_+]/).filter(Boolean)
    .map(part => /^\d+$/.test(part) ? Number(part) + 10 : (SPECIAL[part] ?? -1))
}

/**
 * Compares two WordPress versions: negative, zero, or positive. A missing part counts as zero ("1.0" = "1.0.0"); a
 * pre-release label comes before the release ("1.0-beta" < "1.0"). Numbers above 10 are versions, below are labels.
 */
export function compareVersions(a: string, b: string): number {
  const x = parts(a), y = parts(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i] ?? 10, q = y[i] ?? 10
    if (p !== q) return p - q
  }
  return 0
}


const LIST_MAX = 1000
const short = (value: unknown, max = 200) => typeof value === 'string' && value.length <= max ? value : null

function parseComponent(value: unknown): Component | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const file = short(v.file, 300), slug = short(v.slug), name = short(v.name, 300), version = short(v.version, 60)
  if (!file || slug === null || name === null || version === null || typeof v.active !== 'boolean') return null
  const update = v.update === null || v.update === undefined ? null : short(v.update, 60)
  if (update === null && v.update !== null && v.update !== undefined) return null
  return { file, slug, name: name || slug || file, version, active: v.active, update: update || null,
    package: typeof v.package === 'boolean' ? v.package : null, origin: v.origin === 'wporg' ? 'wporg' : null, parent: short(v.parent) || null, previous: null }
}

/** Checks a `state` answer; null when anything is missing or malformed (an older connector, or not the connector). */
export function parseSnapshot(value: unknown): Snapshot | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const wp = short(v.wp, 60), php = short(v.php, 60), db = short(v.db, 200) ?? '', connector = short(v.connector, 60)
  if (!wp || !php || !connector || typeof v.file_mods !== 'boolean') return null
  if (!Array.isArray(v.plugins) || !Array.isArray(v.themes)) return null
  if (v.plugins.length > LIST_MAX || v.themes.length > LIST_MAX) return null
  const plugins = v.plugins.map(parseComponent), themes = v.themes.map(parseComponent)
  const admins = parseAdmins(v.admins)
  if (plugins.includes(null) || themes.includes(null) || !admins) return null
  const core = v.core === null ? null : short(v.core, 60)
  if (core === null && v.core !== null) return null
  if (!Number.isSafeInteger(v.translations) || (v.translations as number) < 0) return null
  return { wp, php, db, connector, self_update: v.self_update === true, file_mods: v.file_mods, plugins: plugins as Component[], themes: themes as Component[],
    core: core || null, translations: v.translations as number, admins, maintenance: readMaintenance(v.maintenance) }
}

/** The logins of a site's administrators, as `state` and every change of a WordPress user list them. */
export function parseAdmins(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > LIST_MAX) return null
  const admins = value.map(a => short(a, 60))
  return admins.some(a => !a) ? null : admins as string[]
}

/**
 * A new snapshot with each component's `previous` (TC-27), from the snapshot it replaces: the old version when the version
 * went up, so an update made outside the dashboard counts too. A version that did not change keeps what was recorded; one
 * that went down (a version put back) or a component that is new has none.
 */
export function withPrevious(next: Snapshot, before: Snapshot | null): Snapshot {
  const record = (list: Component[], earlier: Component[] | undefined) => list.map(component => {
    const was = earlier?.find(other => other.file === component.file)
    if (!was) return component
    const change = compareVersions(component.version, was.version)
    return { ...component, previous: change > 0 ? was.version : change === 0 ? was.previous ?? null : null }
  })
  return { ...next, plugins: record(next.plugins, before?.plugins), themes: record(next.themes, before?.themes) }
}

/** Tags typed as "klien, toko" or sent as a list: trimmed, without repeats (case ignored). Null when over the limits. */
export function parseTags(value: unknown): string[] | null {
  const parts = typeof value === 'string' ? value.split(',') : Array.isArray(value) ? value : null
  if (!parts || parts.some(part => typeof part !== 'string')) return null
  const tags: string[] = []
  for (const tag of (parts as string[]).map(part => part.trim()).filter(Boolean)) {
    if (tag.length > SITE_LIMITS.tag) return null
    if (!tags.some(other => other.toLowerCase() === tag.toLowerCase())) tags.push(tag)
  }
  return tags.length <= SITE_LIMITS.tags ? tags : null
}

export function parseNotes(value: unknown): string | null {
  return typeof value === 'string' && value.length <= SITE_LIMITS.notes ? value : null
}

/** A site's client: an id, or null for none. Undefined when it is neither. */
export function parseClientId(value: unknown): number | null | undefined {
  if (value === null) return null
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

// Clients (SPEC section 11): the person or organisation a site belongs to. A site has at most one; deleting a client
// keeps its sites (TC-33).

export type Client = { id: number; name: string; email: string; notes: string; created_at: string; sites: number }
export type ClientInput = { name: string; email: string; notes: string }
export const CLIENT_LIMITS = { name: 100, email: 254, notes: 5000 } as const

/** What Tambah klien and Ubah klien send, trimmed. Null when a field is missing or over its limit. */
export function parseClientInput(value: unknown): ClientInput | null {
  const body = value as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return null
  const { name, email = '', notes = '' } = body
  if (typeof name !== 'string' || typeof email !== 'string' || typeof notes !== 'string') return null
  const input = { name: name.trim(), email: email.trim(), notes }
  if (!input.name || input.name.length > CLIENT_LIMITS.name || input.notes.length > CLIENT_LIMITS.notes) return null
  if (input.email && (input.email.length > CLIENT_LIMITS.email || !isAddress(input.email))) return null
  return input
}

/** A WordPress username from the site's administrators (the snapshot keeps them up to 60 characters). */
export function parseLoginUser(value: unknown): string | null {
  return typeof value === 'string' && value.length >= 1 && value.length <= 60 ? value : null
}

/** WP Admin: the one-time login link, valid 60 seconds. Never stored or logged (TC-04). */
export type LoginResult = { url: string }

/** One update chosen to run: a site's item from `updatesOf` (translations are one item, `file` "translations"). */
export type UpdateItem = { site: number; kind: UpdateKind; file: string }
export const UPDATE_LIMITS = { items: 500 } as const
/** Mulai pembaruan: the batch's id, the jobs queued, and the items left out (gone from the site, site not connected, or already running). */
export type BatchResult = { batch: string; queued: number; skipped: number }

/** The Pembaruan page: an update a connected site's last sync offers. `running`: a batch already has it queued or running. `ignored`: see `markUpdates`. */
export type AvailableUpdate = MarkedUpdate & { site: number; site_name: string; running: boolean }

/** A batch item's state: a job's status, with `cancelled` for one stopped by a broken home page (a failed job). */
export type BatchItemStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled' | 'unknown'
/** `held`: queued, but waiting for the site's backup ("Backup dulu"). */
export type BatchItem = Update & { id: number; site: number; status: BatchItemStatus; held: boolean; error: string | null; note: string | null }
/** `home`: how the home page was before the site's first item (null until checked). `busy`: a job of the site is still waiting. */
export type BatchSite = { id: number; name: string; home: 'ok' | 'broken' | null; busy: boolean }
export type Batch = { id: string; created_at: string; actor: string; sites: BatchSite[]; items: BatchItem[] }
/** The Pembaruan page's recent batches. */
export type BatchSummary = { id: string; created_at: string; actor: string; sites: number; items: number; finished: number; failed: number }

/** A batch id, as `startUpdates` makes it (a UUID). */
export const isBatchId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)

/** One update's key on the Pembaruan page. */
export const updateKey = (item: Pick<UpdateItem, 'site' | 'kind' | 'file'>) => `${item.site}:${item.kind}:${item.file}`

export function parseUpdateItems(value: unknown): UpdateItem[] | null {
  if (!Array.isArray(value) || !value.length || value.length > UPDATE_LIMITS.items) return null
  const items: UpdateItem[] = []
  for (const item of value as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object' || !Number.isSafeInteger(item.site) || typeof item.file !== 'string' || item.file.length > 300
      || !(typeof item.kind === 'string' && item.kind in UPDATE_KIND_LABEL)) return null
    if (!items.some(other => other.site === item.site && other.kind === item.kind && other.file === item.file))
      items.push({ site: item.site as number, kind: item.kind as UpdateKind, file: item.file })
  }
  return items
}

/**
 * Whether a snapshot shows an update applied: the installed version moved from the one it was made from (a
 * translation update leaves none to do). Decides an update that ended `unknown` (TC-10).
 */
export function updateApplied(snapshot: Snapshot, update: Pick<Update, 'kind' | 'file' | 'from'>): boolean {
  if (update.kind === 'core') return snapshot.wp !== update.from
  if (update.kind === 'connector') return snapshot.connector !== update.from
  if (update.kind === 'translation') return snapshot.translations === 0
  const installed = (update.kind === 'plugin' ? snapshot.plugins : snapshot.themes).find(c => c.file === update.file)
  return !!installed && installed.version !== update.from
}

// Ignored updates (SPEC section 10): the version an update goes to can be set aside for one site or for every site. It is
// left out of the Pembaruan page, the site list's count, and later the schedules; a newer version shows again. Starting
// an update by hand is not stopped by it (the Kerentanan page does that for a vulnerable component).

/** What can be ignored: a plugin, a theme, or WordPress. Translations are one item without a version, the connector's own update is not optional. */
export const IGNORABLE: readonly UpdateKind[] = ['plugin', 'theme', 'core']
export type IgnoreScope = 'site' | 'all'
/** An ignore as it applies to one site: `version` is the version the update goes to; `scope` says whether it was set for this site or for every site. */
export type Ignore = { kind: UpdateKind; file: string; version: string; scope: IgnoreScope }
/** An update chosen to ignore, or to stop ignoring: the site's item, and the version it goes to. */
export type IgnoreItem = UpdateItem & { version: string }
/** What an ignore or an un-ignore did: the items done, and the ones left out (the update is gone from the site, or was not ignored). */
export type IgnoreResult = { done: number; skipped: number }
/** An update with how it is ignored: `all` when any ignore for every site covers it, else `site`; null when none does. */
export type MarkedUpdate = Update & { ignored: IgnoreScope | null }

/** A site's updates in install order, each marked with the ignores that cover its component and the version it goes to. */
export function markUpdates(snapshot: Snapshot, ignores: readonly Ignore[]): MarkedUpdate[] {
  return updatesOf(snapshot).map(update => {
    const covering = ignores.filter(ignore => ignore.kind === update.kind && ignore.file === update.file && ignore.version === update.to)
    return { ...update, ignored: covering.some(ignore => ignore.scope === 'all') ? 'all' : covering.length ? 'site' : null }
  })
}

export function parseIgnoreItems(value: unknown): IgnoreItem[] | null {
  if (!Array.isArray(value) || !value.length || value.length > UPDATE_LIMITS.items) return null
  const items: IgnoreItem[] = []
  for (const item of value as Record<string, unknown>[]) {
    if (!item || typeof item !== 'object' || !Number.isSafeInteger(item.site) || !IGNORABLE.includes(item.kind as UpdateKind)
      || typeof item.file !== 'string' || !item.file || item.file.length > 300 || typeof item.version !== 'string' || !item.version || item.version.length > 60) return null
    if (!items.some(other => other.site === item.site && other.kind === item.kind && other.file === item.file && other.version === item.version))
      items.push({ site: item.site as number, kind: item.kind as UpdateKind, file: item.file, version: item.version })
  }
  return items
}

// Scheduled updates (SPEC section 10): a weekday and an hour, in the time zone kept with the schedule, for one site or for
// every site with a tag. A run is one batch of `update` jobs, so the home page checks and the stop rule of section 7
// apply to it, and it makes nothing that is not in the sites' last snapshots.

/** A run later than this after its time is not made: a schedule set for the night must not update a shop at noon. */
export const SCHEDULE_GRACE_MS = 2 * 3_600_000
export const SCHEDULE_LIMITS = { name: 100, zone: 60 } as const

/** What a schedule updates: plugins, themes, and WordPress when the update stays on the installed branch (see `isMinorCore`). Translations and the connector are never scheduled. */
export type ScheduleWhat = { plugins: boolean; themes: boolean; core: boolean }

/** What a person sets. Exactly one of `site` and `tag` is given; `weekday` is 0 (Sunday) to 6; `hour` is 0 to 23 on the clock of `time_zone` (an IANA name). */
export type ScheduleInput = ScheduleWhat & {
  name: string; site: number | null; tag: string | null; weekday: number; hour: number; time_zone: string; enabled: boolean
}

/**
 * A schedule as the API returns it. `site_name` is null when the target is a tag; `sites` is how many sites it covers now;
 * `next_at` is the next run (an instant); `last_run_at` is when it last ran or was due, `last_note` says how that went, and
 * `last_batch` is the batch it made (null when nothing was to be updated, or the run was not made).
 */
export type Schedule = ScheduleInput & {
  id: number; site_name: string | null; sites: number; next_at: string
  last_run_at: string | null; last_batch: string | null; last_note: string
}

export const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const
/** The weekday and hour of a schedule: "Minggu 03:00". */
export const scheduleClock = (schedule: Pick<ScheduleInput, 'weekday' | 'hour'>) => `${WEEKDAYS[schedule.weekday]} ${String(schedule.hour).padStart(2, '0')}:00`
/** When a schedule runs, as a person reads it: "Minggu 03:00 (Asia/Jakarta)". */
export const scheduleTime = (schedule: Pick<ScheduleInput, 'weekday' | 'hour' | 'time_zone'>) => `${scheduleClock(schedule)} (${schedule.time_zone})`

/** Whether `value` names a time zone this runtime knows. */
export function isTimeZone(value: string): boolean {
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
}

const clocks = new Map<string, Intl.DateTimeFormat>()
/** What the clock of a time zone reads at a moment (epoch ms). */
function zoneClock(at: number, timeZone: string) {
  let clock = clocks.get(timeZone)
  if (!clock) {
    clock = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    clocks.set(timeZone, clock)
  }
  return Object.fromEntries(clock.formatToParts(at).map(part => [part.type, Number(part.value)])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute' | 'second', number>
}

/** The moment a time zone's clock reads `hour`:00 on a date (month 0 to 11). A clock that skips the hour reads the next one; one that repeats it gives the first. */
export function clockToMoment(year: number, month: number, day: number, hour: number, timeZone: string): number {
  const wall = Date.UTC(year, month, day, hour)
  // The zone's offset at a moment: what its clock reads, taken as UTC, minus the moment.
  const offset = (at: number) => { const c = zoneClock(at, timeZone); return Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second) - at }
  const first = wall - offset(wall)
  // The offset may differ at the moment found (a daylight saving change in between): look again.
  const second = wall - offset(first)
  return zoneClock(second, timeZone).hour === hour ? second : first
}

/** The first moment after `after` (epoch ms) when the clock of `timeZone` reads `hour`:00 on `weekday` (0 = Sunday). */
export function nextRun(after: number, weekday: number, hour: number, timeZone: string): number {
  const today = zoneClock(after, timeZone)
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = new Date(Date.UTC(today.year, today.month - 1, today.day + ahead))
    if (day.getUTCDay() !== weekday) continue
    const at = clockToMoment(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hour, timeZone)
    if (at > after) return at
  }
  throw new Error(`no ${hour}:00 on weekday ${weekday} within a week of ${after}`)
}

/** Whether a WordPress update stays on the installed branch (x.y): 6.4 → 6.4.2 is minor, 6.4.2 → 6.5 is not. */
export function isMinorCore(from: string, to: string): boolean {
  const branch = (version: string) => /^(\d+)\.(\d+)/.exec(version)?.slice(1, 3).join('.')
  const installed = branch(from)
  return !!installed && installed === branch(to)
}

/** What a run updates on a site: the updates its snapshot offers that the schedule covers, without the ignored ones, in install order. */
export function scheduledUpdates(snapshot: Snapshot, ignores: readonly Ignore[], what: ScheduleWhat): Update[] {
  return markUpdates(snapshot, ignores)
    .filter(update => !update.ignored && (update.kind === 'plugin' ? what.plugins : update.kind === 'theme' ? what.themes
      : update.kind === 'core' && what.core && isMinorCore(update.from, update.to)))
    .map(({ ignored: _ignored, ...update }) => update)
}

/** A schedule's input, or null when it is not one: a name, one site or one tag, a weekday, an hour, a known time zone, and something to update. */
export function parseScheduleInput(value: unknown): ScheduleInput | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Record<string, unknown>
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const site = body.site ?? null
  const tag = body.tag ?? null
  const tags = typeof tag === 'string' ? parseTags([tag]) : null
  const flag = (key: string, fallback?: boolean) => typeof body[key] === 'boolean' ? body[key] as boolean : fallback
  const [plugins, themes, core, enabled] = [flag('plugins'), flag('themes'), flag('core'), flag('enabled', true)]
  if (!name || name.length > SCHEDULE_LIMITS.name || (site === null) === (tag === null)
    || (site !== null && !(Number.isSafeInteger(site) && (site as number) > 0)) || (tag !== null && tags?.length !== 1)
    || !Number.isInteger(body.weekday) || (body.weekday as number) < 0 || (body.weekday as number) > 6
    || !Number.isInteger(body.hour) || (body.hour as number) < 0 || (body.hour as number) > 23
    || typeof body.time_zone !== 'string' || body.time_zone.length > SCHEDULE_LIMITS.zone || !isTimeZone(body.time_zone)
    || plugins === undefined || themes === undefined || core === undefined || enabled === undefined || !(plugins || themes || core)) return null
  return { name, site: site as number | null, tag: tags?.[0] ?? null, weekday: body.weekday as number, hour: body.hour as number, time_zone: body.time_zone, plugins, themes, core, enabled }
}

// Plugins and themes (SPEC section 10): what a site's last snapshot allows, shared by the page (which hides what does not
// apply), the dashboard (which refuses it before queueing a job), and the connector (which refuses it again).

export type ManageOp = 'install' | 'activate' | 'deactivate' | 'delete' | 'rollback'
export type ManageKind = 'plugin' | 'theme'
/** One action on a component the site has, named by its `file` in the snapshot (a theme cannot be deactivated, only another activated). */
export type ComponentItem = { op: 'activate' | 'deactivate' | 'delete'; kind: ManageKind; file: string }
/** Installs what wordpress.org hosts under `slug`, and activates it when `activate`. `name` only labels the log entry. */
export type InstallItem = { op: 'install'; kind: ManageKind; slug: string; activate: boolean; name: string }
/**
 * Puts the component's recorded previous `version` back from wordpress.org (files only). `from` is the version it replaces,
 * set by the dashboard when it queues the job (never read from a request): it tells afterwards whether the version moved.
 */
export type RollbackItem = { op: 'rollback'; kind: ManageKind; file: string; version: string; from?: string }
export type ManageItem = ComponentItem | InstallItem | RollbackItem

/** What wordpress.org calls a plugin or theme: lowercase letters and digits, joined by hyphens (older ones also underscores). */
export const WPORG_SLUG = /^[a-z0-9][a-z0-9_-]{0,99}$/
/** A release's version as wordpress.org lists it (`trunk`, its development version, is not one). */
export const isReleaseVersion = (version: string) => /^[0-9A-Za-z][0-9A-Za-z._+-]{0,59}$/.test(version) && version.toLowerCase() !== 'trunk'

/** The first connector that answers `manage`, and the maintenance, cleanup, and users commands: all of them are new in 0.3.0. */
export const MANAGE_MIN = '0.3.0'
export const manageSupported = (snapshot: Pick<Snapshot, 'connector'>) => compareVersions(snapshot.connector, MANAGE_MIN) >= 0
/** The first connector that answers the post commands (SPEC section 14) and a login that lands on a post's editor. */
export const POSTS_MIN = '0.5.0'
export const postsSupported = (snapshot: Pick<Snapshot, 'connector'>) => compareVersions(snapshot.connector, POSTS_MIN) >= 0
/** The first connector that takes an article (SPEC section 15). */
export const ARTICLES_MIN = '0.6.0'

export function parseManageItem(value: unknown): ManageItem | null {
  if (!value || typeof value !== 'object') return null
  const { op, kind, file, slug, activate, name, version } = value as Record<string, unknown>
  if (kind !== 'plugin' && kind !== 'theme') return null
  if (op === 'install') {
    if (typeof slug !== 'string' || !WPORG_SLUG.test(slug) || (activate !== undefined && typeof activate !== 'boolean')) return null
    return { op, kind, slug, activate: activate === true, name: short(name, SITE_LIMITS.component)?.trim() || slug }
  }
  if (op !== 'activate' && op !== 'deactivate' && op !== 'delete' && op !== 'rollback') return null
  if (typeof file !== 'string' || !file || file.length > 300 || (kind === 'theme' && op === 'deactivate')) return null
  if (op === 'rollback') return typeof version === 'string' && isReleaseVersion(version) ? { op, kind, file, version } : null
  return { op, kind, file }
}

/** An action's entry in the activity log. */
export function manageAction({ op, kind }: Pick<ManageItem, 'op' | 'kind'>): ActivityAction {
  const plugin = kind === 'plugin'
  switch (op) {
    case 'install': return plugin ? 'Pasang plugin' : 'Pasang tema'
    case 'activate': return plugin ? 'Aktifkan plugin' : 'Aktifkan tema'
    case 'deactivate': return 'Nonaktifkan plugin'
    case 'delete': return plugin ? 'Hapus plugin' : 'Hapus tema'
    case 'rollback': return plugin ? 'Kembalikan versi plugin' : 'Kembalikan versi tema'
  }
}
/** The activity actions that are manage actions: the site page tells their outcome when the entry appears. */
export const MANAGE_ACTIVITY: readonly string[] = [
  'Pasang plugin', 'Pasang tema', 'Aktifkan plugin', 'Nonaktifkan plugin', 'Hapus plugin', 'Aktifkan tema', 'Hapus tema', 'Kembalikan versi plugin', 'Kembalikan versi tema',
] satisfies ActivityAction[]

/** wordpress.org's package unpacks into the folder named after the slug: a plugin of one file, or in a folder of another name, has none to replace. */
const inSlugFolder = (kind: ManageKind, component: Pick<Component, 'file' | 'slug'>) =>
  kind === 'plugin' ? component.file.startsWith(`${component.slug}/`) : component.file === component.slug

/** Why an action cannot be done on what the snapshot shows (as a sentence), or null when it can. */
export function manageRefusal(snapshot: Snapshot, item: ManageItem): string | null {
  if (!manageSupported(snapshot)) return SITE_MESSAGES.manageOld
  const list = item.kind === 'plugin' ? snapshot.plugins : snapshot.themes
  if (item.op === 'install') {
    // What wordpress.org hosts sits in a folder named after its slug, which `state` gives as `slug` (the connector checks the folder).
    if (!snapshot.file_mods) return SITE_MESSAGES.fileMods
    return list.some(c => c.slug === item.slug) ? SITE_MESSAGES.alreadyInstalled : null
  }
  if (item.op === 'rollback') {
    // Only what the dashboard recorded can be put back, and only from wordpress.org, which keeps every release.
    const component = list.find(c => c.file === item.file)
    if (!component) return SITE_MESSAGES.componentGone
    if (component.origin !== 'wporg') return SITE_MESSAGES.rollbackOrigin
    if (!component.previous || component.previous !== item.version || !isReleaseVersion(item.version)) return SITE_MESSAGES.noPrevious
    if (!snapshot.file_mods) return SITE_MESSAGES.fileMods
    return inSlugFolder(item.kind, component) ? null : SITE_MESSAGES.rollbackFolder
  }
  const { op, kind, file } = item
  const component = list.find(c => c.file === file)
  if (!component) return SITE_MESSAGES.componentGone
  const connector = kind === 'plugin' && file === CONNECTOR_FILE
  if (op === 'activate') return component.active ? SITE_MESSAGES.alreadyActive : null
  if (connector) return SITE_MESSAGES.connectorSelf
  if (op === 'deactivate') return component.active ? null : SITE_MESSAGES.alreadyInactive
  if (component.active) return kind === 'plugin' ? SITE_MESSAGES.pluginActive : SITE_MESSAGES.activeTheme
  if (kind === 'theme' && snapshot.themes.some(theme => theme.active && theme.parent === file)) return SITE_MESSAGES.parentTheme
  return snapshot.file_mods ? null : SITE_MESSAGES.fileMods
}

/** Whether a snapshot shows an action done. Decides one that ended `unknown`, as `updateApplied` does for updates. */
export function manageApplied(snapshot: Snapshot, item: ManageItem): boolean {
  const list = item.kind === 'plugin' ? snapshot.plugins : snapshot.themes
  // An install counts once the component is there, active or not: an activation that failed after it is told on its own.
  if (item.op === 'install') return list.some(c => c.slug === item.slug)
  const component = list.find(c => c.file === item.file)
  // A version put back counts once the installed version is not the one it replaced (or is the one asked for, when that was not noted).
  if (item.op === 'rollback') return !!component && (item.from === undefined ? component.version === item.version : component.version !== item.from)
  return item.op === 'delete' ? !component : !!component && component.active === (item.op === 'activate')
}

/** A plugin or theme of wordpress.org's directory, as the search lists it. `rating` is 0 to 100; `installs` is for plugins only. */
export type WporgResult = { slug: string; name: string; version: string; author: string; description: string; installs: number | null; rating: number | null }
/** The directory search: the longest query (empty lists the popular ones), and how many it lists. */
export const WPORG_SEARCH = { query: 60, results: 12 } as const

/** What `POST /api/sites/sync` did: jobs queued (or already waiting), and sites skipped. */
export type SyncResult = { queued: number; paused: number; unenrolled: number }

export type ActivityEntry = { id: number; at: string; actor_name: string; action: string; target: string; result: string; detail: string }

/** Every action the activity log records (SPEC section 8), in the order the Aktivitas filter lists them. */
export const ACTIVITY_ACTIONS = [
  'Tambah situs', 'Hubungkan', 'Hubungkan ulang', 'Periksa koneksi', 'Sinkronkan', 'Jeda', 'Lanjutkan', 'Ubah pengguna login', 'Login WP Admin',
  'Mulai pembaruan', 'Perbarui plugin', 'Perbarui tema', 'Perbarui terjemahan', 'Perbarui WordPress', 'Perbarui connector',
  'Pasang plugin', 'Pasang tema', 'Aktifkan plugin', 'Nonaktifkan plugin', 'Hapus plugin', 'Aktifkan tema', 'Hapus tema',
  'Kembalikan versi plugin', 'Kembalikan versi tema', 'Abaikan pembaruan', 'Batal abaikan pembaruan',
  'Tambah jadwal', 'Ubah jadwal', 'Hapus jadwal', 'Jalankan jadwal', 'Lewati jadwal',
  'Tambah klien', 'Ubah klien', 'Hapus klien', 'Ubah klien situs', 'Buat laporan', 'Kirim laporan', 'Cabut link laporan', 'Hapus laporan',
  'Nyalakan mode pemeliharaan', 'Matikan mode pemeliharaan', 'Bersihkan situs', 'Tambah pengguna WP', 'Ubah peran pengguna WP', 'Hapus pengguna WP',
  'Ubah pos', 'Jadwalkan pos', 'Pindahkan pos ke sampah', 'Kembalikan pos', 'Hapus pos permanen', 'Hapus situs',
  'Kirim tulisan', 'Hapus tulisan',
  'Backup situs', 'Hapus backup', 'Ubah jadwal backup', 'Pulihkan situs',
] as const
export type ActivityAction = typeof ACTIVITY_ACTIONS[number]

/** An entry on the Aktivitas page: with its site, which may have been removed since (TC-18). */
export type ActivityRecord = ActivityEntry & { site_id: number | null; site_name: string; site_exists: boolean }
/** One page of the Aktivitas list, newest first; `next` is the `before` of the following page. */
export type ActivityPage = { entries: ActivityRecord[]; next: number | null }
export const ACTIVITY_PAGE = 100

/** The Aktivitas filter: `from` and `to` are ISO instants (the browser turns a local date into them). */
export type ActivityFilter = { site: number | null; action: ActivityAction | null; from: string | null; to: string | null; before: number | null }

/** A UTC instant written as `toISOString` writes it (milliseconds optional), and a real date: 2026-02-30 is refused. */
function isoInstant(value: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return null
  const date = new Date(value)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 19) === value.slice(0, 19) ? value : null
}
const positive = (value: string | null) => value && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : null

/** Reads the Aktivitas filter from query parameters; null when one is malformed. */
export function parseActivityFilter(get: (name: string) => string | null): ActivityFilter | null {
  const raw = { site: get('site') || null, action: get('action') || null, from: get('from') || null, to: get('to') || null, before: get('before') || null }
  const filter: ActivityFilter = {
    site: positive(raw.site), action: ACTIVITY_ACTIONS.find(action => action === raw.action) ?? null,
    from: isoInstant(raw.from), to: isoInstant(raw.to), before: positive(raw.before),
  }
  return (Object.keys(raw) as (keyof typeof raw)[]).every(key => !raw[key] || filter[key] !== null) ? filter : null
}

/** How long finished jobs and activity entries are kept (SPEC section 3). */
export const RETENTION_DAYS = { jobs: 30, activity: 365 } as const

/** The site list's search and filters (SPEC section 5). */
/** `client`: '' for every site, 'none' for sites without a client, else a client's id. */
export type SiteFilter = { q: string; status: SiteStatus | ''; tag: string; client: string; updates: boolean }

export function filterSites(sites: Site[], filter: SiteFilter): Site[] {
  const q = filter.q.trim().toLowerCase()
  const tag = filter.tag.toLowerCase()
  return sites.filter(site => (!q || site.name.toLowerCase().includes(q) || (site.url ?? '').toLowerCase().includes(q))
    && (!filter.status || site.status === filter.status)
    && (!tag || site.tags.some(t => t.toLowerCase() === tag))
    && (!filter.client || (filter.client === 'none' ? site.client_id === null : String(site.client_id) === filter.client))
    && (!filter.updates || !!site.updates))
}

// Perawatan and Pengguna (SPEC section 10): what the connector's `maintenance`, `cleanup`, and WordPress user commands take and
// answer (wordpress/jagawp-connector/includes/{maintenance,cleanup,users}.php). The Worker checks both what it sends and what a
// site answers: a site is outside the trust boundary.

/** Characters, as PHP's `mb_strlen` counts them. */
const chars = (text: string) => [...text].length

export const MAINTENANCE_LIMITS = { title: 100, message: 500 } as const
/** What a visitor sees until someone writes other words; the connector has the same ones. */
export const MAINTENANCE_DEFAULTS = { title: 'Sedang dalam pemeliharaan', message: 'Situs sedang dalam pemeliharaan. Silakan kembali beberapa saat lagi.' } as const
/** The switch of maintenance mode with the words visitors see. The words are kept while it is off. */
export type Maintenance = { on: boolean; title: string; message: string }

/** A switch as a request asks for it and as the connector answers it: yes or no, and a title and message within the limits. */
export function parseMaintenance(value: unknown): Maintenance | null {
  if (!value || typeof value !== 'object') return null
  const { on, title, message } = value as Record<string, unknown>
  if (typeof on !== 'boolean' || typeof title !== 'string' || typeof message !== 'string') return null
  const heading = title.trim(), body = message.trim()
  return heading && chars(heading) <= MAINTENANCE_LIMITS.title && body && chars(body) <= MAINTENANCE_LIMITS.message ? { on, title: heading, message: body } : null
}

/** The switch as a snapshot says it. A connector that does not say, and a snapshot stored before maintenance mode existed, mean off with the default words. */
export const readMaintenance = (value: unknown): Maintenance => parseMaintenance(value) ?? { on: false, ...MAINTENANCE_DEFAULTS }

/** The most revisions of each post a cleanup may keep. */
export const CLEANUP_KEEP_MAX = 1000
/** What a cleanup looks at: the revisions beyond the newest `revisions` of each post (null leaves them alone), expired transients, spam comments. */
export type CleanupInput = { revisions: number | null; transients: boolean; spam: boolean }
export type CleanupCounts = { revisions: number; transients: number; spam: number }
/** What a count or a run answers. `complete` is false when a run stopped at its time budget: running it again goes on. */
export type CleanupResult = CleanupCounts & { complete: boolean }

export function parseCleanupInput(value: unknown): CleanupInput | null {
  if (!value || typeof value !== 'object') return null
  const { revisions, transients, spam } = value as Record<string, unknown>
  if (typeof transients !== 'boolean' || typeof spam !== 'boolean') return null
  if (revisions !== null && (!Number.isInteger(revisions) || (revisions as number) < 0 || (revisions as number) > CLEANUP_KEEP_MAX)) return null
  return revisions === null && !transients && !spam ? null : { revisions: revisions as number | null, transients, spam }
}

/** The same from a query string (`revisions=5&transients=1&spam=1`): a count is a GET. */
export function parseCleanupQuery(get: (name: string) => string | null): CleanupInput | null {
  const keep = get('revisions')
  if (keep && !/^\d{1,4}$/.test(keep)) return null
  return parseCleanupInput({ revisions: keep ? Number(keep) : null, transients: get('transients') === '1', spam: get('spam') === '1' })
}

/** A connector's count or run: three numbers and whether it is done. */
export function parseCleanupResult(value: unknown): CleanupResult | null {
  if (!value || typeof value !== 'object') return null
  const { revisions, transients, spam, complete } = value as Record<string, unknown>
  const count = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0 ? n as number : null
  const [r, t, s] = [count(revisions), count(transients), count(spam)]
  return r === null || t === null || s === null || typeof complete !== 'boolean' ? null : { revisions: r, transients: t, spam: s, complete }
}

/** The numbers of the kinds that were asked for, as a sentence part: "12 revisi, 3 transient, 5 komentar spam". */
export function cleanupText(counts: CleanupCounts, input: CleanupInput): string {
  return [input.revisions !== null && `${counts.revisions} revisi`, input.transients && `${counts.transients} transient`, input.spam && `${counts.spam} komentar spam`]
    .filter(Boolean).join(', ')
}

export const USERS_PER_PAGE = 20
/** A WordPress user as the site's connector lists them. `posts` counts what they wrote, in the kinds WordPress's admin lists. */
export type WpUser = { id: number; login: string; name: string; email: string; roles: string[]; registered: string | null; posts: number }
export type WpRole = { key: string; name: string }
export type WpUsers = { users: WpUser[]; total: number; roles: WpRole[] }
export type UsersQuery = { search: string; role: string; page: number; per_page: number }

/** The list's query string: all optional, within what the connector accepts. */
export function parseUsersQuery(get: (name: string) => string | null): UsersQuery | null {
  const search = (get('search') ?? '').trim(), role = get('role') ?? '', page = get('page') ?? '1', perPage = get('per_page') ?? String(USERS_PER_PAGE)
  if (chars(search) > 60 || !/^[A-Za-z0-9_-]{0,60}$/.test(role) || !/^[1-9]\d{0,4}$/.test(page) || !/^[1-9]\d{0,2}$/.test(perPage) || Number(perPage) > 100) return null
  return { search, role, page: Number(page), per_page: Number(perPage) }
}

function parseWpUser(value: unknown): WpUser | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const login = short(v.login, 60), name = short(v.name, 250), email = short(v.email, 100)
  const registered = v.registered === null ? null : short(v.registered, 30)
  if (!Number.isSafeInteger(v.id) || (v.id as number) < 1 || !login || name === null || email === null || (registered === null && v.registered !== null)) return null
  if (!Array.isArray(v.roles) || v.roles.length > 20 || v.roles.some(role => !short(role, 60)) || !Number.isSafeInteger(v.posts) || (v.posts as number) < 0) return null
  return { id: v.id as number, login, name, email, roles: v.roles as string[], registered, posts: v.posts as number }
}

/** A page of users as the connector answers it; null when anything is malformed. */
export function parseWpUsers(value: unknown): WpUsers | null {
  if (!value || typeof value !== 'object') return null
  const { users, total, roles } = value as Record<string, unknown>
  if (!Array.isArray(users) || users.length > 100 || !Array.isArray(roles) || roles.length > 200 || !Number.isSafeInteger(total) || (total as number) < 0) return null
  const list = users.map(parseWpUser)
  const kinds = roles.map((role): WpRole | null => {
    const key = short((role as Record<string, unknown> | null)?.key, 60), name = short((role as Record<string, unknown> | null)?.name, 100)
    return key && name !== null ? { key, name: name || key } : null
  })
  return list.includes(null) || kinds.includes(null) ? null : { users: list as WpUser[], total: total as number, roles: kinds as WpRole[] }
}

/** A user to add: a login and an email (WordPress checks them), and the key of one of the site's roles. */
export type NewUser = { login: string; email: string; role: string }
const ROLE_KEY = /^[A-Za-z0-9_-]{1,60}$/

export function parseNewUser(value: unknown): NewUser | null {
  if (!value || typeof value !== 'object') return null
  const { login, email, role } = value as Record<string, unknown>
  const name = typeof login === 'string' ? login.trim() : '', address = typeof email === 'string' ? email.trim() : ''
  return name && chars(name) <= 60 && address && chars(address) <= 100 && typeof role === 'string' && ROLE_KEY.test(role) ? { login: name, email: address, role } : null
}

/** The role in a request to change one. */
export function parseRoleInput(value: unknown): string | null {
  const role = value && typeof value === 'object' ? (value as Record<string, unknown>).role : null
  return typeof role === 'string' && ROLE_KEY.test(role) ? role : null
}

/** What the dashboard tells the page after adding, changing, or deleting a user: who, and whether WordPress sent the new user's email. */
export type UserChange = { id: number; login: string; mailed: boolean; reassigned_to: string | null }

/** A connector's answer to a change of users: who, whether the new user's email was sent, who took the posts, and the administrators now. */
export function parseUserChange(value: unknown): (UserChange & { admins: string[] | null }) | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  const login = short(v.login, 60)
  if (!Number.isSafeInteger(v.id) || (v.id as number) < 1 || !login) return null
  return { id: v.id as number, login, mailed: v.mailed === true, reassigned_to: short(v.reassigned_to, 60) || null, admins: parseAdmins(v.admins) }
}
