import type { Handler } from 'hono'
import type { Env } from '@/server/types'

export const GET: Handler<Env> = async c => {
  return c.json({
    apiKey: c.env.GOOGLE_MAPS_API_KEY || null,
  })
}
