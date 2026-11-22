import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { categoryInput } from '@/features/donations/contract'

// Renames a category, makes it private or public, or moves it in the display order.
export const PUT: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const patch = categoryInput(await jsonInput(c))
  if (!Number.isSafeInteger(id) || id <= 0 || !patch) return c.json({ error: 'Input tidak valid.' }, 400)
  const categories = await database(c.env).donationsUpdateCategory(c.get('user').id, id, patch)
  if ('error' in categories) return c.json({ error: categories.error }, categories.status)
  return c.json({ categories })
}

// Deletes one. A category still in use is deleted only after its campaigns move: `?moveTo=<id>` names the target.
export const DELETE: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  const moveTo = Number(new URL(c.req.url).searchParams.get('moveTo'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const categories = await database(c.env).donationsDeleteCategory(c.get('user').id, id, Number.isSafeInteger(moveTo) && moveTo > 0 ? moveTo : null)
  if ('error' in categories) return c.json({ error: categories.error }, categories.status)
  return c.json({ categories })
}
