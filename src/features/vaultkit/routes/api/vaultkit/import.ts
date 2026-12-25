import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { importInput } from '@/features/vaultkit/cipher-routes'
import { MAX_IMPORT_BYTES } from '@/features/vaultkit/contract'
import { invalid, refused, stampOf } from '@/features/vaultkit/web-routes'

// Room for the multipart frame around the JSON.
export const upload = { maxSize: MAX_IMPORT_BYTES + 64 * 1024 }

/** Adds the folders and items of an import, encrypted by the browser, in one write. The JSON comes as the file `data`. */
export async function POST(c: Context<Env>) {
  const file = (await c.req.parseBody()).data
  const body = file instanceof File ? await file.text().then(text => JSON.parse(text) as unknown).catch(() => null) : null
  const input = importInput(body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null)
  if (typeof input === 'string') return invalid(c, input)
  const result = await database(c.env).vaultkitWebImport(c.get('user').id, stampOf(c), input)
  return typeof result === 'string' ? refused(c, result) : c.json(result)
}
