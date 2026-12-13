import type { Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import { isPlainObject, LIMITS, type JsonObject, type StepInput } from '@/features/flowkit/contract'

const parseId = (raw: string | undefined) => {
  const n = Number(raw)
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

function parseStepPatch(raw: unknown): Partial<StepInput> | null {
  if (!isPlainObject(raw)) return null
  const out: Partial<StepInput> = {}
  if (raw.app_key !== undefined) {
    if (typeof raw.app_key !== 'string' || !/^[a-z0-9-]{1,64}$/.test(raw.app_key)) return null
    out.app_key = raw.app_key
  }
  if (raw.action_key !== undefined) {
    if (typeof raw.action_key !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(raw.action_key)) return null
    out.action_key = raw.action_key
  }
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string') return null
    const name = raw.name.trim()
    if (name.length > LIMITS.stepName) return null
    out.name = name
  }
  if (raw.connection_id !== undefined) {
    if (raw.connection_id === null) out.connection_id = null
    else if (typeof raw.connection_id === 'number' && Number.isSafeInteger(raw.connection_id) && raw.connection_id > 0) out.connection_id = raw.connection_id
    else return null
  }
  if (raw.parameters !== undefined) {
    if (!isPlainObject(raw.parameters)) return null
    if (JSON.stringify(raw.parameters).length > LIMITS.parametersBytes) return null
    out.parameters = raw.parameters as JsonObject
  }
  return out
}

export const PATCH: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const flowId = parseId(c.req.param('id'))
  const stepId = parseId(c.req.param('stepId'))
  if (!flowId || !stepId) return c.json({ error: 'Langkah tidak ditemukan.' }, 404)
  const patch = parseStepPatch(await c.req.json().catch(() => null))
  if (!patch) return c.json({ error: 'Perubahan langkah tidak valid.' }, 400)
  const result = await database(c.env).flowkitUpdateStep(user.id, flowId, stepId, patch)
  if ('error' in result) return c.json({ error: result.error }, result.status as ContentfulStatusCode)
  return c.json({ step: result.step })
}

export const DELETE: Handler<Env> = async (c) => {
  const user = c.get('user')!
  const flowId = parseId(c.req.param('id'))
  const stepId = parseId(c.req.param('stepId'))
  if (!flowId || !stepId) return c.json({ error: 'Langkah tidak ditemukan.' }, 404)
  const deleted = await database(c.env).flowkitDeleteStep(user.id, flowId, stepId)
  if (!deleted) return c.json({ error: 'Langkah tidak ditemukan.' }, 404)
  return c.json({ ok: true })
}
