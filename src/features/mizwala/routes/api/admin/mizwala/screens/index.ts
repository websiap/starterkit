import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseApprove } from '@/features/mizwala/contract'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).mizwalaScreens())

/** Approves the TV that shows `code` under `name`. */
export const POST: Handler<Env> = async (c) => {
  const input = parseApprove(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi kode 6 angka dari layar TV dan nama layar.' }, 400)
  const result = await database(c.env).mizwalaApproveScreen(input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(await database(c.env).mizwalaScreens(), 201)
}
