import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { parsePositiveId } from '@/features/alurkerja/contract'

export const POST: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parsePositiveId(c.req.param('id'))
  if (!id) return c.json({ error: 'ID Data Set tidak valid.' }, 400)
  const body = await c.req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return c.json({ error: 'Input impor tidak valid.' }, 400)
  }
  const obj = body as Record<string, unknown>
  const mode = obj.mode === 'preview' ? 'preview' : obj.mode === 'commit' ? 'commit' : null
  if (!mode || !Array.isArray(obj.records)) {
    return c.json({ error: 'Format impor tidak valid.' }, 400)
  }
  const records = obj.records.filter(
    (r): r is Record<string, unknown> => Boolean(r && typeof r === 'object' && !Array.isArray(r)),
  )
  if (records.length !== obj.records.length) {
    return c.json({ error: 'Setiap baris impor harus berupa objek.' }, 400)
  }

  const db = database(c.env)
  const result =
    mode === 'preview'
      ? await db.alurkerjaPreviewDataSetImport(user.id, id, records)
      : await db.alurkerjaCommitDataSetImport(user.id, id, records)
  if (!result.ok) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json(result.data, mode === 'commit' ? 201 : 200)
}
