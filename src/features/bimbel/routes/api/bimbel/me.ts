import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { userId } from '@/features/bimbel/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).bimbelMe(userId(c)))
