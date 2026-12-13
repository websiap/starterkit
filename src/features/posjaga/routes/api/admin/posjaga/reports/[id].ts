import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { removeObjects } from '@/features/posjaga/files'
import { idParam, missing } from '@/features/posjaga/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  const report = id && await database(c.env).posjagaReport(id)
  return report ? c.json(report) : missing(c)
}

export const DELETE: Handler<Env> = async (c) => {
  const id = idParam(c)
  const keys = id && await database(c.env).posjagaDeleteReport(id)
  if (!keys) return missing(c)
  await removeObjects(c.env, keys)
  return c.json({ ok: true })
}
