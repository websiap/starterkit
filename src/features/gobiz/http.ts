import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { seal } from '@/server/crypto'
import { GobizError, listOutlets, type Tokens } from './client'

/**
 * The common end of every login (password or OTP): reads the outlets the new session can see and stores
 * the sealed tokens. Answers `{connection}` or an error the dashboard can show.
 */
export async function finishLogin(c: Context<Env>, merchantId: string, account: string, tokens: Tokens) {
  const outlets = await listOutlets(tokens.access_token)
  if (outlets === 'unauthorized') return c.json({ error: 'GoBiz menolak sesi baru ini. Coba login lagi.' }, 502)
  if (!outlets.length) return c.json({ error: 'Akun GoBiz ini tidak punya outlet.' }, 400)
  const connection = await database(c.env).saveGobizSession(c.get('user').id, merchantId, account, await seal(c.env.DATA_KEY, tokens.access_token),
    tokens.refresh_token ? await seal(c.env.DATA_KEY, tokens.refresh_token) : null, outlets)
  return connection ? c.json({ connection }) : c.json({ error: 'Merchant tidak ditemukan.' }, 404)
}

/** Turns a GoBiz failure into a 502 with its (Indonesian) message; anything else is a server error. */
export function gobizFailure(c: Context<Env>, error: unknown) {
  if (error instanceof GobizError) return c.json({ error: error.message }, 502)
  throw error
}
