// The release catalog, read from the RELEASES bucket that .github/workflows/release.yml fills:
// <usecase>/<version>/<usecase>-<version>.json (release.json), .zip, and .zip.sha256.
import { compareVersions, type Release } from './contract'

const RELEASE_JSON = /^([a-z0-9][a-z0-9-]*)\/(\d+\.\d+\.\d+)\/\1-\2\.json$/

export const zipKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.zip`
export const releaseKey = (usecase: string, version: string) => `${usecase}/${version}/${usecase}-${version}.json`

/** The latest version of each usecase whose release.json has a title (scripts/release.ts), by title. */
export async function latestReleases(bucket: R2Bucket): Promise<Release[]> {
  const latest = new Map<string, string>()
  let cursor: string | undefined
  do {
    const page = await bucket.list({ cursor, limit: 1000 })
    for (const object of page.objects) {
      const match = RELEASE_JSON.exec(object.key)
      if (!match) continue
      const [, usecase, version] = match as unknown as [string, string, string]
      const known = latest.get(usecase)
      if (!known || compareVersions(version, known) > 0) latest.set(usecase, version)
    }
    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)
  const releases = await Promise.all([...latest].map(async ([usecase, version]) => {
    const object = await bucket.get(`${usecase}/${version}/${usecase}-${version}.json`)
    return object ? await object.json<Release>().catch(() => null) : null
  }))
  return releases
    .filter((release): release is Release => release?.format === 1 && typeof release.title === 'string' && release.title !== '')
    .sort((a, b) => a.title!.localeCompare(b.title!, 'id'))
}
