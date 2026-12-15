import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAppInput, USECASE } from '../../../../../contract'
import { saveAdminApp } from '../../../../../releases'

// PUT /api/admin/releases/:usecase: what members see, and whether the release is pinned or follows R2.
export const PUT: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  if (!USECASE.test(usecase)) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const input = parseAppInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi judul (maks. 80 karakter), deskripsi (maks. 500), urutan, ikon, dan maksimal 10 tag. Aplikasi yang ditampilkan butuh versi yang ditawarkan.' }, 400)
  const saved = await saveAdminApp(c.env.RELEASES, database(c.env), usecase, input)
  if ('error' in saved) return c.json({ error: saved.error }, 400)
  return c.json(saved.app)
}
