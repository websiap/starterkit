import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { readReviewFilter } from '@/features/kios/review'

/** /admin/ulasan's list: `?tab=&product=&rating=&page=`. */
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).kiosListReviews(readReviewFilter(new URL(c.req.url).searchParams)))
