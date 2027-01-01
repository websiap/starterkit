import type { Context, Handler } from 'hono'
import type { Env } from '@/server/types'
import type { DefinitionError } from '@/features/cms/content-types/contract'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

export const GET: Handler<Env> = async (c) => c.json(await database(c.env).cmsListContentTypes())

export const invalidDefinition = (c: Context<Env>, errors: DefinitionError[]) =>
  c.json({ error: 'Definisi tipe konten tidak valid.', errors }, 400)

// Activates a definition: { definition, expectedSchemaVersion } where the version comes from the dry run (0 for a new type).
export const POST = changesPages(async (c) => {
  const body = await c.req.json().catch(() => null) as { definition?: unknown; expectedSchemaVersion?: unknown } | null
  const expected = body?.expectedSchemaVersion
  if (!body || typeof body !== 'object' || !Number.isSafeInteger(expected) || (expected as number) < 0) {
    return c.json({ error: 'Kirim definition dan expectedSchemaVersion dari uji coba.' }, 400)
  }
  const result = await database(c.env).cmsActivateContentType(body.definition, expected as number, c.get('user').id)
  if ('errors' in result) return invalidDefinition(c, result.errors)
  if ('conflict' in result) {
    return c.json({ error: `Skema sudah berubah ke versi ${result.conflict.schemaVersion}. Jalankan uji coba lagi.`, schemaVersion: result.conflict.schemaVersion }, 409)
  }
  if ('rejected' in result) return c.json({ error: 'Perubahan ini bentrok dengan data yang ada.', dryRun: result.rejected }, 409)
  return c.json(result.type, result.changed && result.type.schemaVersion === 1 ? 201 : 200)
})
