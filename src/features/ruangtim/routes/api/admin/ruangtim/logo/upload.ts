import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { LOGO_SIZES, type LogoName } from '../../../../../contract'
import { answer, userIdOf } from '../../../../../http'
import { logoKey, pngSize } from '../../../../../logo'

// The company logo (SPEC "Phase 5", installable app). The browser makes every PNG size from the chosen image (Workers
// cannot resize images), so this route only checks that each part is a PNG of its size, stores them in R2, and then
// records the new version. Removing is `DELETE /api/admin/ruangtim/logo` (logo/index.ts: a file with `upload`
// takes only multipart writes). Super User and Administrator only: `/api/admin` lets no one else reach R2, and the RPC
// checks `company.settings` again.
export const upload = { maxSize: 4 * 1024 * 1024 }

const MAX_PART = 1024 * 1024

/** POST /api/admin/ruangtim/logo/upload. Multipart: one PNG per name of `LOGO_SIZES` (`icon-192`, `icon-512`, `maskable-512`, `apple-180`). */
export const POST: Handler<Env> = async c => {
  const form = await c.req.formData().catch(() => null)
  const parts: [LogoName, Uint8Array][] = []
  for (const [name, size] of Object.entries(LOGO_SIZES) as [LogoName, number][]) {
    const file = form?.get(name)
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_PART) return c.json({ error: 'Logo tidak lengkap. Pilih gambarnya lagi.' }, 400)
    const bytes = new Uint8Array(await file.arrayBuffer())
    const actual = pngSize(bytes)
    if (!actual || actual.width !== size || actual.height !== size) return c.json({ error: 'Logo harus berupa gambar PNG dengan ukuran yang benar.' }, 400)
    parts.push([name, bytes])
  }
  await Promise.all(parts.map(([name, bytes]) => c.env.FILES.put(logoKey(name), bytes, { httpMetadata: { contentType: 'image/png' } })))
  const version = Date.now()
  return answer(c, { ...await database(c.env).ruangtimSetLogo(userIdOf(c), version), version })
}
