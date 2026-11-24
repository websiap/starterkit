import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/bimbel/http'

/** The signed-in teacher's own month: totals and a line per day. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelMyAttendance(userId(c), c.req.query('bulan') ?? null))
