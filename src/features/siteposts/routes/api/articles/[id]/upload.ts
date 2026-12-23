import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { actorOf, routeId } from '@/features/sites/http'
import { ARTICLE_LIMITS, ARTICLE_MESSAGES, isArticleImage } from '@/features/siteposts/article'
import { articleNotFound } from '@/features/siteposts/http'

/**
 * multipart/form-data: `file`, the JPEG the browser made of the chosen picture. Apart from image.ts, whose DELETE has no form:
 * a route that takes uploads refuses every other write.
 */
export const upload = { maxSize: ARTICLE_LIMITS.image + 64 * 1024 }

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('')

export const PUT: Handler<Env> = async c => {
  const id = routeId(c)
  if (id === null) return articleNotFound(c)
  const file = (await c.req.formData().catch(() => null))?.get('file')
  if (!(file instanceof File) || file.size > ARTICLE_LIMITS.image) return c.json({ error: ARTICLE_MESSAGES.badImage }, 400)
  const data = new Uint8Array(await file.arrayBuffer())
  if (!isArticleImage(data)) return c.json({ error: ARTICLE_MESSAGES.badImage }, 400)
  const result = await database(c.env).sitepostsArticleSetImage(actorOf(c), id, { data, sha256: hex(await crypto.subtle.digest('SHA-256', data)) })
  if (!result) return articleNotFound(c)
  return 'error' in result ? c.json(result, 409) : c.json(result)
}
