import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { ACCOUNT_ID, WORKER_NAME } from '../../../contract'
import { BEARER, rateLimited } from '../../../relay'
import { verifyDomains } from '../../../verify'

// Refresh display metadata only. Never trust a hostname supplied by the browser.
export const PUT: Handler<Env> = async c => {
  const limited = await rateLimited(c)
  if (limited) return limited
  const authorization = c.req.header('Authorization') ?? ''
  if (!BEARER.test(authorization)) return c.json({ error: 'Hubungkan akun Cloudflare terlebih dahulu.' }, 401)
  const input = await jsonInput(c)
  const { accountId, workerName } = input ?? {}
  if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId) || typeof workerName !== 'string' || !WORKER_NAME.test(workerName)) {
    return c.json({ error: 'Data pemasangan tidak valid.' }, 400)
  }
  const domains = await verifyDomains(authorization, accountId, workerName).catch(() => null)
  if (!domains) return c.json({ error: 'Domain Worker tidak bisa dibaca dari Cloudflare.' }, 502)
  const saved = await database(c.env).installerSetCustomDomain(c.get('user').id, accountId, workerName, domains)
  return saved ? c.json(saved) : c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
}
