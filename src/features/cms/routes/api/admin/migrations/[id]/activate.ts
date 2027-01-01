import type { Env } from '@/server/types'
import { idParam } from '@/features/cms/entries/http'
import { isRevision } from '@/features/cms/entries/contract'
import { migrationNotFound } from '@/features/cms/migrations/http'
import type { ActivateMigration } from '@/features/cms/migrations/server'
import { database } from '@/server/db'
import { changesPages } from '@/features/cms/pages/cache'

// { revision, expectedSchemaVersion, token } from a dry run with no failures. Browser admin only: no MCP tool calls this.
export const POST = changesPages(async (c) => {
  const id = idParam(c.req.param('id'))
  if (!id) return migrationNotFound(c)
  const body = await c.req.json().catch(() => null) as { revision?: unknown; expectedSchemaVersion?: unknown; token?: unknown } | null
  if (!body || !isRevision(body.revision) || !isRevision(body.expectedSchemaVersion) || typeof body.token !== 'string') {
    return c.json({ error: 'Kirim revision, expectedSchemaVersion, dan token dari uji coba.' }, 400)
  }
  // The RPC stub type flattens this union; the Durable Object returns ActivateMigration.
  const result = await database(c.env).cmsActivateMigration(id, body.revision as number, body.expectedSchemaVersion as number, body.token, c.get('user').id) as ActivateMigration | null
  if (!result) return migrationNotFound(c)
  if ('migration' in result) return c.json(result)
  if ('error' in result) return c.json({ error: result.error }, 409)
  if ('failed' in result) return c.json({ error: 'Uji coba masih menemukan masalah. Perbaiki dulu sebelum mengaktifkan.', dryRun: result.failed }, 409)
  return c.json({ error: result.conflict.message, dryRun: result.conflict.dryRun }, 409)
})
