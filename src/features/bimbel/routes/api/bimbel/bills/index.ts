import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, search, userId } from '@/features/bimbel/http'

/** `?bulan=YYYY-MM&cabang=&status=&q=`: the bills of a month. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelBillList(userId(c), search(c)))
