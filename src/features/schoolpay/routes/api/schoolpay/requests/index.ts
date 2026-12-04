import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { checkFile, privateKey } from '@/features/schoolpay/files'
import { reply, search, userId } from '@/features/schoolpay/http'

/** Staff: every transfer request (q, status, sort, page). A guardian: their own. */
export const GET: Handler<Env> = async (c) => reply(c, await database(c.env).schoolpayRequestList(userId(c), search(c)))

/** multipart/form-data: `file` (a photo or PDF), `studentId`, `methodId`, `lineIds` (comma-separated), `note`. */
export const upload = { maxSize: 11 * 1024 * 1024 }

// Stores the proof in the private bucket, then records the request. A refused request removes the object again, so
// nothing unreferenced stays behind on the normal path (as usecase/donations).
export const POST: Handler<Env> = async (c) => {
  const form = await c.req.formData()
  const file = await checkFile(form.get('file'))
  if ('error' in file) return c.json({ error: file.error }, file.status)
  const field = (name: string) => { const value = form.get(name); return typeof value === 'string' ? value : '' }
  const input = { studentId: Number(field('studentId')), methodId: Number(field('methodId')), note: field('note'), lineIds: field('lineIds').split(',').filter(Boolean).map(Number) }
  const key = privateKey()
  await c.env.PRIVATE_FILES.put(key, file.bytes, { httpMetadata: { contentType: file.type } })
  try {
    const result = await database(c.env).schoolpayRequestCreate(userId(c), input, { key, type: file.type, size: file.size })
    if ('error' in result) await c.env.PRIVATE_FILES.delete(key)
    return reply(c, result, 201)
  } catch (error) {
    await c.env.PRIVATE_FILES.delete(key)
    throw error
  }
}
