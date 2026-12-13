import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { digitalUpload, storeDigitalFile } from '@/features/shopkit/media'

export const upload = digitalUpload

/** Stores a digital product's file (multipart field `file`), private until a paid order downloads it. */
export const POST: Handler<Env> = async (c) => {
  const stored = await storeDigitalFile(c)
  return 'error' in stored ? stored.error : c.json(stored, 201)
}
