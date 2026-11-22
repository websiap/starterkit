import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { stageInput } from '@/features/donations/contract'

const stageOf = (value: string | undefined) => { const stage = Number(value); return Number.isInteger(stage) && stage >= 1 && stage <= 5 ? stage : null }

/** Edits one stage: its delay, its template, its on/off. */
export const PUT: Handler<Env> = async (c) => {
  const stage = stageOf(c.req.param('stage'))
  const input = stageInput(await jsonInput(c))
  if (!stage || !input) return c.json({ error: 'Input tahap tidak valid.' }, 400)
  const result = await database(c.env).donationsFollowupStageUpdate(c.get('user').id, stage, input)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json({ stages: result })
}
