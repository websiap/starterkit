import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** The products staff work on, for the product list and workspace (archived ones left out). */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).feedbackProductSummaries())
