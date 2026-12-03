import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { userId } from '@/features/schoolpay/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).schoolpayMe(userId(c)))
