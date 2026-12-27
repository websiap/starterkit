import { database } from '@/server/db'
import { ownerOnly } from '@/features/sapabot/owner-only'

export const POST = ownerOnly('menghapus aturan bot', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { lesson?: unknown } | null
  const target = typeof body?.lesson === 'string' ? body.lesson : ''
  const db = database(c.env)
  const lessons = (await db.sapabotGetLessons()).filter(l => l !== target)
  await db.sapabotSaveLessons(lessons)
  return c.json({ ok: true, lessons })
})
