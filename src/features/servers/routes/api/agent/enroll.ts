import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { jsonInput } from '@/features/auth/http'
import { agentCredential, isTokenShape, randomSecret, sha256 } from '@/features/servers/secrets'

/**
 * The agent trades its one-time token for a permanent credential `<serverId>.<secret>`. Only the secret's hash is
 * stored. On reinstall, the new secret stays pending until the new agent connects, so an interrupted install never
 * cuts off the running agent.
 */
export const POST: Handler<Env> = async c => {
  const token = (await jsonInput(c))?.token
  if (!isTokenShape(token)) return c.json({ error: 'Token tidak valid.' }, 400)
  const secret = randomSecret()
  const serverId = await database(c.env).serversEnroll(await sha256(token), await sha256(secret))
  if (serverId === null) return c.json({ error: 'Token tidak dikenal, sudah dipakai, atau kedaluwarsa. Buat perintah baru lewat menu "Pasang ulang agent".' }, 401)
  return c.json({ credential: agentCredential(serverId, secret) })
}
