import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { CatalogImportRow } from '@/features/sapabot/catalog'

export const POST: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { records?: unknown } | null
  if (!body || !Array.isArray(body.records)) {
    return c.json({ error: 'Data impor tidak valid.' }, 400)
  }
  const result = await database(c.env).sapabotPreviewCatalogImport(body.records as CatalogImportRow[])
  return c.json(result)
}
