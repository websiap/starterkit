import type { Handler } from 'hono'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** The published timetable of the active term (`Published`), or null: for everyone who is signed in. */
export const GET: Handler<Env> = async c => c.body(await database(c.env).jadwalPublished() ?? 'null', 200, { 'Content-Type': 'application/json' })
