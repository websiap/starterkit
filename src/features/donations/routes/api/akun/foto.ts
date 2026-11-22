import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { checkFile, publicKey } from '@/features/donations/files'

// The member's own profile photo (DESIGN §2, made possible by the asset store): a public image of at most 5 MB,
// staged into the public bucket, then attached to the member's party — which claims the previous photo for the
// cleanup job. A refused attachment deletes the bytes again.
export const upload = { maxSize: 6 * 1024 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const file = await checkFile((await c.req.formData()).get('file'), false)
  if ('error' in file) return c.json({ error: file.error }, file.status)
  const key = publicKey()
  await c.env.PUBLIC_FILES.put(key, file.bytes, { httpMetadata: { contentType: file.type } })
  const meta = { purpose: 'profile-photo', contentType: file.type, size: file.size, sha256: file.sha256, key }
  try {
    const result = await database(c.env).donationsAttachProfilePhoto(c.get('user').id, meta)
    if ('error' in result) { await c.env.PUBLIC_FILES.delete(key); return c.json({ error: result.error }, result.status) }
    return c.json({ photo: result.path })
  } catch (error) {
    await c.env.PUBLIC_FILES.delete(key)
    throw error
  }
}
