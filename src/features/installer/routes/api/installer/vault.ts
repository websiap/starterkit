import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { parseVaultInput, type Vault } from '../../../contract'

// The signed-in member's token vault: ciphertext made in their browser (deploy/vault.ts). The server keeps it as is and
// cannot open it. Each member reaches only their own.

// GET /api/installer/vault: `{ vault }`, null when the member has none.
export const GET: Handler<Env> = async c => {
  c.header('Cache-Control', 'no-store')
  return c.json({ vault: await database(c.env).installerGetVault(c.get('user').id) } satisfies { vault: Vault | null })
}

// PUT /api/installer/vault {salt, iterations, data, version}: replaces the vault when `version` is the one stored (0 for
// none). 409 with the stored vault when another device wrote first: the page merges and writes again.
export const PUT: Handler<Env> = async c => {
  c.header('Cache-Control', 'no-store')
  const input = parseVaultInput(await jsonInput(c))
  if (!input) return c.json({ error: 'Data sinkronisasi tidak valid.' }, 400)
  const result = await database(c.env).installerPutVault(c.get('user').id, input)
  if ('conflict' in result) return c.json({ error: 'Token baru saja diubah dari perangkat lain.', vault: result.conflict }, 409)
  return c.json(result)
}

// DELETE /api/installer/vault: removes it (a forgotten passphrase). The tokens in it can be connected again.
export const DELETE: Handler<Env> = async c => {
  await database(c.env).installerDeleteVault(c.get('user').id)
  return c.body(null, 204)
}
