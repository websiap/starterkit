// Admin-only server detail, rename & delete routes (/api/admin/servers/:id).
import type { Handler } from 'hono'
import type { Env } from '@/server/types'
import { database } from '@/server/db'
import {
  bucketStart,
  HISTORY_RANGES,
  HUB_NAME,
  parseHistoryRange,
  parseServerId,
  parseSystemName,
  SERVER_ERRORS,
  toServerView,
  type ServerDetailResponse,
  type ServerLiveSummary,
} from '@/features/agents/contract'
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
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const range = parseHistoryRange(c.req.query('range'))
  const nowSec = Math.floor(Date.now() / 1000)
  const toBucket = bucketStart(nowSec * 1000)
  const fromBucket = toBucket - HISTORY_RANGES[range].spanSeconds
  const [row, history, hubStatus] = await Promise.all([
    database(c.env).agentsFindSystemById(id),
    database(c.env).agentsGetHistory(id, range, nowSec),
    c.env.AGENT_HUB.getByName(HUB_NAME).systemStatus(id),
  ])
  if (!row) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const live = hubStatus.connected || hubStatus.summary ? toLiveSummary(hubStatus) : null
  const body: ServerDetailResponse = {
    server: toServerView(row, live),
    range,
    stepSeconds: HISTORY_RANGES[range].stepSeconds,
    fromBucket,
    toBucket,
    history,
  }
  return c.json(body)
}

export const PATCH: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const body = await c.req.json<{ name?: unknown }>().catch(() => ({})) as { name?: unknown }
  const parsed = parseSystemName(body.name)
  if (!parsed.ok) return c.json({ error: parsed.error }, 400)

  const updated = await database(c.env).agentsRenameSystem(id, parsed.name)
  if (!updated.ok) return c.json({ error: updated.error }, updated.status)

  return c.json({ server: toServerView(updated.system) })
}

export const DELETE: Handler<Env> = async c => {
  const id = parseServerId(c.req.param('id'))
  if (!id) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  const deleted = await database(c.env).agentsDeleteSystem(id)
  if (!deleted) return c.json({ error: SERVER_ERRORS.notFound }, 404)

  await c.env.AGENT_HUB.getByName(HUB_NAME).disconnectSystem(id, 'Server deleted', { dropBuckets: true })
  return c.json({ ok: true })
}
