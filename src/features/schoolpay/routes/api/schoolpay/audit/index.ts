import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, search, userId } from '@/features/schoolpay/http'

export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayAuditList(userId(c), search(c)))
