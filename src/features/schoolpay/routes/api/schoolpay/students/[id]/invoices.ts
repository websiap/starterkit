import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { badId, body, idParam, reply, userId } from '@/features/schoolpay/http'

export const GET: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  return reply(c, await database(c.env).schoolpayStudentInvoices(userId(c), id))
}

/** `{ typeIds }`: creates the invoices of types the student is missing this year ("belum ditagih"). Bendahara only. */
export const POST: Handler<Env> = async (c) => {
  const id = idParam(c)
  if (id === null) return badId(c)
  const input = await body(c)
  if (input instanceof Response) return input
  return reply(c, await database(c.env).schoolpayStudentInvoiceMissing(userId(c), id, input), 201)
}
