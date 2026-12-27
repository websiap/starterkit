import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parseKbDocInput } from '@/features/sapabot/contract'
import { syncIfEnabled } from '@/features/sapabot/kb/semantic'

export const GET: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const doc = await database(c.env).sapabotGetKbDoc(id)
  if (!doc) return c.json({ error: 'Dokumen tidak ditemukan.' }, 404)
  return c.json({ doc })
}

export const PUT: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const existing = await database(c.env).sapabotGetKbDoc(id)
  if (!existing) return c.json({ error: 'Dokumen tidak ditemukan.' }, 404)
  const body = await c.req.json().catch(() => null)
  const input = parseKbDocInput(body)
  if (!input) return c.json({ error: 'Judul dan isi dokumen wajib diisi.' }, 400)
  const doc = await database(c.env).sapabotSaveKbDoc({
    ...input,
    id,
    sourceType: existing.source_type,
    sourceUrl: existing.source_url,
  })
  c.executionCtx.waitUntil(syncIfEnabled(c.env))
  return c.json({ doc })
}

export const DELETE: Handler<Env> = async (c) => {
  const deleted = await database(c.env).sapabotDeleteKbDoc(c.req.param('id') ?? '')
  if (!deleted) return c.json({ error: 'Dokumen tidak ditemukan.' }, 404)
  c.executionCtx.waitUntil(syncIfEnabled(c.env))
  return c.json({ ok: true })
}
