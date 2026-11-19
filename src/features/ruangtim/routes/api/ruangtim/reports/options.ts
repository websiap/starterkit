import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../../http'

/** Whom I may see a report of, the rooms to filter by, and whether I see the team view. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimReportOptions(userIdOf(c)))
