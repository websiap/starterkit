import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply, userId } from '@/features/bimbel/http'

/** "Siswa saya": the signed-in teacher's students (no parent phone, no billing). */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).bimbelMyStudents(userId(c)))
