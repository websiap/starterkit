import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseAppInput, USECASE } from '../../../../../contract'
import { latestCompleteRelease, readRelease } from '../../../../../releases'

// PUT /api/admin/releases/:usecase: what members see, and whether the release is pinned or follows R2.
export const PUT: Handler<Env> = async c => {
  const usecase = c.req.param('usecase') ?? ''
  if (!USECASE.test(usecase)) return c.json({ error: 'Aplikasi tidak ditemukan.' }, 404)
  const input = parseAppInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Isi judul (maks. 80 karakter), deskripsi (maks. 500), urutan, ikon, dan maksimal 10 tag. Aplikasi yang ditampilkan butuh versi yang ditawarkan.' }, 400)
  if (input.follow_latest) {
    const latest = await latestCompleteRelease(c.env.RELEASES, usecase)
    if (!latest) return c.json({ error: 'Belum ada rilis lengkap untuk aplikasi ini.' }, 400)
    // Keep the manual selection for switching back. Existing visible rows require a stored version.
    input.offered_version ??= latest.version
  } else if (input.offered_version && !await readRelease(c.env.RELEASES, usecase, input.offered_version)) {
    return c.json({ error: `Versi ${input.offered_version} tidak ada.` }, 400)
  }
  const saved = await database(c.env).installerSaveApp(usecase, input)
  if ('error' in saved) return c.json({ error: saved.error }, 400)
  return c.json(saved.app)
}
