import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { DEFAULT_KDF } from '@/features/vaultkit/contract'
import { jsonBody, kdfResponse } from '@/features/vaultkit/http'

// The KDF a client derives the master key with. A missing account answers the default, so it reveals no accounts.
export async function POST(c: Context<Env>) {
  const email = String((await jsonBody(c))?.email ?? '').trim().toLowerCase()
  const account = email ? await database(c.env).vaultkitAccountByEmail(email) : null
  const kdf = kdfResponse(account ?? DEFAULT_KDF)
  return c.json({ kdf: kdf.kdfType, kdfIterations: kdf.iterations, kdfMemory: kdf.memory, kdfParallelism: kdf.parallelism, kdfSettings: kdf, salt: email })
}
