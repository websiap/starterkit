import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

// GET /api/admin/installations: the most recent installations of all members, and how many run each version.
export const GET: Handler<Env> = async c => c.json(await database(c.env).installerAllInstallations(500))
