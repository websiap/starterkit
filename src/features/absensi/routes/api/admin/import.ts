import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { respond } from '@/features/common/http'
import { jsonInput } from '@/features/auth/http'
import { database } from '@/server/db'

/**
 * Applies one import batch, for `bun run seed` and the import script against `bun run dev`. Exists in development only:
 * the build replaces `import.meta.env.DEV` with false, so a deployed app has no way to import over HTTP.
 */
export const POST: Handler<Env> = async (c) => {
  if (!import.meta.env.DEV) return c.json({ error: 'Halaman tidak ditemukan.' }, 404)
  return respond(c, await database(c.env).absensiImportLegacy(await jsonInput(c)))
}
