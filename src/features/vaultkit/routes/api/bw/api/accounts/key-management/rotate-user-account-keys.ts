import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { CHANGED, readRotation, withPassword } from '@/features/vaultkit/account-routes'
import { hashPassword } from '@/features/vaultkit/crypto'
import { errorModel } from '@/features/vaultkit/http'

export { ITEM_UPLOAD as upload } from '@/features/vaultkit/http'

const REFUSED = {
  changed: CHANGED,
  incomplete: 'Rotasi kunci harus memuat semua item (juga yang di sampah) dan semua folder, masing-masing sekali. Sinkronkan brankas, lalu coba lagi.',
  stale: 'Ada item yang berubah di tempat lain. Sinkronkan brankas, lalu coba lagi.',
  'public-key': 'Kunci publik akun tidak bisa diganti.',
} as const

/** Replaces the user key and everything under it, or nothing. */
export const POST = (c: Context<Env>) => withPassword(c, readRotation, async (account, proof, { hash, ...next }) => {
  const result = await database(c.env).vaultkitRotateKeys(account.id, proof, { ...next, passwordHash: await hashPassword(hash) })
  return result === 'ok' ? c.body(null, 200) : errorModel(c, REFUSED[result])
}, 'oldMasterKeyAuthenticationHash')
