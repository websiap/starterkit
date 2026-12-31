// Admin-only server list & creation routes (/api/admin/servers).
// Protected by the starter's /api/admin/** session + admin role checks.
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import {
  generateAgentToken,
  HUB_NAME,
  parseSystemName,
  toServerView,
  type ServerCredentialsResponse,
  type ServerListResponse,
  type ServerLiveSummary,
} from '@/features/agents/contract'
import { sha256Hex } from '@/features/agents/crypto'
import type { HubSystemStatus } from '@/features/agents/hub'

function toLiveSummary(status: Omit<HubSystemStatus, 'summary'> & { summary: (Omit<NonNullable<HubSystemStatus['summary']>, 'bw'> & { bw?: number[] }) | null }): ServerLiveSummary {
  return {
    connected: status.connected,
    lastReportAt: status.lastReportAt,
    cpu: status.summary?.cpu ?? null,
    mem: status.summary?.mem ?? null,
    swapGb: status.summary?.swapGb ?? null,
    swapUsedGb: status.summary?.swapUsedGb ?? null,
    dsk: status.summary?.dsk ?? null,
    bwTx: status.summary?.bw?.[0] ?? null,
    bwRx: status.summary?.bw?.[1] ?? null,
    uptime: status.summary?.uptime ?? null,
    loadAvg: status.summary?.ld ?? [],
    containers: status.summary?.c ?? 0,
    agentVersion: status.summary?.ver ?? status.agentVersion,
  }
}

export const GET: Handler<Env> = async c => {
  const [publicKeySsh, rows, hubStatuses] = await Promise.all([
    database(c.env).agentsPublicKey(),
    database(c.env).agentsListSystems(),
    c.env.AGENT_HUB.getByName(HUB_NAME).listStatuses(),
  ])
  const liveById = new Map<number, ServerLiveSummary>()
  for (const st of hubStatuses) {
    liveById.set(st.systemId, toLiveSummary(st))
  }
  const body: ServerListResponse = {
    publicKeySsh,
    hubUrl: new URL(c.req.url).origin,
    servers: rows.map(row => toServerView(row, liveById.get(row.id) ?? null)),
  }
  return c.json(body)
}

export const POST: Handler<Env> = async c => {
  const body = await c.req.json<{ name?: unknown }>().catch(() => ({})) as { name?: unknown }
  const parsed = parseSystemName(body.name)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)

  const token = generateAgentToken()
  const tokenHash = await sha256Hex(token)
  const created = await database(c.env).agentsCreateSystem(parsed.name, tokenHash)
  if (!created.ok) return c.json({ error: created.error }, created.status)

  const res: ServerCredentialsResponse = {
    server: toServerView(created.system),
    token,
    publicKeySsh: created.publicKeySsh,
    hubUrl: new URL(c.req.url).origin,
  }
  return c.json(res, 201)
}
