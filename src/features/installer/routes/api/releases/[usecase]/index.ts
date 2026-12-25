import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { USECASE } from '../../../../contract'
import { offerDetail } from '../../../../releases'

// GET /api/releases/:usecase: the offered release of one usecase, listed or not. A hidden app cannot be installed
// anew, but members who run it still upgrade to what an admin offers (the installer opens it from Aplikasi saya), and
// read what every version on the way changed.
export const GET: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  const missing = () => c.json({ error: 'Aplikasi tidak tersedia.' }, 404)
  if (!USECASE.test(usecase)) return missing()
  const db = database(c.env)
  const [settings, notes] = await Promise.all([db.installerGetApp(usecase), db.installerAllNotes()])
  const offer = settings ? await offerDetail(c.env.RELEASES, settings, notes[usecase]) : null
  return offer ? c.json(offer) : missing()
}
