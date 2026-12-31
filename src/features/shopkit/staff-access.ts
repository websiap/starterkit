// Hak akses staf in the Worker: the plugin's `adminAccess` answer, and the checks a route makes beyond its path.
import type { Context } from 'hono'
import type { AuthUser } from '@/features/auth/contract'
import { database } from '@/server/db'
import type { AdminRequest } from '@/server/plugin'
import type { Env } from '@/server/types'
import type { Product } from './contract'
import type { AdminOrder } from './order'
import { can, NO_ACCESS_TEXT, routeAllowed, type Access, type Permission } from './permissions'

export const NO_ACCESS = NO_ACCESS_TEXT

export async function adminAccess(env: Cloudflare.Env, user: AuthUser, { method, path }: AdminRequest): Promise<string | null> {
  return routeAllowed(await database(env).shopkitStaffAccess(user.id) as Access, method, path) ? null : NO_ACCESS
}

export const accessOf = async (c: Context<Env>) => await database(c.env).shopkitStaffAccess(c.get('user').id) as Access
/** For a route whose permission depends on more than its path: the refusal to return, or null with every one of `all`. */
export async function refuse(c: Context<Env>, ...all: Permission[]) {
  const access = await accessOf(c)
  return all.every((p) => can(access, p)) ? null : c.json({ error: NO_ACCESS }, 403)
}

/** Without `product.cost`, staff get products and orders without cost prices and profit. */
export const productFor = <P extends Pick<Product, 'priceRules'>>(access: Access, product: P): P =>
  can(access, 'product.cost') ? product : { ...product, priceRules: product.priceRules.map((r) => ({ ...r, cost: null })) }
export const orderFor = (access: Access, order: AdminOrder): AdminOrder => {
  const out = can(access, 'product.cost') ? order : { ...order, items: order.items.map((i) => ({ ...i, cost: null })), profit: { total: 0, missingCost: order.items.length } }
  if (can(access, 'affiliate.view') || !('affiliate' in out)) return out
  const { affiliate: _, ...rest } = out
  return rest
}
