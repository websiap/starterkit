import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'
import { VISITOR_LIMITS, bad, productMissing, tooMany, visitorAllowed, visitorContext } from '@/features/feedback/http'
import { productSsoSecret, verifySsoToken } from '@/features/feedback/sso'

export const access = 'public'

/**
 * `{ token }`: the product's signed SSO token (HS256, `aud` = slug, `exp` at most 10 minutes ahead). Binds this
 * browser to that user; what the browser did as a guest moves to them.
 */
export const POST: Handler<Env> = async (c) => {
  const context = await visitorContext(c, true)
  if (context instanceof Response) return context
  const { product, tokenHash } = context
  const token = (await jsonInput(c))?.token
  if (typeof token !== 'string' || !token) return bad(c, 'Token SSO kosong.')
  if (!await visitorAllowed(c, product.id, tokenHash!, 'identify', ...VISITOR_LIMITS.identify)) return tooMany(c)
  const secret = await productSsoSecret(c.env, product.id)
  if (!secret) return c.json({ error: 'SSO belum diatur untuk produk ini.', code: 'sso-off' }, 409)
  const verified = await verifySsoToken(token, secret, product.slug)
  if ('refused' in verified) return c.json({ error: 'Token SSO tidak sah atau kedaluwarsa.', code: verified.refused }, 401)
  const result = await database(c.env).feedbackIdentify(product.id, tokenHash!, verified.claims)
  return result ? c.json(result) : productMissing(c)
}
