import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { answer, pageMissing } from '@/features/kios/http'

/** The editor's pages and blocks. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosEditor())

/** Adds a page: `{ title }`. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c)
  return answer(c, await database(c.env).kiosCreatePage(body?.title), pageMissing, 201)
}
