import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../http'

/** Active people of the company (names and roles), for member pickers. */
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimPeople(userIdOf(c)))
