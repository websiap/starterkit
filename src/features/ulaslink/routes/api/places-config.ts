import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { PublicSettings } from '@/features/settings/contract'
import { database } from '@/server/db'
import { mapsApiKey } from '@/features/ulaslink/maps'

export const GET: Handler<Env> = async c =>
  c.json({ apiKey: mapsApiKey(await database(c.env).publicSettings() as PublicSettings, c.env) })
