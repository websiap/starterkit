import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { isFailure } from './contract'

export const body = jsonInput

export function reply(c: Context<Env>, data: unknown, status: 200 | 201 = 200) {
  if (data == null) return c.json({ error: 'Data tidak ditemukan.' }, 404)
  if (isFailure(data)) return c.json({ error: data.error }, data.status)
  return c.json(data, status)
}
