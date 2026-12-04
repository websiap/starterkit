import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { dateValue } from '@/features/schoolpay/contract'
import { reply, userId } from '@/features/schoolpay/http'

/** Setoran kasir: `?tanggal=` (today by default). */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayDailyCash(userId(c), dateValue(c.req.query('tanggal'))))
