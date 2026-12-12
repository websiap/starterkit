import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseRamadhanStart } from '@/features/mizwala/contract'

/** `{ start }`: makes the 30 nights from that evening, keeping each night number's names. */
export const POST: Handler<Env> = async (c) => {
  const start = parseRamadhanStart(await jsonInput(c))
  if (!start) return c.json({ error: 'Tanggal malam pertama tidak valid.' }, 400)
  return c.json(await database(c.env).mizwalaGenerateRamadhan(start))
}
