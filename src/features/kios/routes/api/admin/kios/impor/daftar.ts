import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { LYNK_MESSAGES, lynkBlocks, lynkId, lynkKey } from '@/features/kios/lynk'
import { importItem } from '@/features/kios/lynk-map'

/** The seller's products at lynk.id: `{ key }`. The key is used for this request only. */
export const POST: Handler<Env> = async (c) => {
  const key = lynkKey((await jsonInput(c))?.key)
  if (!key) return c.json({ error: LYNK_MESSAGES.keyFormat, stop: true }, 422)
  const list = await lynkBlocks(key)
  if (!list.ok) return c.json({ error: list.error, stop: list.stop, retryAfter: list.retryAfter }, list.status)
  const imported = new Set(await database(c.env).kiosImportedRefs())
  const items = new Map(list.value.items.flatMap((raw) => { const id = lynkId(raw.block_id); return id ? [[id, importItem(raw, id, imported.has(`lynk:${id}`))] as const] : [] }))
  return c.json({ items: [...items.values()], complete: list.value.complete })
}
