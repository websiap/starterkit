import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** "Kursus saya": the member's courses with progress. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).lmsMyCourses(c.get('user').id))
