import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).shopkitListCategories())

export const POST: Handler<Env> = async (c) => {
  const result = (await database(c.env).shopkitSaveCategory(await jsonInput(c)))!
  return 'errors' in result ? c.json(result, 422) : c.json(result, 201)
}
