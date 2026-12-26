import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { publicBrand } from '@/features/infaqlink/brand'

/** What a donation page needs: the brand, the amounts, and where `?id=` (a material) or `?link=` may lead. */
export const GET: Handler<Env> = async c => {
  const db = database(c.env)
  const [brand, gate, target] = await Promise.all([
    db.infaqlinkBrand(), db.infaqlinkGateSettings(), db.infaqlinkGateTarget({ linkId: c.req.query('id') ?? null, link: c.req.query('link') ?? null }),
  ])
  return c.json({ brand: publicBrand(brand), gate, target })
}

// Anonymous donors call this: no session (src/server/routes.ts).
export const access = 'public'
