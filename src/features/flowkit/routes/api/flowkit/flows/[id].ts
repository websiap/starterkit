import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { FLOW_STATUSES, isPlainObject, LIMITS, type FlowInput, type FlowStatus } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

function parseFlowPatch(raw: unknown): Partial<FlowInput> | null {
  if (!isPlainObject(raw)) return null
  const out: Partial<FlowInput> = {}
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string') return null
    const name = raw.name.trim()
    if (!name || name.length > LIMITS.flowName) return null
    out.name = name
  }
  if (raw.folder_id !== undefined) {
    if (raw.folder_id === null) out.folder_id = null
    else if (typeof raw.folder_id === 'number' && Number.isSafeInteger(raw.folder_id) && raw.folder_id > 0) out.folder_id = raw.folder_id
    else return null
  }
  if (raw.status !== undefined) {
    if (typeof raw.status === 'string' && (FLOW_STATUSES as readonly string[]).includes(raw.status)) out.status = raw.status as FlowStatus
    else return null
  }
  if (raw.hook_secret !== undefined) {
    if (raw.hook_secret === null || raw.hook_secret === '') out.hook_secret = null
    else if (typeof raw.hook_secret === 'string' && raw.hook_secret.length <= LIMITS.hookSecretMax) out.hook_secret = raw.hook_secret
    else return null
  }
  return out
}

export const GET: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  const flow = await database(c.env).flowkitGetFlow(user.id, id)
  if (!flow) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  return c.json({ flow })
}

export const PATCH: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  const patch = parseFlowPatch(await c.req.json().catch(() => null))
  if (!patch) return c.json({ error: 'Perubahan alur tidak valid.' }, 400)
  const result = await database(c.env).flowkitUpdateFlow(user.id, id, patch)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ flow: result.flow })
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const id = parseId(c.req.param('id'))
  if (!id) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  const deleted = await database(c.env).flowkitDeleteFlow(user.id, id)
  if (!deleted) return c.json({ error: 'Alur tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
