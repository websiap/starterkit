import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const PUT: Handler<Env> = async (c) => {
  const body = (await c.req.json().catch(() => null)) as { usd?: unknown } | null
  const usd = Number(body?.usd ?? 0)
  if (!Number.isFinite(usd) || usd < 0 || usd > 10_000) {
    return c.json({ error: 'Batas biaya harus antara 0 hingga 10.000 USD.' }, 400)
  }
  await database(c.env).sapabotSetMonthlyBudget(usd)
  return c.json({ ok: true, monthlyBudgetUsd: usd })
}
