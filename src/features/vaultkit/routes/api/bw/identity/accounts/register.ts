import type { Context } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { isEncString, parseKdf } from '@/features/vaultkit/contract'
import { hashPassword } from '@/features/vaultkit/crypto'
import { errorModel, jsonBody } from '@/features/vaultkit/http'

// Registration with keys the client made: the master-password hash, the user key wrapped by the master key, and the
// RSA key pair (private key wrapped by the user key). Only the first account may register during the spike.
export async function POST(c: Context<Env>) {
  const body = await jsonBody(c)
  if (!body) return errorModel(c, 'Body tidak valid.')
  const email = String(body.email ?? '').trim().toLowerCase()
  const keys = (body.keys ?? {}) as Record<string, unknown>
  const passwordHash = body.masterPasswordHash
  if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254) return errorModel(c, 'Email tidak valid.')
  if (typeof passwordHash !== 'string' || passwordHash.length < 20 || passwordHash.length > 200) return errorModel(c, 'Hash kata sandi utama tidak valid.')
  if (!isEncString(body.key) || !isEncString(keys.encryptedPrivateKey)) return errorModel(c, 'Kunci terenkripsi tidak valid.')
  if (typeof keys.publicKey !== 'string' || !/^[A-Za-z0-9+/=]{100,2000}$/.test(keys.publicKey)) return errorModel(c, 'Kunci publik tidak valid.')
  const kdf = parseKdf(body)
  if (typeof kdf === 'string') return errorModel(c, kdf)
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 100) : email
  const result = await database(c.env).vaultkitRegister({
    ...kdf, email, name, passwordHash: await hashPassword(passwordHash), key: body.key, privateKey: keys.encryptedPrivateKey, publicKey: keys.publicKey,
  })
  if (result === 'exists') return errorModel(c, 'Email sudah terdaftar.', 409)
  if (result === 'closed') return errorModel(c, 'Pendaftaran ditutup.', 403)
  return c.json({ object: 'register' })
}
