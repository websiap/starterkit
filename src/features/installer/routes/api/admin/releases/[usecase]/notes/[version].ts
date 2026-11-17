import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { APP_LIMITS, USECASE, VERSION } from '../../../../../../contract'
import { readRelease } from '../../../../../../releases'

// PUT /api/admin/releases/:usecase/notes/:version {notes}: what changed in that version, shown to members who can
// upgrade to it. Empty notes remove them.
export const PUT: Handler<Env> = async c => {
  const { usecase = '', version = '' } = c.req.param()
  if (!USECASE.test(usecase) || !VERSION.test(version) || !await readRelease(c.env.RELEASES, usecase, version)) return c.json({ error: 'Rilis tidak ditemukan.' }, 404)
  const notes = (await jsonInput(c))?.notes
  if (typeof notes !== 'string' || notes.trim().length > APP_LIMITS.notes) return c.json({ error: `Catatan rilis maksimal ${APP_LIMITS.notes} karakter.` }, 400)
  await database(c.env).installerSaveNotes(usecase, version, notes.trim())
  return c.json({ saved: true })
}
