// Beszel agent WebSocket endpoint (matched by serverApi prefix `/api/beszel`).
// Validates X-Token and X-Beszel headers, signs the token with the hub's Ed25519
// key, and forwards the WebSocket upgrade to the AgentRelay Durable Object.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { bytesToBase64, generateHubEd25519Keypair, sha256Hex, signEd25519 } from '@/features/agents/crypto'
import { isValidSemver, isValidToken, RELAY_HEADERS } from '@/features/agents/contract'

async function ensureHubKey(env: Cloudflare.Env) {
  const existing = await database(env).agentsGetHubKey()
  if (existing) return existing
  const generated = await generateHubEd25519Keypair()
  return database(env).agentsSaveHubKeyIfMissing(generated.privateKeyPkcs8, generated.publicKeySsh)
}

export const GET: Handler<Env> = async c => {
  const token = c.req.header('X-Token')
  const agentVersion = c.req.header('X-Beszel')

  if (!isValidToken(token) || !agentVersion) {
    return c.text('', 400)
  }

  const tokenHash = await sha256Hex(token)
  const system = await database(c.env).agentsFindSystemByTokenHash(tokenHash)
  if (!system) {
    return c.text('Invalid token', 401)
  }

  if (!isValidSemver(agentVersion)) {
    return c.text('Invalid agent version', 401)
  }

  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('Expected WebSocket upgrade', 426)
  }

  const hubKey = await ensureHubKey(c.env)
  const signature = await signEd25519(hubKey.privateKeyPkcs8, token)

  return c.env.AGENT_RELAY.getByName(tokenHash).fetch(new Request(c.req.url, {
    headers: {
      Upgrade: 'websocket',
      [RELAY_HEADERS.tokenHash]: tokenHash,
      [RELAY_HEADERS.agentVersion]: agentVersion,
      [RELAY_HEADERS.signature]: bytesToBase64(signature),
    },
  }))
}
