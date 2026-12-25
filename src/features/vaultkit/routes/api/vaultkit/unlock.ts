import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { verifyPassword } from '@/features/vaultkit/crypto'
import { jsonBody } from '@/features/vaultkit/http'
import { invalid, refused } from '@/features/vaultkit/web-routes'

// The wrapped user key, for a browser that proves the master password with its hash. Wrong ones are limited per vault.
export async function POST(c: Context<Env>) {
  const db = database(c.env)
  const userId = c.get('user').id
  const hash = (await jsonBody(c))?.masterPasswordHash
  const attempt = await db.vaultkitWebUnlockAttempt(userId)
  if (typeof attempt === 'string') return refused(c, attempt)
  if ('limited' in attempt) return c.json({ error: attempt.limited }, 429)
  if (typeof hash !== 'string' || hash.length > 200 || !await verifyPassword(hash, attempt.passwordHash)) return invalid(c, 'Master password salah.')
  await db.vaultkitWebUnlockPassed(userId)
  return c.json({ key: attempt.key, stamp: attempt.stamp })
}
