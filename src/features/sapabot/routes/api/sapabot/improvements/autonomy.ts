import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'

/** What runs at night, when, and how far it goes on its own: the owner pays for it and answers for it. */
export const PUT: Handler<Env> = async (c) => {
  if (c.get('user').role !== 'admin') return c.json({ error: 'Hanya Pemilik yang bisa mengubah ini.' }, 403)
  const body = (await c.req.json().catch(() => null)) as { level?: unknown; nightlyAnalysis?: unknown; nightlyHourWib?: unknown } | null
  const db = database(c.env)
  if (body?.nightlyAnalysis !== undefined) {
    if (typeof body.nightlyAnalysis !== 'boolean') return c.json({ error: 'Pilih nyala atau mati untuk analisis malam.' }, 400)
    await db.sapabotSetNightlyAnalysis(body.nightlyAnalysis, c.get('user')?.id ?? null)
  }

  if (body?.level === 'copilot' || body?.level === 'manual') {
    await db.sapabotSetAutonomy(body.level)
  }

  let schedule = await db.sapabotNightlySchedule()
  if (body?.nightlyHourWib !== undefined) {
    const hour = Number(body.nightlyHourWib)
    if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
      return c.json({ error: 'Jam jadwal harus antara 0 hingga 23 (WIB).' }, 400)
    }
    schedule = await db.sapabotSetNightlyHour(hour)
  } else {
    await db.sapabotEnsureJobs()
    schedule = await db.sapabotNightlySchedule()
  }

  const autonomy = await db.sapabotGetAutonomy()
  return c.json({ ok: true, autonomy, ...schedule })
}
