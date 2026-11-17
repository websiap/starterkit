import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import type { Catalog } from '../../../contract'
import { latestReleases } from '../../../releases'

// GET /api/releases: the apps the installer offers (the latest listed release of each usecase).
export const access = 'public'

export const GET: Handler<Env> = async c => c.json({ releases: await latestReleases(c.env.RELEASES) } satisfies Catalog)
