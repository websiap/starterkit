import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { importBody } from '@/features/donations/imports'

// The contact paste import (PLAN phase 7): rows join the chosen group; a known number is merged, never duplicated.
export const POST: Handler<Env> = async (c) => {
  const body = importBody(await jsonInput(c))
  if (!body) return c.json({ error: 'Permintaan impor tidak valid.' }, 400)
  const db = database(c.env)
  const userId = c.get('user').id
  if (body.action === 'preview') {
    const issues = await db.donationsImportGroupsPreview(userId, body.targetId, body.records)
    if (!Array.isArray(issues)) return c.json({ error: issues.error }, issues.status)
    return c.json({ issues })
  }
  const result = await db.donationsImportGroupsSave(userId, body.targetId, body.key, body.records)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
