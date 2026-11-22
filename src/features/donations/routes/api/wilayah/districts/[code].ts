import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { wilayahHandler } from '@/features/donations/wilayah'

// Indonesian regions (INVENTORY 9.9): districts of one parent, through the cached wilayah.id proxy.
export const GET: Handler<Env> = wilayahHandler('districts')
