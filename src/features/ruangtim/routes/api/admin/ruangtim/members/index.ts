import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { answer, userIdOf } from '../../../../../http'

// Anggota: the company's people, as a list page (search, role and status filters, sort).
export const GET: Handler<Env> = async c => answer(c, await database(c.env).ruangtimListMembers(userIdOf(c), new URL(c.req.url).search))
