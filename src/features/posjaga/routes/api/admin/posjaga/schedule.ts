import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { checkSchedule } from '@/features/posjaga/contract'

export const GET: Handler<Env> = async (c) => c.json({ slots: await database(c.env).posjagaSchedule() })
export const PUT: Handler<Env> = async (c) => {
  const slots = checkSchedule((await jsonInput(c))?.slots)
  return typeof slots === 'string' ? c.json({ error: slots }, 400) : c.json({ slots: await database(c.env).posjagaSaveSchedule(slots) })
}
