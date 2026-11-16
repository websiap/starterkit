import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** GET: every merchant's invoices as a list page (q, sort, page, size, status, source, merchant). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).gbListAllInvoices(new URL(c.req.url).search))
