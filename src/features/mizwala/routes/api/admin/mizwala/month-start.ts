import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseMonthStart } from '@/features/mizwala/contract'

/** Body: `{ year, month, start }` with `start` as YYYY-MM-DD, or `null` to remove the declared start. */
export const PUT: Handler<Env> = async c => {
  const input = parseMonthStart(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi tahun, bulan Hijriah, dan tanggal awal bulan.' }, 400)
  const result = await database(c.env).mizwalaSetMonthStart(input)
  return 'error' in result ? c.json({ error: result.error }, 422) : c.json(result)
}
