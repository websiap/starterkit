import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { blockMissing, idOf, invalidId } from '@/features/kios/http'
import { readPeriod } from '@/features/kios/stat'

/** /admin/statistik: `?hari=7|30|90`, and `&blok=<id>` for one block. */
export const GET: Handler<Env> = async (c) => {
  const block = c.req.query('blok')
  const id = block === undefined ? null : idOf(block)
  if (block !== undefined && id === null) return invalidId(c)
  const stats = await database(c.env).kiosStats(readPeriod(c.req.query('hari') ?? null), id)
  return stats ? c.json(stats) : blockMissing(c)
}
