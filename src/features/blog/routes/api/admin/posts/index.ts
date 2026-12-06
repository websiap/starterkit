import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parsePostInput } from '@/features/blog/contract'
import { fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).blogListPosts(new URL(c.req.url).search))

/** Creates a draft. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parsePostInput(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'post', await database(c.env).blogSavePost(parsed.input, null, null), 'Artikel tidak ditemukan.', 201)
}
