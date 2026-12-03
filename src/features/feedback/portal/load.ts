import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import type { Product } from '../contract'
import { portalProduct, type PortalData } from './Document'

/**
 * The live product of a portal page (`:slug`) and the data every page's client entry needs ("Kirim masukan" lists the
 * public boards). Null for a missing or archived product: the page answers 404.
 */
export async function loadPortal(c: Context<Env>): Promise<{ product: Product; data: (page: PortalData['page'], extra?: Partial<PortalData>) => PortalData } | null> {
  const db = database(c.env)
  const product = await db.feedbackPublicProduct(c.req.param('slug') ?? '')
  if (!product) return null
  const boards = await db.feedbackPublicBoards(product.id)
  return {
    product,
    data: (page, extra = {}) => ({ product: portalProduct(product), boards: boards.map(({ id, name, accepts_posts }) => ({ id, name, accepts_posts })), page, ...extra }),
  }
}
