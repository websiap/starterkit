import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { relayOf } from '@/features/servers/relay-client'
import { agentCredential, isTokenShape, randomSecret, sha256 } from '@/features/servers/secrets'

/**
 * The agent trades its one-time token for a permanent credential `<serverId>.<secret>`. Only the secret's hash is
 * stored; a server enrolled again drops its older agent.
 */
export const POST: Handler<Env> = async c => {
  const token = (await jsonInput(c))?.token
  if (!isTokenShape(token)) return c.json({ error: 'Token tidak valid.' }, 400)
  const secret = randomSecret()
  const serverId = await database(c.env).serversEnroll(await sha256(token), await sha256(secret))
  if (serverId === null) return c.json({ error: 'Token tidak dikenal, sudah dipakai, atau kedaluwarsa. Buat perintah pemasangan baru.' }, 401)
  await relayOf(c.env, serverId).disconnect()
  return c.json({ credential: agentCredential(serverId, secret) })
}
