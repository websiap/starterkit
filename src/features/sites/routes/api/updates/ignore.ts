import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseIgnoreItems, SITE_MESSAGES } from '@/features/sites/contract'
import { actorOf, notFound } from '@/features/sites/http'

/**
 * Abaikan pembaruan: `{ items: [{ site, kind, file, version }], everywhere? }` sets aside the version each item goes to,
 * for its site or, with `everywhere`, for every site. An item counts only while the site's last snapshot offers that
 * version. 200 with the counts; 409 when none does.
 */
export const POST: Handler<Env> = async c => {
  const body = await jsonInput(c) as { items?: unknown; everywhere?: unknown } | null
  const items = parseIgnoreItems(body?.items)
  if (!items || (body?.everywhere !== undefined && typeof body.everywhere !== 'boolean')) return c.json({ error: SITE_MESSAGES.badIgnore }, 400)
  const result = await database(c.env).sitesIgnore(actorOf(c), items, body?.everywhere === true)
  if (!result) return notFound(c)
  return result.done ? c.json(result) : c.json({ error: SITE_MESSAGES.nothingIgnored }, 409)
}
