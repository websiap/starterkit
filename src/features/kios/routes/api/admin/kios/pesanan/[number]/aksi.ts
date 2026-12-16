import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { orderAnswer, originOf } from '@/features/kios/http'
import { ORDER_ACTIONS, type OrderAction } from '@/features/kios/order'

/** `{ action: 'confirm' | 'reject' | 'cancel' | 'resend' }` → the order's detail. */
export const POST: Handler<Env> = async (c) => {
  const action = (await jsonInput(c))?.action
  if (!ORDER_ACTIONS.includes(action as OrderAction)) return c.json({ error: 'Aksi tidak dikenal.' }, 400)
  return orderAnswer(c, await database(c.env).kiosOrderAction(c.req.param('number') ?? '', action as OrderAction, originOf(c)))
}
