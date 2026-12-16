import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { readOrderFilter } from '@/features/kios/order'

/** /admin/pesanan's list: `?tab=&q=&product=&from=&to=&page=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosListOrders(readOrderFilter(new URL(c.req.url).searchParams)))
