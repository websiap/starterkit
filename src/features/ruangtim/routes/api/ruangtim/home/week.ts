import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../../http'

/** "Rencana minggu ini" (leaders): each member of my rooms with their open cards due this week. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimWeekPlan(userIdOf(c)))
