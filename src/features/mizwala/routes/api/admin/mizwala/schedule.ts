import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseScheduleImport } from '@/features/mizwala/contract'

export const GET: Handler<Env> = async c => c.json(await database(c.env).mizwalaSchedule())

/** Body: `{ csv }`, the file's text. Replaces the dates it lists; nothing is saved when a row is wrong. */
export const PUT: Handler<Env> = async c => {
  const csv = parseScheduleImport(await jsonInput(c))
  if (csv === null) return c.json({ error: 'File CSV tidak terbaca atau terlalu besar.' }, 400)
  const result = await database(c.env).mizwalaImportSchedule(csv)
  return 'errors' in result ? c.json(result, 422) : c.json(result)
}

export const DELETE: Handler<Env> = async c => c.json(await database(c.env).mizwalaClearSchedule())
