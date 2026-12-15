import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET = async (c: Context<Env>) => c.json(await database(c.env).vaultkitStatus(c.get('user').id))
