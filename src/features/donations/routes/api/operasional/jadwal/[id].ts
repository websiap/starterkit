import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { scheduleInput } from '@/features/donations/contract'

const idOf = (value: string | undefined) => { const id = Number(value); return Number.isSafeInteger(id) && id > 0 ? id : null }

/** Edits a schedule: the version bumps and its open, not-yet-appeared tasks are cancelled with it. */
export const PUT: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const input = scheduleInput(await jsonInput(c))
  if (!id || !input) return c.json({ error: 'Input jadwal tidak valid.' }, 400)
  const result = await database(c.env).donationsScheduleSave(c.get('user').id, id, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ schedules: result })
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idOf(c.req.param('id'))
  const groupId = Number(c.req.query('groupId'))
  if (!id || !Number.isSafeInteger(groupId) || groupId <= 0) return c.json({ error: 'Tidak ditemukan.' }, 404)
  const result = await database(c.env).donationsScheduleDelete(c.get('user').id, id, groupId)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ schedules: result })
}
