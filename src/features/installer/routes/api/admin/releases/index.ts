import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { AdminApp } from '../../../../contract'
import { latestCompleteRelease, readRelease, releaseVersions } from '../../../../releases'

// GET /api/admin/releases: every usecase in the RELEASES bucket with its versions, and what admins chose for it.
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const [versions, apps, notes] = await Promise.all([releaseVersions(c.env.RELEASES), db.installerListApps(), db.installerAllNotes()])
  const settings = new Map(apps.map(app => [app.usecase, app]))
  const listed = await Promise.all([...versions].map(async ([usecase, list]) => {
    const complete = await latestCompleteRelease(c.env.RELEASES, usecase, list)
    const release = complete?.version === list[0] ? complete : await readRelease(c.env.RELEASES, usecase, list[0]!) ?? complete
    return release ? { usecase, versions: list, latest: release, latestCompleteVersion: complete?.version ?? null, settings: settings.get(usecase) ?? null, notes: notes[usecase] ?? {} } satisfies AdminApp : null
  }))
  return c.json({ apps: listed.filter(app => app !== null).sort((a, b) => a.usecase.localeCompare(b.usecase)) })
}
