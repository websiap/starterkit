import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// The imports screen's data (PLAN phase 7): the targets to choose (campaign or group) and the saved imports.
export const GET: Handler<Env> = async (c) => {
  const userId = c.get('user').id
  const targets = await database(c.env).donationsImportTargets(userId)
  if ('error' in targets) return c.json({ error: targets.error }, targets.status)
  const history = await database(c.env).donationsImports(userId)
  if ('error' in history) return c.json({ error: history.error }, history.status)
  return c.json({ ...targets, history })
}
