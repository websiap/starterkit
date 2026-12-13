import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { searchOf } from '@/features/posjaga/http'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).posjagaReports(c.get('user').id, searchOf(c)))
