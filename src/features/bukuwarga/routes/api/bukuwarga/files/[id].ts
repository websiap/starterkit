import type { Handler } from 'hono'
import { parseId } from '@/features/bukuwarga/contract'
import { photoResponse } from '@/features/bukuwarga/file-store'
import { officerId } from '@/features/bukuwarga/http'
import { database } from '@/server/db'
import type { Env } from '@/server/types'

/** Public only so that someone signed out gets the same 404 as an officer who may not see the photo (TC-14). */
export const access = 'public'

export const GET: Handler<Env> = async (c) => photoResponse(c, await database(c.env).bukuwargaFile(await officerId(c), parseId(c.req.param('id')) ?? 0))
