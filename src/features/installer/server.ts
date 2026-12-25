import { getSetting } from '@/features/settings/read'
import { SCREENSHOT_LIMITS, type AdminInstallation, type AdminTag, type AppInput, type AppPage, type AppSettings, type Installation, type InstallationRecord, type InstallationsSummary, type PublicTag, type Screenshot, type ScreenshotInput, type TagInput, type TagUpdateInput, type Vault } from './contract'
import { DEFAULT_TAG_ICON, isAppIcon } from './icons'
import { siteInfoOf, type SiteInfo } from './site'

// Runs inside the Db Durable Object. A member's installations are filtered by owner, so one that belongs to someone
// else behaves exactly like a missing one.

const COLUMNS = 'id, account_id, account_name, worker_name, usecase, version, host, custom_domain, created_at, updated_at'

/**
 * Records an install or an upgrade. One record per Worker (account and name): an existing one is updated and moves to
 * `userId`, since whoever holds a token for the account is the one who manages the app now.
 */
export function recordInstallation(sql: SqlStorage, userId: number, record: InstallationRecord): Installation {
  return sql.exec<Installation>(`INSERT INTO installer_installations (user_id, account_id, account_name, worker_name, usecase, version, host)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (account_id, worker_name) DO UPDATE SET user_id = excluded.user_id, account_name = excluded.account_name,
      usecase = excluded.usecase, version = excluded.version, host = excluded.host, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    RETURNING ${COLUMNS}`,
  userId, record.accountId, record.accountName, record.workerName, record.usecase, record.version, record.host).one()
}

export function listInstallations(sql: SqlStorage, userId: number): Installation[] {
  return sql.exec<Installation>(`SELECT ${COLUMNS} FROM installer_installations WHERE user_id = ? ORDER BY updated_at DESC, id DESC`, userId).toArray()
}

/** Keeps the displayed hostname while it is still attached, otherwise uses the first verified hostname. */
export function setCustomDomain(sql: SqlStorage, userId: number, accountId: string, workerName: string, domains: string[]): Pick<Installation, 'custom_domain'> | null {
  const row = sql.exec<Pick<Installation, 'id' | 'custom_domain'>>('SELECT id, custom_domain FROM installer_installations WHERE user_id = ? AND account_id = ? AND worker_name = ?', userId, accountId, workerName).toArray()[0]
  if (!row) return null
  const custom_domain = row.custom_domain && domains.includes(row.custom_domain) ? row.custom_domain : domains[0] ?? null
  if (custom_domain !== row.custom_domain) sql.exec('UPDATE installer_installations SET custom_domain = ? WHERE id = ?', custom_domain, row.id)
  return { custom_domain }
}

/** Removes the record only; the app keeps running in the member's account. */
export function forgetInstallation(sql: SqlStorage, userId: number, id: number): boolean {
  return sql.exec('DELETE FROM installer_installations WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length !== 0
}

// Releases and tags as an admin manages them: one installer_apps row per usecase an admin has saved, release notes
// per version, and admin-managed tags with `pinned` ("Tampilkan sebagai filter"). Usecases and versions themselves
// come from the RELEASES bucket (releases.ts).
//
// Read-mostly catalog tables are cached per Durable Object instance in `WeakMap<SqlStorage, ...>` so fresh test DBs
// never leak and repeated public visits cost 0 SQLite rows. Every write invalidates the cache synchronously.

type CatalogCache = {
  apps?: AppSettings[]
  tags?: AdminTag[]
  notes?: Record<string, Record<string, string>>
}
const catalogCache = new WeakMap<SqlStorage, CatalogCache>()
const cacheOf = (sql: SqlStorage): CatalogCache => {
  let entry = catalogCache.get(sql)
  if (!entry) catalogCache.set(sql, entry = {})
  return entry
}
const invalidateCatalog = (sql: SqlStorage) => { catalogCache.delete(sql) }

type PageRow = Pick<AppPage, 'summary' | 'tagline' | 'demo_url' | 'data_sent_version'> & { audience: string; features: string; data_sent: string }
type AppRow = Omit<AppSettings, 'visible' | 'featured' | 'follow_latest' | 'tags' | 'page' | 'screenshots'> & PageRow & { visible: number; featured: number; follow_latest: number }
const APP_COLUMNS = 'usecase, visible, offered_version, follow_latest, title, description, sort, featured, icon, screenshot_key, summary, tagline, audience, features, demo_url, data_sent, data_sent_version, updated_at'
const toApp = ({ summary, tagline, audience, features, demo_url, data_sent, data_sent_version, ...row }: AppRow, tags: string[], screenshots: Screenshot[]): AppSettings => ({
  ...row, visible: row.visible === 1, featured: row.featured === 1, follow_latest: row.follow_latest === 1, tags, screenshots,
  page: { summary, tagline, audience: JSON.parse(audience), features: JSON.parse(features), demo_url, data_sent: JSON.parse(data_sent), data_sent_version },
})
const SCREENSHOT_COLUMNS = 'id, key, caption, kind, sort'

type TagRow = Omit<AdminTag, 'pinned' | 'technical' | 'icon'> & { icon: string; pinned: number; technical: number }
const TAG_COLUMNS = 'slug, name, icon, sort, pinned, technical, created_at, updated_at'
const toTag = (row: Omit<TagRow, 'appCount'>): Omit<AdminTag, 'appCount'> => ({
  ...row,
  icon: isAppIcon(row.icon) ? row.icon : DEFAULT_TAG_ICON,
  pinned: row.pinned === 1,
  technical: row.technical === 1,
})

/** Every saved app, including hidden ones, with its attached tag slugs and its page's pictures. */
export function listApps(sql: SqlStorage): AppSettings[] {
  const cache = cacheOf(sql)
  if (cache.apps) return cache.apps
  const tagsByApp = new Map<string, string[]>()
  for (const row of sql.exec<{ usecase: string; tag_slug: string }>('SELECT usecase, tag_slug FROM installer_app_tags ORDER BY sort ASC, tag_slug ASC').toArray()) {
    const list = tagsByApp.get(row.usecase)
    if (list) list.push(row.tag_slug)
    else tagsByApp.set(row.usecase, [row.tag_slug])
  }
  const shots = Map.groupBy(sql.exec<Screenshot & { usecase: string }>(`SELECT usecase, ${SCREENSHOT_COLUMNS} FROM installer_screenshots ORDER BY sort, id`).toArray(), row => row.usecase)
  return cache.apps = sql.exec<AppRow>(`SELECT ${APP_COLUMNS} FROM installer_apps`).toArray()
    .map(row => toApp(row, tagsByApp.get(row.usecase) ?? [], (shots.get(row.usecase) ?? []).map(({ usecase: _, ...shot }) => shot)))
}

export function getApp(sql: SqlStorage, usecase: string): AppSettings | null {
  return listApps(sql).find(app => app.usecase === usecase) ?? null
}

/** Creates or updates the admin's choices for `usecase` and replaces its tag list. The route validated the version selection. */
export function saveApp(sql: SqlStorage, usecase: string, input: AppInput): { app: AppSettings } | { error: string } {
  if (input.tags.length) {
    const existing = new Set(sql.exec<{ slug: string }>('SELECT slug FROM installer_tags').toArray().map(row => row.slug))
    const missing = input.tags.find(slug => !existing.has(slug))
    if (missing) return { error: `Tag "${missing}" tidak ditemukan.` }
  }
  sql.exec(`INSERT INTO installer_apps (usecase, visible, offered_version, follow_latest, title, description, sort, featured, icon)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (usecase) DO UPDATE SET visible = excluded.visible, offered_version = excluded.offered_version, follow_latest = excluded.follow_latest,
      title = excluded.title, description = excluded.description, sort = excluded.sort, featured = excluded.featured, icon = excluded.icon,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  usecase, Number(input.visible), input.offered_version, Number(input.follow_latest), input.title, input.description, input.sort, Number(input.featured), input.icon)
  if (input.page) {
    const { summary, tagline, audience, features, demo_url, data_sent, data_sent_version } = input.page
    sql.exec(`UPDATE installer_apps SET summary = ?, tagline = ?, audience = ?, features = ?, demo_url = ?, data_sent = ?, data_sent_version = ? WHERE usecase = ?`,
      summary, tagline, JSON.stringify(audience), JSON.stringify(features), demo_url, JSON.stringify(data_sent), data_sent_version, usecase)
  }
  sql.exec('DELETE FROM installer_app_tags WHERE usecase = ?', usecase)
  for (let i = 0; i < input.tags.length; i++) {
    sql.exec('INSERT INTO installer_app_tags (usecase, tag_slug, sort) VALUES (?, ?, ?)', usecase, input.tags[i]!, i)
  }
  invalidateCatalog(sql)
  return { app: getApp(sql, usecase)! }
}

/**
 * Points `usecase` at a new screenshot (or none), saving a hidden row first when the app has none. Returns the key it
 * replaced, for the route to delete from the bucket.
 */
export function setScreenshot(sql: SqlStorage, usecase: string, key: string | null): string | null {
  const old = sql.exec<{ screenshot_key: string | null }>('SELECT screenshot_key FROM installer_apps WHERE usecase = ?', usecase).toArray()[0]?.screenshot_key ?? null
  sql.exec(`INSERT INTO installer_apps (usecase, screenshot_key) VALUES (?, ?)
    ON CONFLICT (usecase) DO UPDATE SET screenshot_key = excluded.screenshot_key, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, usecase, key)
  invalidateCatalog(sql)
  return old
}

/** Adds a picture to the app's page, after the ones it has; saves a hidden row first when the app has none. */
export function addScreenshot(sql: SqlStorage, usecase: string, key: string, input: Omit<ScreenshotInput, 'sort'>): { screenshot: Screenshot } | { error: string } {
  const { count, last } = sql.exec<{ count: number; last: number | null }>('SELECT COUNT(*) AS count, MAX(sort) AS last FROM installer_screenshots WHERE usecase = ?', usecase).one()
  if (count >= SCREENSHOT_LIMITS.perApp) return { error: `Maksimal ${SCREENSHOT_LIMITS.perApp} tangkapan layar per aplikasi.` }
  sql.exec('INSERT OR IGNORE INTO installer_apps (usecase) VALUES (?)', usecase)
  const screenshot = sql.exec<Screenshot>(`INSERT INTO installer_screenshots (usecase, key, caption, kind, sort) VALUES (?, ?, ?, ?, ?) RETURNING ${SCREENSHOT_COLUMNS}`,
    usecase, key, input.caption, input.kind, last === null ? 0 : last + 1).one()
  invalidateCatalog(sql)
  return { screenshot }
}

export function updateScreenshot(sql: SqlStorage, usecase: string, id: number, input: ScreenshotInput): Screenshot | null {
  const row = sql.exec<Screenshot>(`UPDATE installer_screenshots SET caption = ?, kind = ?, sort = ? WHERE id = ? AND usecase = ? RETURNING ${SCREENSHOT_COLUMNS}`,
    input.caption, input.kind, input.sort, id, usecase).toArray()[0]
  if (row) invalidateCatalog(sql)
  return row ?? null
}

/** Returns the key it had, for the route to delete from the bucket, or null when there is no such picture. */
export function deleteScreenshot(sql: SqlStorage, usecase: string, id: number): string | null {
  const row = sql.exec<{ key: string }>('DELETE FROM installer_screenshots WHERE id = ? AND usecase = ? RETURNING key', id, usecase).toArray()[0]
  if (row) invalidateCatalog(sql)
  return row?.key ?? null
}

/** What the public pages may say about help, contact, and the legal pages. One indexed read per setting. */
export function siteInfo(sql: SqlStorage): SiteInfo {
  return siteInfoOf({
    whatsappOn: getSetting(sql, 'installer.whatsappOn'),
    whatsappNumber: getSetting(sql, 'installer.whatsappNumber'),
    whatsappMessage: getSetting(sql, 'installer.whatsappMessage'),
    whatsappHours: getSetting(sql, 'installer.whatsappHours'),
    whatsappRetentionDays: getSetting(sql, 'installer.whatsappRetentionDays'),
    ownerName: getSetting(sql, 'installer.ownerName'),
    ownerCity: getSetting(sql, 'installer.ownerCity'),
    contactEmail: getSetting(sql, 'installer.contactEmail'),
    aboutStory: getSetting(sql, 'installer.aboutStory'),
    privacyOn: getSetting(sql, 'installer.privacyOn'),
    termsOn: getSetting(sql, 'installer.termsOn'),
    backupRetentionDays: getSetting(sql, 'installer.backupRetentionDays'),
    licenseName: getSetting(sql, 'installer.licenseName'),
    licenseUrl: getSetting(sql, 'installer.licenseUrl'),
    sourceUrl: getSetting(sql, 'installer.sourceUrl'),
  })
}

/** Release notes by usecase, then version. */
export function allNotes(sql: SqlStorage): Record<string, Record<string, string>> {
  const cache = cacheOf(sql)
  if (cache.notes) return cache.notes
  const notes: Record<string, Record<string, string>> = {}
  for (const row of sql.exec<{ usecase: string; version: string; notes: string }>('SELECT usecase, version, notes FROM installer_release_notes').toArray()) {
    (notes[row.usecase] ??= {})[row.version] = row.notes
  }
  return cache.notes = notes
}

/** The notes of a visible app, by version, those of versions not offered yet included: the page leaves them out. */
export function publicNotes(sql: SqlStorage, usecase: string): Record<string, string> {
  return getApp(sql, usecase)?.visible ? allNotes(sql)[usecase] ?? {} : {}
}

/** Sets the notes of one version; empty notes remove them. */
export function saveNotes(sql: SqlStorage, usecase: string, version: string, notes: string) {
  if (!notes) sql.exec('DELETE FROM installer_release_notes WHERE usecase = ? AND version = ?', usecase, version)
  else sql.exec(`INSERT INTO installer_release_notes (usecase, version, notes) VALUES (?, ?, ?)
    ON CONFLICT (usecase, version) DO UPDATE SET notes = excluded.notes, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, usecase, version, notes)
  invalidateCatalog(sql)
}

/** Every tag ordered by sort, then name, with how many apps use it. */
export function listTags(sql: SqlStorage): AdminTag[] {
  const cache = cacheOf(sql)
  if (cache.tags) return cache.tags
  return cache.tags = sql.exec<TagRow>(`SELECT t.slug, t.name, t.icon, t.sort, t.pinned, t.technical, t.created_at, t.updated_at, COUNT(a.usecase) AS appCount
    FROM installer_tags t
    LEFT JOIN installer_app_tags a ON a.tag_slug = t.slug
    GROUP BY t.slug
    ORDER BY t.sort ASC, t.name COLLATE NOCASE ASC, t.slug ASC`).toArray().map(row => ({ ...toTag(row), appCount: row.appCount }))
}

export function createTag(sql: SqlStorage, input: TagInput): { tag: AdminTag } | { error: string; status: 409 } {
  const exists = sql.exec('SELECT slug FROM installer_tags WHERE slug = ?', input.slug).toArray()[0]
  if (exists) return { error: 'Tag dengan kode ini sudah ada.', status: 409 }
  const row = sql.exec<Omit<TagRow, 'appCount'>>(`INSERT INTO installer_tags (slug, name, icon, sort, pinned, technical)
    VALUES (?, ?, ?, ?, ?, ?)
    RETURNING ${TAG_COLUMNS}`,
  input.slug, input.name, input.icon, input.sort, Number(input.pinned), Number(input.technical)).one()
  invalidateCatalog(sql)
  return { tag: { ...toTag(row), appCount: 0 } }
}

export function updateTag(sql: SqlStorage, slug: string, input: TagUpdateInput): AdminTag | null {
  const row = sql.exec<Omit<TagRow, 'appCount'>>(`UPDATE installer_tags
    SET name = ?, icon = ?, sort = ?, pinned = ?, technical = COALESCE(?, technical), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE slug = ?
    RETURNING ${TAG_COLUMNS}`,
  input.name, input.icon, input.sort, Number(input.pinned), input.technical === undefined ? null : Number(input.technical), slug).toArray()[0]
  if (!row) return null
  invalidateCatalog(sql)
  const appCount = sql.exec<{ count: number }>('SELECT COUNT(*) AS count FROM installer_app_tags WHERE tag_slug = ?', slug).one().count
  return { ...toTag(row), appCount }
}

export function deleteTag(sql: SqlStorage, slug: string): boolean {
  const deleted = sql.exec('DELETE FROM installer_tags WHERE slug = ? RETURNING slug', slug).toArray().length !== 0
  if (deleted) invalidateCatalog(sql)
  return deleted
}

/** Combined read for public catalog and landing page: cached in DO memory, one RPC round-trip. */
export function catalogState(sql: SqlStorage, includeNotes: boolean): { apps: AppSettings[]; tags: PublicTag[]; notes?: Record<string, Record<string, string>> } {
  const apps = listApps(sql)
  const tags: PublicTag[] = listTags(sql).map(({ slug, name, icon, sort, pinned, technical }) => ({ slug, name, icon, sort, pinned, technical }))
  return includeNotes ? { apps, tags, notes: allNotes(sql) } : { apps, tags }
}

/** What the public pages may know: visible apps only, so a hidden one's page data never leaves the database object. */
export function publicState(sql: SqlStorage): { apps: AppSettings[]; tags: PublicTag[]; info: SiteInfo } {
  const { apps, tags } = catalogState(sql, false)
  return { apps: apps.filter(app => app.visible), tags, info: siteInfo(sql) }
}

/** Every member's installations for the admin, newest first, with how many run each usecase and version. */
export function allInstallations(sql: SqlStorage, limit: number): { installations: AdminInstallation[]; summary: InstallationsSummary } {
  const installations = sql.exec<AdminInstallation>(`SELECT ${COLUMNS.split(', ').map(column => `i.${column}`).join(', ')}, users.username
    FROM installer_installations i JOIN users ON users.id = i.user_id ORDER BY i.updated_at DESC, i.id DESC LIMIT ?`, limit).toArray()
  const summary = sql.exec<InstallationsSummary[number]>(`SELECT usecase, version, COUNT(*) AS count FROM installer_installations
    GROUP BY usecase, version ORDER BY usecase, version`).toArray()
  return { installations, summary }
}

/** The member's token vault, or null. */
export function getVault(sql: SqlStorage, userId: number): Vault | null {
  return sql.exec<Vault>('SELECT salt, iterations, data, version FROM installer_vaults WHERE user_id = ?', userId).toArray()[0] ?? null
}

/**
 * Replaces the member's vault when `input.version` is the one stored (0 when there is none); otherwise returns
 * `conflict` with what is stored, for the page to merge and write again.
 */
export function putVault(sql: SqlStorage, userId: number, input: Vault): { vault: Vault } | { conflict: Vault | null } {
  const current = getVault(sql, userId)
  if ((current?.version ?? 0) !== input.version) return { conflict: current }
  const vault = { salt: input.salt, iterations: input.iterations, data: input.data, version: input.version + 1 }
  sql.exec(`INSERT INTO installer_vaults (user_id, salt, iterations, data, version) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET salt = excluded.salt, iterations = excluded.iterations, data = excluded.data,
      version = excluded.version, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, userId, vault.salt, vault.iterations, vault.data, vault.version)
  return { vault }
}

/** Removes the member's vault (a forgotten passphrase). */
export function deleteVault(sql: SqlStorage, userId: number): boolean {
  return sql.exec('DELETE FROM installer_vaults WHERE user_id = ? RETURNING user_id', userId).toArray().length !== 0
}
