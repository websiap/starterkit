import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { parsePasswordChange } from '@/features/vaultkit/contract'
import { hashPassword, verifyPassword } from '@/features/vaultkit/crypto'
import { jsonBody } from '@/features/vaultkit/http'
import { invalid, refused, stampOf } from '@/features/vaultkit/web-routes'

// Changes the master password: the browser wrapped the same user key with the new one. Everything is checked before the one
// write, which applies only to the row the current password was checked against (SPEC "Change the master password").
export async function POST(c: Context<Env>) {
  const input = parsePasswordChange(await jsonBody(c))
  if (typeof input === 'string') return invalid(c, input)
  const db = database(c.env)
  const userId = c.get('user').id
  const attempt = await db.vaultkitWebUnlockAttempt(userId)
  if (typeof attempt === 'string') return refused(c, attempt)
  if ('limited' in attempt) return c.json({ error: attempt.limited }, 429)
  if (attempt.stamp !== stampOf(c)) return refused(c, 'relock')
  if (!await verifyPassword(input.currentHash, attempt.passwordHash)) return invalid(c, 'Master password sekarang salah.')
  const result = await db.vaultkitWebChangeSecret(userId, attempt, { ...input.kdf, key: input.key, passwordHash: await hashPassword(input.newHash) })
  if (typeof result === 'string') return refused(c, result)
  return result.stamp === null ? refused(c, 'relock') : c.json({ stamp: result.stamp })
}
