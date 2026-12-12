import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/** Pengaturan > Pengiriman, Data wilayah: source, version, counts, and last sync. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitRegionStatus())

/** Changes the source: `{ source: 'https://…' }`. */
export const PUT: Handler<Env> = async (c) => {
  const result = await database(c.env).shopkitSaveRegionSource(c.get('user').id, await jsonInput(c))
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}
