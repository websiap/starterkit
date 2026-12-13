import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { LeadStatus } from '@/features/sapabot/contract'

const VALID_STATUSES: LeadStatus[] = ['new', 'contacted', 'sold', 'lost']

export const PATCH: Handler<Env> = async (c) => {
  const id = c.req.param('id') ?? ''
  const body = (await c.req.json().catch(() => null)) as { status?: unknown } | null
  const status = typeof body?.status === 'string' ? (body.status as LeadStatus) : null
  if (!status || !VALID_STATUSES.includes(status)) {
    return c.json({ error: 'Status prospek tidak valid.' }, 400)
  }
  const ok = await database(c.env).sapabotUpdateLeadStatus(id, status)
  if (!ok) return c.json({ error: 'Prospek tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}

export const DELETE: Handler<Env> = async (c) => {
  const ok = await database(c.env).sapabotDeleteLead(c.req.param('id') ?? '')
  if (!ok) return c.json({ error: 'Prospek tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
