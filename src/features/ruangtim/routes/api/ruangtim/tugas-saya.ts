import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../http'

/** My open cards and checklist items across rooms. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimMyWork(userIdOf(c)))
