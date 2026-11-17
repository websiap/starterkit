import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseInstallationInput } from '../../../contract'
import { BEARER, rateLimited } from '../../../relay'
import { verifyInstallation } from '../../../verify'

// GET /api/installations: the signed-in member's apps.
export const GET: Handler<Env> = async c => c.json({ installations: await database(c.env).installerListInstallations(c.get('user').id) })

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
