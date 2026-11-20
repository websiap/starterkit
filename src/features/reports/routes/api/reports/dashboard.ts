import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { reply } from '@/features/ledger/http'

/** What the home page shows besides the plugins' cards: profit this month and last, twelve months, due soon, recent activity. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).reportsDashboard())
