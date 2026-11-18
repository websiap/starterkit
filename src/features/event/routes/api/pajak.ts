import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The organizer's taxes and fees (the ticket sheet lists them). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).eventTaxFees())
