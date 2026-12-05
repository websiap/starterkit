import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/schoolpay/http'

/** The browser's seed finished: the sample data is complete. */
export const POST: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayDemoFinish(userId(c)))
