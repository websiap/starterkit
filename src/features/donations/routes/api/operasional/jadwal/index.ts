import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { scheduleInput } from '@/features/donations/contract'

// The schedules of one contact group. Listing is staff work; creating is an administrator's (the RPC decides).
export const GET: Handler<Env> = async (c) => {
  const groupId = Number(c.req.query('groupId'))
  if (!Number.isSafeInteger(groupId) || groupId <= 0) return c.json({ error: 'Grup tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsSchedules(c.get('user').id, groupId)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ schedules: result })
}

export const POST: Handler<Env> = async (c) => {
  const input = scheduleInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Input jadwal tidak valid.' }, 400)
  const result = await database(c.env).donationsScheduleSave(c.get('user').id, null, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ schedules: result })
}
