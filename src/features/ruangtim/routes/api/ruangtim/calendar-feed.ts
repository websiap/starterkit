import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { newToken } from '../../../tokens'
import { answer, originOf, userIdOf } from '../../../http'

/** Whether I have a calendar feed (its link is shown only when made). */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimCalendarFeedStatus(userIdOf(c)))

/** Makes a new private feed link; the old one stops working. Answers `{ url }`, shown once. */
export const POST: Handler<Env> = async c => {
  const token = await newToken()
  const result = await database(c.env).ruangtimSetCalendarFeed(userIdOf(c), token.hash)
  if ('error' in result) return answer(c, result)
  return c.json({ url: `${originOf(c)}/cal/${token.raw}.ics` })
}

/** Turns the feed off. */
export const DELETE: Handler<Env> = async c => answer(c, await database(c.env).ruangtimSetCalendarFeed(userIdOf(c), null))
