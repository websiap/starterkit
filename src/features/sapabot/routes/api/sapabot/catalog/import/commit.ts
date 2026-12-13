import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { CatalogImportRow } from '@/features/sapabot/catalog'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { records?: unknown } | null
  if (!body || !Array.isArray(body.records)) {
    return c.json({ error: 'Data impor tidak valid.' }, 400)
  }
  const result = await database(c.env).sapabotCommitCatalogImport(body.records as CatalogImportRow[])
  if (!result.ok) {
    return c.json({ error: result.issues[0]?.message ?? 'Ada data yang tidak valid.', issues: result.issues }, 422)
  }
  return c.json(result)
}
