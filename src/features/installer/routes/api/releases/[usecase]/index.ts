import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { USECASE } from '../../../../contract'
import { offerOf } from '../../../../releases'

// GET /api/releases/:usecase: the offered release of one usecase, listed or not. A hidden app cannot be installed
// anew, but members who run it still upgrade to what an admin offers (the installer opens it from Aplikasi saya).
export const GET: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  const missing = () => c.json({ error: 'Aplikasi tidak tersedia.' }, 404)
  if (!USECASE.test(usecase)) return missing()
  const settings = await database(c.env).installerGetApp(usecase)
  const notes = settings?.offered_version ? (await database(c.env).installerAllNotes())[usecase]?.[settings.offered_version] ?? null : null
  const offer = settings ? await offerOf(c.env.RELEASES, settings, notes) : null
  return offer ? c.json(offer) : missing()
}
