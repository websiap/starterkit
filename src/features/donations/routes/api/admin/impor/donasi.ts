import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { importBody } from '@/features/donations/imports'

// The donation paste import (PLAN phase 7): preview answers per-cell errors, save keeps every row or none. Both are
// administrator-only and enforced in the Durable Object.
export const POST: Handler<Env> = async (c) => {
  const body = importBody(await jsonInput(c))
  if (!body) return c.json({ error: 'Permintaan impor tidak valid.' }, 400)
  const db = database(c.env)
  const userId = c.get('user').id
  if (body.action === 'preview') {
    const issues = await db.donationsImportDonationsPreview(userId, body.targetId, body.records)
    if (!Array.isArray(issues)) return c.json({ error: issues.error }, issues.status)
    return c.json({ issues })
  }
  const result = await db.donationsImportDonationsSave(userId, body.targetId, body.key, body.records)
  if ('error' in result) return c.json({ error: result.error }, result.status)
  return c.json(result)
}
