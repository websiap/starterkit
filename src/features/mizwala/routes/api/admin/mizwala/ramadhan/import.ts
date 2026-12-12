import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseScheduleImport } from '@/features/mizwala/contract'

export const POST: Handler<Env> = async (c) => {
  const csv = parseScheduleImport(await jsonInput(c))
  if (csv === null) return c.json({ error: 'File tidak valid atau terlalu besar.' }, 400)
  const result = await database(c.env).mizwalaImportRamadhan(csv)
  return 'errors' in result ? c.json({ error: 'Ada baris yang belum benar.', errors: result.errors }, 422) : c.json(result)
}
