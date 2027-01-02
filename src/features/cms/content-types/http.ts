// The request and refusals of the type form routes.
import type { Context } from 'hono'
import type { Env } from '@/server/types'
import type { DefinitionError } from './contract'
import type { TypeSave } from './form'

export async function readSave(c: Context<Env>): Promise<TypeSave | null> {
  const body = await c.req.json().catch(() => null) as { definition?: unknown; schemaVersion?: unknown; token?: unknown } | null
  if (!body || typeof body !== 'object' || !Number.isSafeInteger(body.schemaVersion) || (body.schemaVersion as number) < 0) return null
  return { definition: body.definition, schemaVersion: body.schemaVersion as number, ...(typeof body.token === 'string' ? { token: body.token } : {}) }
}

export const BAD_SAVE = { error: 'Kirim definition dan schemaVersion yang dibuka.' }

export const formRefusal = (c: Context<Env>, refusal: { errors: DefinitionError[] } | { conflict: string } | { blocked: string }) =>
  'errors' in refusal ? c.json({ error: refusal.errors[0]?.message ?? 'Periksa isian yang ditandai.', errors: refusal.errors }, 400)
    : c.json({ error: 'conflict' in refusal ? refusal.conflict : refusal.blocked }, 409)
