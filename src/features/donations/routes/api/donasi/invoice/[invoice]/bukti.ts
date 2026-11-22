import { getCookie } from 'hono/cookie'
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { sessionToken } from '@/features/auth/http'
import { checkFile, privateKey } from '@/features/donations/files'
import { INVOICE_COOKIE } from '@/features/donations/invoice'

/** multipart/form-data: `file` (a photo or PDF, at most 10 MB) and an optional `note`. */
export const upload = { maxSize: 11 * 1024 * 1024 }
export const access = 'public'

// Stores a transfer proof in the private bucket, then registers and attaches it to the donation. A refused
// attachment removes the object again, so nothing unreferenced stays behind on the normal path. The proof is
// evidence for the CS member who confirms the donation; it never settles anything.
export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData()
  const file = await checkFile(form.get('file'), true)
  if ('error' in file) return c.json({ error: file.error }, file.status)
  const noteField = form.get('note')
  const note = typeof noteField === 'string' ? noteField.trim().slice(0, 500) : ''
  const key = privateKey()
  await c.env.PRIVATE_FILES.put(key, file.bytes, { httpMetadata: { contentType: file.type }, sha256: file.sha256 })
  try {
    const auth = await database(c.env).authStatus(sessionToken(c))
    const result = await database(c.env).donationsAttachDonationProof(
      c.req.param('invoice')!, getCookie(c, INVOICE_COOKIE) ?? null, auth?.user?.id ?? null,
      { key, type: file.type, size: file.size, sha256: file.sha256 }, note)
    if ('error' in result) { await c.env.PRIVATE_FILES.delete(key); return c.json({ error: result.error }, result.status) }
    return c.json(result, 200, { 'Cache-Control': 'private, no-store' })
  } catch (error) {
    await c.env.PRIVATE_FILES.delete(key)
    throw error
  }
}
