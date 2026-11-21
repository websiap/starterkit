import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { VERIFICATION_SLOTS } from '@/features/donations/contract'
import { checkFile, privateKey } from '@/features/donations/files'

/** multipart/form-data: `slot` and `file`, a photo of at most 5 MB. */
export const upload = { maxSize: 6 * 1024 * 1024 }

// Stores a verification photo in the private bucket, then records and attaches it. A refused attachment removes the
// object again, so nothing unreferenced stays behind on the normal path.
export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData()
  const spec = VERIFICATION_SLOTS.find(entry => entry.slot === form.get('slot'))
  if (!spec) return c.json({ error: 'Jenis dokumen tidak dikenal.' }, 400)
  const file = await checkFile(form.get('file'), false)
  if ('error' in file) return c.json({ error: file.error }, file.status)
  const key = privateKey()
  await c.env.PRIVATE_FILES.put(key, file.bytes, { httpMetadata: { contentType: file.type }, sha256: file.sha256 })
  try {
    const result = await database(c.env).donationsAttachVerificationDocument(c.get('user').id, spec.slot, { key, type: file.type, size: file.size, sha256: file.sha256 })
    if ('error' in result) { await c.env.PRIVATE_FILES.delete(key); return c.json({ error: result.error }, result.status) }
    return c.json({ verification: result })
  } catch (error) {
    await c.env.PRIVATE_FILES.delete(key)
    throw error
  }
}
