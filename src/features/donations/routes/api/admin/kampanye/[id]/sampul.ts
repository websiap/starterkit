import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { checkFile, publicKey } from '@/features/donations/files'

// The campaign's cover (prototype app-workspace.html): a public image of at most 5 MB, staged into the public
// bucket, then attached to the campaign — which claims the previous cover for the cleanup job.
export const upload = { maxSize: 6 * 1024 * 1024 }

export const POST: Handler<Env> = async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isSafeInteger(id) || id <= 0) return c.json({ error: 'Input tidak valid.' }, 400)
  const file = await checkFile((await c.req.formData()).get('file'), false)
  if ('error' in file) return c.json({ error: file.error }, file.status)
  const key = publicKey()
  await c.env.PUBLIC_FILES.put(key, file.bytes, { httpMetadata: { contentType: file.type } })
  const meta = { purpose: 'campaign-cover', contentType: file.type, size: file.size, sha256: file.sha256, key }
  const result = await database(c.env).donationsAttachCampaignCover(c.get('user').id, id, meta)
  if ('error' in result) { await c.env.PUBLIC_FILES.delete(key); return c.json({ error: result.error }, result.status) }
  return c.json({ cover: result.path })
}
