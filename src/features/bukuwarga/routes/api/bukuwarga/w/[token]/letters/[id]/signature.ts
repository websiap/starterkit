import type { Handler } from 'hono'
import { parseId } from '@/features/bukuwarga/contract'
import { photoResponse } from '@/features/bukuwarga/file-store'
import { houseSession } from '@/features/bukuwarga/resident-http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

export const access = 'public'

export const GET: Handler<Env> = async (c) => photoResponse(c, await database(c.env).bukuwargaHouseFile(c.req.param('token')!, await houseSession(c), 'letter', parseId(c.req.param('id')) ?? 0))
