import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer, idOf } from '@/features/kios/http'
import { importProduct } from '@/features/kios/import'
import { LYNK_MESSAGES, lynkId, lynkKey } from '@/features/kios/lynk'

const noPage = 'Halaman tujuan tidak ditemukan.'

/** Imports one product from lynk.id: `{ key, id, pageId }`. A product imported before is answered as it is. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  const key = lynkKey(body?.key), id = lynkId(body?.id), pageId = idOf(body?.pageId)
  if (!key) return c.json({ error: LYNK_MESSAGES.keyFormat, stop: true }, 422)
  if (!id) return c.json({ error: LYNK_MESSAGES.missing }, 404)
  if (pageId === null) return c.json({ error: noPage, stop: true }, 404)
  const before = await database(c.env).kiosImported(`lynk:${id}`)
  if (before) return c.json(before)
  const read = await importProduct(c.env, key, id)
  if (!read.ok) return c.json({ error: read.error, stop: read.stop, retryAfter: read.retryAfter }, read.status)
  return answer(c, await database(c.env).kiosImportProduct(pageId, `lynk:${id}`, read.value.product, read.value.notes), () => {
    if (read.value.product.imageKey) c.executionCtx.waitUntil(c.env.FILES.delete(read.value.product.imageKey))
    return c.json({ error: noPage, stop: true }, 404)
  }, 201)
}
