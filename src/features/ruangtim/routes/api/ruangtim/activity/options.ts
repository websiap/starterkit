import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../../http'

/** People and rooms for the Aktivitas filters (leaders). */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimActivityOptions(userIdOf(c)))
