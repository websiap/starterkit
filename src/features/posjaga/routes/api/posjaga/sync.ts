import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { MAX_OPS, UUID, checkOp } from '@/features/posjaga/contract'
import { otherAccount } from '@/features/posjaga/http'

/** `{ user_id, ops }`: applies an officer's operations in order and answers one result for each. */
export const POST: Handler<Env> = async (c) => {
  const input = await jsonInput(c)
  if (!input || !Array.isArray(input.ops) || !input.ops.length || input.ops.length > MAX_OPS) return c.json({ error: `Kirim 1 sampai ${MAX_OPS} operasi.` }, 400)
  const refused = otherAccount(c, input.user_id)
  if (refused) return refused
  const ids = input.ops.map((op: unknown) => (op as { op_id?: unknown } | null)?.op_id)
  if (ids.some((id) => typeof id !== 'string' || !UUID.test(id)) || new Set(ids).size !== ids.length) return c.json({ error: 'ID operasi tidak valid.' }, 400)
  const ops = input.ops.map((raw: unknown, index) => {
    const op = checkOp(raw)
    return typeof op === 'string' ? { op_id: ids[index] as string, error: op } : { op }
  })
  return c.json({ results: await database(c.env).posjagaSync(c.get('user').id, ops) })
}
