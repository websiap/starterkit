import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Every zone of every account, from the snapshot, with record counts. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cfdnsZones())
