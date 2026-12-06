import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { parsePageInput } from '@/features/blog/pages/contract'
import { RESERVED_SEGMENTS } from '@/features/blog/pages/routes'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).blogListPages())

/** Creates a draft page. */
export const POST: Handler<Env> = async (c) => {
  const parsed = parsePageInput(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'page', await database(c.env).blogSavePage(parsed.input, null, null, RESERVED_SEGMENTS), 'Halaman tidak ditemukan.', 201)
}
