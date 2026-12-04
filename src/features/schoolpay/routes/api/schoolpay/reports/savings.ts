import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/schoolpay/http'

/** Savings balances per class and student. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpaySavingsBalances(userId(c)))
