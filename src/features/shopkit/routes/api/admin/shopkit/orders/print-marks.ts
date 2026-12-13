import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { invalidRequest } from '@/features/shopkit/http'
import { isPrintKind, PRINT_MAX } from '@/features/shopkit/order'
import { database } from '@/server/db'

/** Tandai Sudah/Belum Print: `{ numbers, kind, printed }`. */
export const POST: Handler<Env> = async (c) => {
  const body = await jsonInput(c) as { numbers?: unknown; kind?: unknown; printed?: unknown } | null
  const numbers = Array.isArray(body?.numbers) ? body.numbers.filter((n): n is string => typeof n === 'string' && n.length <= 40) : []
  if (!numbers.length || numbers.length > PRINT_MAX || !isPrintKind(body?.kind) || typeof body.printed !== 'boolean') return invalidRequest(c)
  return c.json(await database(c.env).shopkitMarkPrinted(numbers, body.kind, body.printed))
}
