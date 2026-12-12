import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { AGENDA_NAME_MAX, parseAgenda } from '@/features/mizwala/contract'

export const POST: Handler<Env> = async c => {
  const input = parseAgenda(await jsonInput(c))
  if (!input) return c.json({ error: `Isi tanggal dan nama agenda (maks. ${AGENDA_NAME_MAX} karakter).` }, 400)
  return c.json(await database(c.env).mizwalaAddAgenda(input), 201)
}
