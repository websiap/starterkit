// Admin-only spike control endpoint (protected by the starter's /api/admin/** checks).
// Lets the spike register a token, read the hub's public OpenSSH key, and inspect AgentRelay status.
// Never returns the hub's private key or raw agent tokens.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import { generateHubEd25519Keypair, sha256Hex } from '@/features/agents/crypto'
import { isValidToken } from '@/features/agents/contract'

async function ensurePublicKey(env: Cloudflare.Env): Promise<string> {
  const existing = await database(env).agentsGetHubKey()
  if (existing) return existing.publicKeySsh
  const generated = await generateHubEd25519Keypair()
  const saved = await database(env).agentsSaveHubKeyIfMissing(generated.privateKeyPkcs8, generated.publicKeySsh)
  return saved.publicKeySsh
}

export const GET: Handler<Env> = async c => {
  const publicKeySsh = await ensurePublicKey(c.env)
  const systems = await database(c.env).agentsListSystems()
  const idParam = c.req.query('id')
  const action = c.req.query('action')

  if (idParam) {
    const id = Number(idParam)
    const target = systems.find(s => s.id === id)
    if (!target) return c.json({ error: 'Sistem agent tidak ditemukan.' }, 404)
    const relay = c.env.AGENT_RELAY.getByName(target.token_hash)
    if (action === 'poll') {
      const poll = await relay.pollNow()
      return c.json({ poll, status: await relay.status() })
    }
    return c.json({ system: target, publicKeySsh, status: await relay.status() })
  }

  return c.json({
    publicKeySsh,
    systems,
  })
}

export const POST: Handler<Env> = async c => {
  const body = await c.req.json<{ name?: unknown; token?: unknown; action?: unknown; id?: unknown }>().catch(() => ({})) as {
    name?: unknown; token?: unknown; action?: unknown; id?: unknown
  }

  if (body.action === 'disconnect' && typeof body.id === 'number') {
    const systems = await database(c.env).agentsListSystems()
    const target = systems.find(s => s.id === body.id)
    if (!target) return c.json({ error: 'Sistem agent tidak ditemukan.' }, 404)
    await c.env.AGENT_RELAY.getByName(target.token_hash).disconnect('Manual spike reconnect test')
    return c.json({ ok: true })
  }

  if (body.action === 'poll' && typeof body.id === 'number') {
    const systems = await database(c.env).agentsListSystems()
    const target = systems.find(s => s.id === body.id)
    if (!target) return c.json({ error: 'Sistem agent tidak ditemukan.' }, 404)
    const poll = await c.env.AGENT_RELAY.getByName(target.token_hash).pollNow()
    return c.json({ poll })
  }

  if (typeof body.name !== 'string' || !body.name.trim()) {
    return c.json({ error: 'Isi nama server.' }, 400)
  }
  if (typeof body.token !== 'string' || !isValidToken(body.token)) {
    return c.json({ error: 'Token harus 1 sampai 64 karakter.' }, 400)
  }

  const publicKeySsh = await ensurePublicKey(c.env)
  const tokenHash = await sha256Hex(body.token)
  const system = await database(c.env).agentsRegisterToken(tokenHash, body.name)
  return c.json({ system, publicKeySsh }, 201)
}

export const DELETE: Handler<Env> = async c => {
  const id = Number(c.req.query('id'))
  if (!Number.isSafeInteger(id) || id <= 0) {
    return c.json({ error: 'ID tidak valid.' }, 400)
  }
  const deleted = await database(c.env).agentsDeleteSystem(id)
  if (!deleted) return c.json({ error: 'Sistem agent tidak ditemukan.' }, 404)
  await c.env.AGENT_RELAY.getByName(deleted.token_hash).disconnect('System deleted')
  return c.json({ ok: true })
}
