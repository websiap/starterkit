import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

export const GET: Handler<Env> = async c => {
  const publicSettings = database(c.env).publicSettings() as Record<string, unknown>
  const settingKey = publicSettings['ulaslink.googleMapsApiKey']
  const apiKey = typeof settingKey === 'string' && settingKey.trim()
    ? settingKey.trim()
    : c.env.GOOGLE_MAPS_API_KEY || null

  return c.json({
    apiKey,
  })
}
