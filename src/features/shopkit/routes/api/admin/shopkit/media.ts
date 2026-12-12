import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { imageUpload, storeImage } from '@/features/shopkit/media'

export const upload = imageUpload

/** Stores one image (multipart field `file`) and answers its key, served at /media/:key. */
export const POST: Handler<Env> = async (c) => {
  const stored = await storeImage(c)
  return 'error' in stored ? stored.error : c.json(stored, 201)
}
