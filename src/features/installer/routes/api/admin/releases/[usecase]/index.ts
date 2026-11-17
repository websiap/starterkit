import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAppInput, USECASE } from '../../../../../contract'
import { readRelease } from '../../../../../releases'

// PUT /api/admin/releases/:usecase {visible, offered_version, title, description, sort, featured, icon}: what members
// see of a usecase. The offered version must be one the bucket has.
export const PUT: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  if (!USECASE.test(usecase)) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const input = parseAppInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi judul (maks. 80 karakter), deskripsi (maks. 500), urutan, dan ikon. Aplikasi yang ditampilkan butuh versi yang ditawarkan.' }, 400)
  if (input.offered_version && !await readRelease(c.env.RELEASES, usecase, input.offered_version)) return c.json({ error: `Versi ${input.offered_version} tidak ada.` }, 400)
  return c.json(await database(c.env).installerSaveApp(usecase, input))
}
