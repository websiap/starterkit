import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../../http'

/** "Tandai semua selesai": notifications and announcements read; tasks stay as they are. */
export const POST: Handler<Env> = async c => answer(c, await database(c.env).ruangtimHomeDone(userIdOf(c)))
