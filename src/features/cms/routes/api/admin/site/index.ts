import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { SiteSettings } from '@/features/cms/site/contract'
import { database } from '@/server/db'

// The menus, the home page, and what both can point to.
export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cmsSiteSettings() as SiteSettings)
