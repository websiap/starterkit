import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseOfficerImport } from '@/features/mizwala/contract'

export const POST: Handler<Env> = async (c) => {
  const input = parseOfficerImport(await jsonInput(c))
  if (!input) return c.json({ error: 'File tidak valid atau terlalu besar.' }, 400)
  const result = await database(c.env).mizwalaImportOfficers(input.kind, input.csv)
  return 'errors' in result ? c.json({ error: 'Ada baris yang belum benar.', errors: result.errors }, 422) : c.json(result)
}
