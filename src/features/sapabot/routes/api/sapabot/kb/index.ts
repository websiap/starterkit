import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseKbDocInput } from '@/features/sapabot/contract'
import { syncIfEnabled } from '@/features/sapabot/kb/semantic'

export const GET: Handler<Env> = async (c) => {
  const db = database(c.env)
  const [docs, semantic] = await Promise.all([db.sapabotListKbDocs(), db.sapabotSemanticStatus()])
  return c.json({ docs, semantic })
}

export const POST: Handler<Env> = async (c) => {
  const body = await c.req.json().catch(() => null)
  const input = parseKbDocInput(body)
  if (!input) return c.json({ error: 'Judul dan isi dokumen wajib diisi.' }, 400)
  const doc = await database(c.env).sapabotSaveKbDoc(input)
  c.executionCtx.waitUntil(syncIfEnabled(c.env))
  return c.json({ doc }, 201)
}
