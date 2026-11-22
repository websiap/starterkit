import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { groupInput } from '@/features/donations/contract'

// The groups sidebar. Creation is a POST; renaming and visibility changes go through the group's own route.
export const GET: Handler<Env> = async (c) => {
  const result = await database(c.env).donationsContactGroups(c.get('user').id)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ groups: result })
}

export const POST: Handler<Env> = async (c) => {
  const input = groupInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Input grup tidak valid.' }, 400)
  const result = await database(c.env).donationsContactGroupCreate(c.get('user').id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ group: result })
}
