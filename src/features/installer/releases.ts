// The releases, read from the RELEASES bucket that .github/workflows/release.yml fills:
// <usecase>/<version>/<usecase>-<version>.json (release.json), .zip, and .zip.sha256. What members see is decided by an
// admin (installer_apps): a usecase is listed once it is visible and has an offered version. Screenshots live in the
// same bucket under _media/, which no release name can match.
import { compareVersions, screenshotUrl, type AppSettings, type Offer, type Release } from './contract'
import { DEFAULT_ICON } from './icons'

const RELEASE_JSON = /^([a-z0-9][a-z0-9-]*)\/(\d+\.\d+\.\d+)\/\1-\2\.json$/

export const zipKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.zip`
export const releaseKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.json`

/** Every version of each usecase that has a release.json, newest first. */
export async function releaseVersions(bucket: R2Bucket): Promise<Map<string, string[]>> {
  const versions = new Map<string, string[]>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor, limit: 1000 })
    for (const object of page.objects) {
      const match = RELEASE_JSON.exec(object.key)
      if (!match) continue
      const [, usecase, version] = match as unknown as [string, string, string]
      versions.set(usecase, [...versions.get(usecase) ?? [], version])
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

/** The offered release of `settings`, as members see it; null when nothing is offered or its release.json is gone. */
export async function offerOf(bucket: R2Bucket, settings: AppSettings, notes: string | null): Promise<Offer | null> {
  if (!settings.offered_version) return null
  const release = await readRelease(bucket, settings.usecase, settings.offered_version)
  if (!release) return null
  return {
    ...release,
    title: settings.title ?? release.title ?? release.usecase,
    description: settings.description ?? release.description,
    category: settings.category,
    featured: settings.featured,
    icon: settings.icon ?? DEFAULT_ICON,
    screenshot: settings.screenshot_key ? screenshotUrl(settings.usecase, settings.screenshot_key) : null,
    notes,
  }
}

/** The published apps (visible, with an offered version), featured first, then by the admin's order and title. */
export async function catalog(bucket: R2Bucket, apps: { settings: AppSettings; notes: string | null }[]): Promise<Offer[]> {
  const listed = apps.filter(app => app.settings.visible && app.settings.offered_version)
  const offers = await Promise.all(listed.map(async app => ({ sort: app.settings.sort, offer: await offerOf(bucket, app.settings, app.notes) })))
  return offers
    .filter((entry): entry is { sort: number; offer: Offer } => entry.offer !== null)
    .sort((a, b) => Number(b.offer.featured) - Number(a.offer.featured) || a.sort - b.sort || a.offer.title.localeCompare(b.offer.title, 'id'))
    .map(entry => entry.offer)
}
