import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { Catalog } from '../../../contract'
import { catalog } from '../../../releases'

// GET /api/releases: the apps members can install (published by an admin). Public: the landing page lists them too.
export const access = 'public'

export const GET: Handler<Env> = async c => c.json({ releases: await catalog(c.env.RELEASES, await database(c.env).installerListApps()) } satisfies Catalog)
