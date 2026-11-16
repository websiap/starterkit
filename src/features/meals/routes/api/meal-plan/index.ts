import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseMealEntry } from '@/features/meals/contract'
import { invalid, route } from '@/features/meals/http'

const isDate = (value: string | undefined): value is string => !!value && /^\d{4}-\d{2}-\d{2}$/.test(value)

export const GET: Handler<Env> = route(async (c) => {
  const from = c.req.query('from')
  const to = c.req.query('to')
  if (!isDate(from) || !isDate(to)) return c.json({ error: 'Isi from dan to (YYYY-MM-DD).' }, 400)
  return c.json(await database(c.env).mealsListMealPlan(c.get('user').id, from, to))
})

export const POST: Handler<Env> = route(async (c) => {
  const input = parseMealEntry(await jsonInput(c))
  if (!input) return invalid(c)
  const [entry] = await database(c.env).mealsCreateMealPlanEntries(c.get('user').id, [input])
  return c.json(entry, 201)
})
