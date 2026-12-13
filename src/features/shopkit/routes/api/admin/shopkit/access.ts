import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { accessOf } from '@/features/shopkit/staff-access'

/** What the signed-in staff account may do; the admin hides the rest. */
export const GET: Handler<Env> = async (c) => c.json(await accessOf(c))
