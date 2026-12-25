import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { compareVersions, parseInstallationInput, type MyInstallations } from '../../../contract'
import { offerOf } from '../../../releases'
import { BEARER, rateLimited } from '../../../relay'
import { verifyInstallation } from '../../../verify'

// GET /api/installations: the signed-in member's apps, and what an admin offers for each of their usecases (an
// upgrade is offered only when that version is newer: the page compares).
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const installations = await db.installerListInstallations(c.get('user').id)
  const usecases = new Set(installations.map(installation => installation.usecase))
  const [apps, notes] = await Promise.all([db.installerListApps(), db.installerAllNotes()])
  const offers = await Promise.all(apps.filter(app => usecases.has(app.usecase))
    .map(async app => [app.usecase, await offerOf(c.env.RELEASES, app, notes[app.usecase])] as const))
  const hasHistory = ([usecase, offer]: (typeof offers)[number]) => offer && apps.some(app => app.usecase === usecase && app.visible)
    && Object.keys(notes[usecase] ?? {}).some(version => compareVersions(version, offer.version) <= 0)
  return c.json({ installations, offers: Object.fromEntries(offers.filter(([, offer]) => offer)), histories: offers.filter(hasHistory).map(([usecase]) => usecase) } as MyInstallations)
}

// POST /api/installations {accountId, workerName, usecase, version} with the Cloudflare token in Authorization, after
// an install or upgrade succeeded: checked against Cloudflare (verify.ts), then recorded for this member.
export const POST: Handler<Env> = async c => {
  const limited = await rateLimited(c)
  if (limited) return limited
  const authorization = c.req.header('Authorization') ?? ''
  if (!BEARER.test(authorization)) return c.json({ error: 'Hubungkan akun Cloudflare terlebih dahulu.' }, 401)
  const input = parseInstallationInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Data pemasangan tidak valid.' }, 400)
  const record = await verifyInstallation(c.env.RELEASES, authorization, input)
  if (typeof record === 'string') return c.json({ error: record }, 400)
  return c.json(await database(c.env).installerRecordInstallation(c.get('user').id, record), 201)
}
