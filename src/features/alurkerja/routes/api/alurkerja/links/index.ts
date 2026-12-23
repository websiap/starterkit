import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { jsonInput } from '@/features/auth/http'
import { parsePositiveId } from '@/features/alurkerja/contract'
import { parseLinkInput, type NewLink } from '@/features/alurkerja/contract-automation'
import { hashToken, newToken } from '@/features/alurkerja/crypto'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** `?runId=`: the links of that run's tasks; without it, the public forms and incoming triggers. */
export const GET: Handler<Env> = async (c) => {
  const raw = c.req.query('runId')
  const runId = raw === undefined ? null : parsePositiveId(raw)
  if (raw !== undefined && !runId) return c.json({ error: 'Eksekusi tidak ditemukan.' }, 404)
  const result = await database(c.env).alurkerjaListLinks(c.get('user').id, runId)
  return result.ok ? c.json(result.data) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}

/** Makes a link. Its address is in this answer only: the database keeps a hash of the token. */
export const POST: Handler<Env> = async (c) => {
  const input = parseLinkInput(await jsonInput(c))
  if (!input.ok) return c.json({ error: input.error }, 400)
  const token = newToken()
  const result = await database(c.env).alurkerjaCreateLink(c.get('user').id, input.data, await hashToken(token))
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  const path = input.data.kind === 'hook' ? `/api/v1/hooks/${token}` : `/f/${token}`
  return c.json({ link: result.data, url: new URL(path, c.req.url).href } satisfies NewLink, 201)
}
