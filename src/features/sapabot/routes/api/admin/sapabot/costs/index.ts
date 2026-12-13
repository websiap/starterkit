import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async (c) => {
  const days = Number(c.req.query('days') ?? 30) || 30
  const report = await database(c.env).sapabotCostReport(days)
  return c.json(report)
}
