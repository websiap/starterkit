import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/bimbel/http'

/** "Jadwal saya": the signed-in teacher's week across branches. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelMySchedule(userId(c)))
