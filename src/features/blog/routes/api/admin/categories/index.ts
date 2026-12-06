import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { parseCategoryInput } from '@/features/blog/contract'
import { fieldErrors, jsonBody, writeResponse } from '@/features/blog/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).blogListCategories())

export const POST: Handler<Env> = async (c) => {
  const parsed = parseCategoryInput(await jsonBody(c))
  if ('errors' in parsed) return fieldErrors(c, parsed.errors)
  return writeResponse(c, 'category', await database(c.env).blogSaveCategory(parsed.input, null), 'Kategori tidak ditemukan.', 201)
}
