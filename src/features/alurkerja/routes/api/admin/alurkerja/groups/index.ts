import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseGroupInput } from '@/features/alurkerja/contract'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).alurkerjaListGroups())

export const POST: Handler<Env> = async (c) => {
  const input = parseGroupInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi nama grup (maks. 80 karakter) dan deskripsi (maks. 300 karakter).' }, 400)
  const result = await database(c.env).alurkerjaSaveGroup(input)
  return result.ok ? c.json(result.data, 201) : c.json({ error: result.error }, result.status as ContentfulStatusCode)
}
