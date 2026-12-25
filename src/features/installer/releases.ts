// The releases, read from the RELEASES bucket that .github/workflows/release.yml fills:
// <usecase>/<version>/<usecase>-<version>.json (release.json), .zip, and .zip.sha256. What members see is decided by an
// admin (installer_apps): a usecase is listed once it is visible and has an offered version. Screenshots live in the
// same bucket under _media/, which no release name can match.
import { compareVersions, screenshotUrl, type AdminApp, type AppInput, type AppSettings, type Catalog, type Offer, type OfferDetail, type PublicTag, type Release, type ReleaseChange } from './contract'
import { DEFAULT_ICON } from './icons'
import type { database } from '@/server/db'

const RELEASE_JSON = /^([a-z0-9][a-z0-9-]*)\/(\d+\.\d+\.\d+)\/\1-\2\.json$/

export const zipKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.zip`
export const releaseKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.json`

type VersionDate = Omit<ReleaseChange, 'notes'>

/**
 * Every version of each usecase that has a release.json, newest first, with the day that file arrived: release.json
 * holds no date. A file uploaded again arrives after a later version's, so its date says nothing and is left out.
 */
export async function versionDates(bucket: R2Bucket, usecase?: string): Promise<Map<string, VersionDate[]>> {
  const versions = new Map<string, VersionDate[]>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: usecase && `${usecase}/`, cursor, limit: 1000 })
    for (const object of page.objects) {
      const match = RELEASE_JSON.exec(object.key)
      if (!match) continue
      const [, usecase, version] = match as unknown as [string, string, string]
      const list = versions.get(usecase)
      const entry = { version, date: object.uploaded.toISOString() }
      if (list) list.push(entry)
      else versions.set(usecase, [entry])
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  for (const list of versions.values()) {
    list.sort((a, b) => compareVersions(b.version, a.version))
    let earliest = '9'
    for (const entry of list) {
      if (entry.date! > earliest) entry.date = null
      else earliest = entry.date!
    }
  }
  return versions
}

const namesOf = (list: VersionDate[] = []) => list.map(entry => entry.version)
export const releaseVersions = async (bucket: R2Bucket, usecase?: string) => new Map([...await versionDates(bucket, usecase)].map(([name, list]) => [name, namesOf(list)]))

/** The versions a member or visitor may read about: none newer than the offered one. */
export const changesUpTo = (offered: string, versions: VersionDate[], notes: Record<string, string>): ReleaseChange[] =>
  versions.filter(({ version }) => compareVersions(version, offered) <= 0).map(entry => ({ ...entry, notes: notes[entry.version] ?? null }))

/** release.json of one version, or null when it is missing or not one the installer reads. */
export async function readRelease(bucket: R2Bucket, usecase: string, version: string): Promise<Release | null> {
  const object = await bucket.get(releaseKey(usecase, version))
  const release = object ? await object.json<Release>().catch(() => null) : null
  return release?.format === 1 && release.usecase === usecase && release.version === version ? release : null
}

export async function releaseChecksum(bucket: R2Bucket, usecase: string, version: string): Promise<string | undefined> {
  const sum = await bucket.get(`${zipKey(usecase, version)}.sha256`)
  return sum ? /^([0-9a-f]{64})(?:\s|$)/.exec(await sum.text())?.[1] : undefined
}

/** Selects the highest installable version, ignoring incomplete uploads. */
export async function latestCompleteRelease(bucket: R2Bucket, usecase: string, versions?: string[]): Promise<Release | null> {
  const list = versions ?? (await releaseVersions(bucket, usecase)).get(usecase) ?? []
  for (const version of list) {
    const [release, zip, checksum] = await Promise.all([
      readRelease(bucket, usecase, version), bucket.head(zipKey(usecase, version)), releaseChecksum(bucket, usecase, version),
    ])
    if (release && zip && zip.size > 0 && checksum) return release
  }
  return null
}

export async function offeredRelease(bucket: R2Bucket, settings: AppSettings): Promise<Release | null> {
  if (settings.follow_latest) return latestCompleteRelease(bucket, settings.usecase)
  return settings.offered_version ? readRelease(bucket, settings.usecase, settings.offered_version) : null
}

/** The effective release, as members see it, with notes for that exact version and the size of its zip. */
export async function offerOf(bucket: R2Bucket, settings: AppSettings, notes?: Record<string, string>): Promise<Offer | null> {
  const release = await offeredRelease(bucket, settings)
  return release && toOffer(await withSize(bucket, release), settings, notes)
}

/** The offer of one usecase with what changed in every version up to it. */
export async function offerDetail(bucket: R2Bucket, settings: AppSettings, notes: Record<string, string> = {}): Promise<OfferDetail | null> {
  const [offer, versions] = await Promise.all([offerOf(bucket, settings, notes), versionDates(bucket, settings.usecase)])
  return offer && { ...offer, changes: changesUpTo(offer.version, versions.get(settings.usecase) ?? [], notes) }
}

type SizedRelease = { release: Release; packageBytes: number | null }
/** What the catalog keeps of an app: its effective release, and the versions up to it. */
type CatalogRelease = SizedRelease & { versions: VersionDate[] }

async function withSize(bucket: R2Bucket, release: Release): Promise<SizedRelease> {
  const zip = await bucket.head(zipKey(release.usecase, release.version))
  return { release, packageBytes: zip && zip.size > 0 ? zip.size : null }
}

function toOffer({ release, packageBytes }: SizedRelease, settings: AppSettings, notes?: Record<string, string>): Offer {
  return {
    ...release,
    packageBytes,
    title: settings.title ?? release.title ?? release.usecase,
    description: settings.description ?? release.description,
    tags: settings.tags,
    featured: settings.featured,
    icon: settings.icon ?? DEFAULT_ICON,
    screenshot: settings.screenshot_key ? screenshotUrl(settings.usecase, settings.screenshot_key) : null,
    notes: notes?.[release.version] ?? null,
  }
}

// What the catalog read from the bucket: the landing page and GET /api/releases are public, and R2 operations past the
// free tier are billed. Kept in this isolate's memory, with a copy in Cloudflare's cache that a new isolate in the same
// data center starts from. After CATALOG_TTL_MS a visit still gets what is kept, and the bucket is read in the
// background for the next one; only what is not kept at all (or is over a day old) makes a visitor wait.
// Only bucket reads are kept; the admin's choices come from the database on every visit, so they show at once.
// Installing and upgrading (offerOf, the zip route) always read the bucket. Values only, never a promise: a Worker
// request may not wait for another request's I/O.
export const CATALOG_TTL_MS = 5 * 60_000
const CATALOG_KEEP_MS = 24 * 60 * 60_000
export const CATALOG_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300'
/** The key of the shared copy; no request reaches it. Raise the number when `CatalogEntry` or `Release` changes shape. */
const SHARED_KEY = 'https://installer-catalog.invalid/2'
// The DOM types, loaded for the client code, do not know Cloudflare's `caches.default`.
const sharedCache = () => (caches as unknown as { default: Cache }).default
type CatalogEntry = { source: string; value: CatalogRelease; readAt: number }
type WaitUntil = (work: Promise<unknown>) => void
/** This isolate's memory, by usecase. Exported for tests, which clear it to act as a new isolate. */
export const catalogMemory = new Map<string, CatalogEntry>()
/** Until when a refresh this isolate started keeps other visits from starting one too. */
let refreshingUntil = 0

const sourceOf = (app: AppSettings) => app.follow_latest ? 'latest' : app.offered_version ?? ''
const kept = (app: AppSettings, now: number) => {
  const entry = catalogMemory.get(app.usecase)
  return entry && entry.source === sourceOf(app) && now < entry.readAt + CATALOG_KEEP_MS ? entry : null
}

/** Takes the entries of the shared copy that are newer than this isolate's. The cache only saves time: its errors are ignored. */
async function loadShared() {
  const entries = await sharedCache().match(SHARED_KEY).then(found => found?.json() as Promise<[string, CatalogEntry][]> | undefined).catch(() => null)
  for (const [usecase, entry] of entries ?? []) {
    if (entry.readAt > (catalogMemory.get(usecase)?.readAt ?? 0)) catalogMemory.set(usecase, entry)
  }
}
const saveShared = () => sharedCache().put(SHARED_KEY, Response.json([...catalogMemory], { headers: { 'Cache-Control': `max-age=${CATALOG_KEEP_MS / 1000}` } })).catch(() => undefined)

/** Makes this isolate and the shared copy read the bucket again at the next catalog visit. */
export async function forgetCatalog() {
  catalogMemory.clear()
  refreshingUntil = 0
  await sharedCache().delete(SHARED_KEY).catch(() => false)
}

/** Reads the effective release of each of `apps` and keeps the complete ones. Lists the bucket once, for the versions and their dates. */
async function readReleases(bucket: R2Bucket, apps: AppSettings[]): Promise<Map<string, CatalogRelease>> {
  const readAt = Date.now()
  const found = new Map<string, CatalogRelease>()
  const versions = await versionDates(bucket)
  await Promise.all(apps.map(async app => {
    const release = app.follow_latest ? await latestCompleteRelease(bucket, app.usecase, namesOf(versions.get(app.usecase))) : await offeredRelease(bucket, app)
    const value = release && { ...await withSize(bucket, release), versions: (versions.get(app.usecase) ?? []).filter(({ version }) => compareVersions(version, release.version) <= 0) }
    if (value) found.set(app.usecase, value)
    // An incomplete release is read again, so it shows as soon as its upload finishes.
    if (value && value.packageBytes !== null) catalogMemory.set(app.usecase, { source: sourceOf(app), value, readAt })
    else catalogMemory.delete(app.usecase)
  }))
  return found
}

/** Reads again what is past its TTL, unless another isolate already did. */
async function refresh(bucket: R2Bucket, apps: AppSettings[]) {
  try {
    await loadShared()
    const now = Date.now()
    const expired = apps.filter(app => now >= (kept(app, now)?.readAt ?? 0) + CATALOG_TTL_MS)
    if (!expired.length) return
    await readReleases(bucket, expired)
    await saveShared()
  } catch (error) {
    console.error('Refreshing the catalog failed; the kept one stays.', error)
  } finally {
    refreshingUntil = 0
  }
}

/** The effective release of each of `apps`, by usecase, from what is kept when possible. */
async function catalogReads(bucket: R2Bucket, apps: AppSettings[], waitUntil: WaitUntil): Promise<Map<string, CatalogRelease>> {
  const now = Date.now()
  if (apps.some(app => !kept(app, now))) await loadShared()
  const found = new Map<string, CatalogRelease>()
  const missing: AppSettings[] = []
  const expired: AppSettings[] = []
  for (const app of apps) {
    const entry = kept(app, now)
    if (!entry) { missing.push(app); continue }
    found.set(app.usecase, entry.value)
    if (now >= entry.readAt + CATALOG_TTL_MS) expired.push(app)
  }
  if (missing.length) {
    for (const [usecase, value] of await readReleases(bucket, missing)) found.set(usecase, value)
    if (missing.some(app => catalogMemory.has(app.usecase))) waitUntil(saveShared())
  }
  if (expired.length && now >= refreshingUntil) {
    refreshingUntil = now + 30_000
    waitUntil(refresh(bucket, expired))
  }
  return found
}

/** The published apps (visible, with an offered version), featured first, then by the admin's order and title, plus used tags. */
export async function catalog(bucket: R2Bucket, apps: AppSettings[], allTags: PublicTag[], waitUntil: WaitUntil, notes?: Record<string, Record<string, string>>): Promise<Catalog> {
  const listed = apps.filter(app => app.visible)
  const reads = await catalogReads(bucket, listed, waitUntil)
  const releases = listed
    .flatMap(app => {
      const read = reads.get(app.usecase)
      return read ? [{ sort: app.sort, offer: toOffer(read, app, notes?.[app.usecase]) }] : []
    })
    .sort((a, b) => Number(b.offer.featured) - Number(a.offer.featured) || a.sort - b.sort || a.offer.title.localeCompare(b.offer.title, 'id'))
    .map(entry => entry.offer)
  const used = new Set(releases.flatMap(entry => entry.tags))
  return { releases, tags: allTags.filter(tag => used.has(tag.slug)) }
}

/** What changed in each version of a visible app up to the offered one, newest first, from what the catalog keeps. */
export async function publicChanges(bucket: R2Bucket, app: AppSettings, notes: Record<string, string>, waitUntil: WaitUntil): Promise<ReleaseChange[]> {
  const read = app.visible ? (await catalogReads(bucket, [app], waitUntil)).get(app.usecase) : undefined
  return read ? changesUpTo(read.release.version, read.versions, notes) : []
}

type DbHandle = ReturnType<typeof database>

/** Every usecase in the RELEASES bucket with its versions, latest release, saved settings, and notes. */
export async function listAdminApps(bucket: R2Bucket, db: DbHandle): Promise<AdminApp[]> {
  const [versions, apps, notes] = await Promise.all([releaseVersions(bucket), db.installerListApps(), db.installerAllNotes()])
  const settings = new Map(apps.map(app => [app.usecase, app]))
  const listed = await Promise.all([...versions].map(async ([usecase, list]) => {
    const complete = await latestCompleteRelease(bucket, usecase, list)
    const release = complete?.version === list[0] ? complete : await readRelease(bucket, usecase, list[0]!) ?? complete
    return release ? { usecase, versions: list, latest: release, latestCompleteVersion: complete?.version ?? null, settings: settings.get(usecase) ?? null, notes: notes[usecase] ?? {} } satisfies AdminApp : null
  }))
  return listed.filter(app => app !== null).sort((a, b) => a.usecase.localeCompare(b.usecase))
}

/** Validates the selected version against the RELEASES bucket and saves the admin's release configuration. */
export async function saveAdminApp(bucket: R2Bucket, db: DbHandle, usecase: string, input: AppInput): Promise<{ app: AppSettings } | { error: string }> {
  const next: AppInput = { ...input }
  if (next.follow_latest) {
    const latest = await latestCompleteRelease(bucket, usecase)
    if (!latest) return { error: 'Belum ada rilis lengkap untuk aplikasi ini.' }
    // Keep the manual selection for switching back. Existing visible rows require a stored version.
    next.offered_version ??= latest.version
  } else if (next.offered_version && !await readRelease(bucket, usecase, next.offered_version)) {
    return { error: `Versi ${next.offered_version} tidak ada.` }
  }
  const checked = next.page?.data_sent_version
  if (checked && !await readRelease(bucket, usecase, checked)) return { error: 'Versi yang diperiksa tidak ada.' }
  await forgetCatalog()
  return db.installerSaveApp(usecase, next)
}

/** Saves release notes for a specific version that exists in the RELEASES bucket; empty notes remove them. */
export async function saveAdminNotes(bucket: R2Bucket, db: DbHandle, usecase: string, version: string, notes: string): Promise<{ saved: true } | { error: string }> {
  if (!await readRelease(bucket, usecase, version)) return { error: 'Rilis tidak ditemukan.' }
  await db.installerSaveNotes(usecase, version, notes)
  return { saved: true }
}

const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }
const IMAGE_MAX_BYTES = 2 * 1024 * 1024

/** Stores an uploaded picture under a new name in `_media/<usecase>/`. */
export async function storeImage(bucket: R2Bucket, usecase: string, file: unknown): Promise<{ key: string } | { error: string }> {
  if (!(file instanceof File) || !IMAGE_TYPES[file.type]) return { error: 'Pilih gambar PNG, JPEG, atau WebP.' }
  if (file.size > IMAGE_MAX_BYTES) return { error: 'Gambar maksimal 2 MB.' }
  const key = `_media/${usecase}/${crypto.randomUUID()}.${IMAGE_TYPES[file.type]}`
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } })
  return { key }
}

/** Removes any stored screenshot for `usecase` from the database and the RELEASES bucket. */
export async function removeAdminScreenshot(bucket: R2Bucket, db: DbHandle, usecase: string) {
  const old = await db.installerSetScreenshot(usecase, null)
  if (old) await bucket.delete(old)
}
