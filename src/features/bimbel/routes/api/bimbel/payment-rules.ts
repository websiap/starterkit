import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { body, reply, userId } from '@/features/bimbel/http'

/** Transfers, balance and late fee: the options of the dialog `Transfer & denda` (central admin). */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelPaymentRules(userId(c)))

/** `PaymentRules`: saves all of them. */
export const PUT: Handler<Env> = async (c) => {
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).bimbelPaymentRulesSave(userId(c), input))
}
