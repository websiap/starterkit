// The releases, read from the RELEASES bucket that .github/workflows/release.yml fills:
// <usecase>/<version>/<usecase>-<version>.json (release.json), .zip, and .zip.sha256. What members see is decided by an
// admin (installer_apps): a usecase is listed once it is visible and has an offered version. Screenshots live in the
// same bucket under _media/, which no release name can match.
import { compareVersions, screenshotUrl, type AdminApp, type AppInput, type AppSettings, type Catalog, type Offer, type PublicTag, type Release } from './contract'
import { DEFAULT_ICON } from './icons'
import type { database } from '@/server/db'

const RELEASE_JSON = /^([a-z0-9][a-z0-9-]*)\/(\d+\.\d+\.\d+)\/\1-\2\.json$/

export const zipKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.zip`
export const releaseKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.json`

/** Every version of each usecase that has a release.json, newest first. */
export async function releaseVersions(bucket: R2Bucket, usecase?: string): Promise<Map<string, string[]>> {
  const versions = new Map<string, string[]>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ prefix: usecase && `${usecase}/`, cursor, limit: 1000 })
    for (const object of page.objects) {
      const match = RELEASE_JSON.exec(object.key)
      if (!match) continue
      const [, usecase, version] = match as unknown as [string, string, string]
      const list = versions.get(usecase)
      if (list) list.push(version)
      else versions.set(usecase, [version])
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  for (const list of versions.values()) list.sort((a, b) => compareVersions(b, a))
  return versions
}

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
  if (!release) return null
  const zip = await bucket.head(zipKey(release.usecase, release.version))
  return {
    ...release,
    packageBytes: zip && zip.size > 0 ? zip.size : null,
    title: settings.title ?? release.title ?? release.usecase,
    description: settings.description ?? release.description,
    tags: settings.tags,
    featured: settings.featured,
    icon: settings.icon ?? DEFAULT_ICON,
    screenshot: settings.screenshot_key ? screenshotUrl(settings.usecase, settings.screenshot_key) : null,
    notes: notes?.[release.version] ?? null,
  }
}

/** The published apps (visible, with an offered version), featured first, then by the admin's order and title, plus used tags. */
export async function catalog(bucket: R2Bucket, apps: AppSettings[], allTags: PublicTag[], notes?: Record<string, Record<string, string>>): Promise<Catalog> {
  const listed = apps.filter(app => app.visible)
  const offers = await Promise.all(listed.map(async app => ({ sort: app.sort, offer: await offerOf(bucket, app, notes?.[app.usecase]) })))
  const releases = offers
    .filter((entry): entry is { sort: number; offer: Offer } => entry.offer !== null)
    .sort((a, b) => Number(b.offer.featured) - Number(a.offer.featured) || a.sort - b.sort || a.offer.title.localeCompare(b.offer.title, 'id'))
    .map(entry => entry.offer)
  const used = new Set(releases.flatMap(entry => entry.tags))
  return { releases, tags: allTags.filter(tag => used.has(tag.slug)) }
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
  return db.installerSaveApp(usecase, next)
}

/** Saves release notes for a specific version that exists in the RELEASES bucket; empty notes remove them. */
export async function saveAdminNotes(bucket: R2Bucket, db: DbHandle, usecase: string, version: string, notes: string): Promise<{ saved: true } | { error: string }> {
  if (!await readRelease(bucket, usecase, version)) return { error: 'Rilis tidak ditemukan.' }
  await db.installerSaveNotes(usecase, version, notes)
  return { saved: true }
}

/** Removes any stored screenshot for `usecase` from the database and the RELEASES bucket. */
export async function removeAdminScreenshot(bucket: R2Bucket, db: DbHandle, usecase: string) {
  const old = await db.installerSetScreenshot(usecase, null)
  if (old) await bucket.delete(old)
}
