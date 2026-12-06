import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseTagInput } from '@/features/blog/contract'
import { fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).blogListTags())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseTagInput(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'tag', await database(c.env).blogSaveTag(parsed.input, null), 'Tag tidak ditemukan.', 201)
}
