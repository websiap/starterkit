import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../../http'

/** Beranda's sources besides tasks: unanswered mentions and replies, unread announcements, unread chats. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimHome(userIdOf(c)))
