import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { checkFile, publicKey } from '@/features/donations/files'

// A story image (prototype app-workspace.html): a public image of at most 5 MB, staged into the public bucket under
// a random immutable key. The editor inserts the returned /media/ path; the story save attaches the asset, and an
// image no story names anymore is claimed for the cleanup job. A refused registration deletes the bytes again, so
// nothing unreferenced stays behind on the normal path.
export const upload = { maxSize: 6 * 1024 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const file = await checkFile((await c.req.formData()).get('file'), false)
  if ('error' in file) return c.json({ error: file.error }, file.status)
  const key = publicKey()
  await c.env.PUBLIC_FILES.put(key, file.bytes, { httpMetadata: { contentType: file.type } })
  const meta = { purpose: 'campaign-story', contentType: file.type, size: file.size, sha256: file.sha256, key }
  try {
    const asset = await database(c.env).donationsStageAsset(c.get('user').id, meta)
    if ('error' in asset) { await c.env.PUBLIC_FILES.delete(key); return c.json({ error: asset.error }, asset.status) }
    return c.json({ path: asset.path })
  } catch (error) {
    await c.env.PUBLIC_FILES.delete(key)
    throw error
  }
}
