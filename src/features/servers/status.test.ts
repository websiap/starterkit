import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import type { AlertsOverview } from '@/features/alerts/contract'
import { alertsOn, stubTelegram } from '@/features/alerts/test-kit'
import { AGENT_VERSION, agentOutdated, DOWN_AFTER_MS, type ServerDetail, type ServerView } from './contract'
import { FRAME } from './frames'
import { agent, onlineServer, until } from './test-kit'
import { CHECK_MS } from './relay'
import shippedVersion from '../../../public/agent/VERSION?raw'

// Phase 5: metrics, and the relay's watch on its agent (down and recovery alerts, an online status gone stale).

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await runInDurableObject(relayOf(1), (_, state) => state.storage.deleteAll())
})

const METRICS = { cpu: 12.5, mem_used: 1_000_000, mem_total: 4_000_000, disks: [{ mount: '/', used: 5_000, total: 20_000 }], load: [0.1, 0.2, 0.3], uptime: 3600 }
const servers = async (cookie: string) => (await call('/api/servers', { cookie })).json<ServerView[]>()
const alertLog = async (cookie: string) => (await (await call('/api/admin/alerts', { cookie })).json<AlertsOverview>()).log.map(entry => [entry.kind, entry.status])
const relayOf = (serverId: number) => env.RELAY.getByName(String(serverId))

/** Moves the clock and runs the relay's alarm. */
async function later(serverId: number, ms: number) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + ms)
  await runDurableObjectAlarm(relayOf(serverId))
}

describe('metrics', () => {
  it('shows the latest metrics of an online server, and ignores malformed ones', async () => {
    const admin = await bootstrapAdmin()
    const { server, agent: fake } = await onlineServer(admin.cookie)
    expect((await servers(admin.cookie))[0]!.metrics).toBeNull()
    fake.send(FRAME.metrics, 0, JSON.stringify(METRICS))
    await until(async () => (await servers(admin.cookie))[0]!.metrics !== null)
    expect((await servers(admin.cookie))[0]!.metrics).toMatchObject(METRICS)

    fake.send(FRAME.metrics, 0, JSON.stringify({ ...METRICS, cpu: 500 }))
    fake.send(FRAME.metrics, 0, JSON.stringify({ ...METRICS, cpu: 40 }))
    await until(async () => (await servers(admin.cookie))[0]!.metrics?.cpu === 40)
    const detail = await (await call(`/api/servers/${server.id}`, { cookie: admin.cookie })).json<ServerDetail>()
    expect(detail.server.metrics?.cpu).toBe(40)

    fake.ws.close(1000)
    await until(async () => !(await servers(admin.cookie))[0]!.online)
    expect((await servers(admin.cookie))[0]!.metrics).toBeNull()
  })

  it('marks agents older than the one this app ships', () => {
    expect(AGENT_VERSION).toBe(shippedVersion.trim()) // agent/build.sh writes both
    expect(agentOutdated(AGENT_VERSION)).toBe(false)
    expect(agentOutdated('0.0.1')).toBe(true)
    expect(agentOutdated('99.0.0')).toBe(false)
    expect(agentOutdated(null)).toBe(false)
  })
})

describe('down alerts', () => {
  it('alerts once after the agent stays away, and again when it is back', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    await alertsOn(admin.cookie)
    const { server, credential, agent: fake } = await onlineServer(admin.cookie)
    fake.ws.close(1000)
    await until(async () => !(await servers(admin.cookie))[0]!.online)

    await later(server.id, DOWN_AFTER_MS - 10_000)
    expect(telegram.sent).toEqual([])
    await later(server.id, 20_000)
    expect(telegram.sent.map(sent => sent.body.text)).toEqual([expect.stringContaining('Web 1 mati')])
    expect(await runDurableObjectAlarm(relayOf(server.id))).toBe(false) // nothing left to watch while down

    await agent(credential)
    await until(() => telegram.sent.length === 2)
    expect(telegram.sent[1]!.body.text).toContain('Web 1 pulih')
    expect(await alertLog(admin.cookie)).toEqual([['up', 'sent'], ['down', 'sent']])
  })

  it('stays quiet when the agent is back in time, or the server was deleted', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    await alertsOn(admin.cookie)
    const { server, credential, agent: first } = await onlineServer(admin.cookie)
    first.ws.close(1000)
    await until(async () => !(await servers(admin.cookie))[0]!.online)
    await agent(credential)
    await until(async () => (await servers(admin.cookie))[0]!.online)
    await later(server.id, DOWN_AFTER_MS + 1000)

    expect((await call(`/api/admin/servers/${server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    await later(server.id, DOWN_AFTER_MS + 1000)
    expect(telegram.sent).toEqual([])
    expect(await alertLog(admin.cookie)).toEqual([])
  })

  it('logs without sending while alerts are off', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    const { server, agent: fake } = await onlineServer(admin.cookie)
    fake.ws.close(1000)
    await until(async () => !(await servers(admin.cookie))[0]!.online)
    await later(server.id, DOWN_AFTER_MS + 1000)
    expect(telegram.sent).toEqual([])
    expect(await alertLog(admin.cookie)).toEqual([['down', 'off']])
  })

  it('finds an agent that left without a close the relay saw, and reports it offline then down', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    await alertsOn(admin.cookie)
    const { server, credential } = await onlineServer(admin.cookie)
    // A new connection replaces the agent's and never says hello: no close of an agent that had said hello.
    await agent(credential, null)
    await new Promise(resolve => setTimeout(resolve, 50))
    expect((await servers(admin.cookie))[0]!.online).toBe(true)

    await later(server.id, CHECK_MS)
    expect((await servers(admin.cookie))[0]!.online).toBe(false)
    expect(telegram.sent).toEqual([])
    await later(server.id, DOWN_AFTER_MS)
    expect(telegram.sent.map(sent => sent.body.text)).toEqual([expect.stringContaining('Web 1 mati')])
  })
})
