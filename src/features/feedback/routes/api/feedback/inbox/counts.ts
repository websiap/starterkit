import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** Conversations waiting for an unread reply (Perlu dibalas), in total and per product: the top-bar, product card, and workspace badges. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).feedbackInboxCounts())
