import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, PASSWORD } from '../../../tests/helpers'
import { AGENT_VERSION, CAP_LINUX_USER, CAP_SELF_UPDATE, type AgentUpdate, type ServerDetail } from './contract'
import { FRAME } from './frames'
import { HELLO, onlineServer, until } from './test-kit'

const OLD_HELLO = { ...HELLO, version: '0.2.0', caps: [CAP_LINUX_USER], sessions: [] as number[] }
const OUTDATED_SELF_UPDATE = { ...HELLO, version: '0.2.9', caps: [CAP_LINUX_USER, CAP_SELF_UPDATE], sessions: [] as number[] }
const CURRENT_SELF_UPDATE = { ...HELLO, version: AGENT_VERSION, caps: [CAP_LINUX_USER, CAP_SELF_UPDATE], sessions: [] as number[] }

const reauth = (cookie: string, password = PASSWORD) => call('/api/servers/reauth', { method: 'POST', cookie, body: { password } })
const trigger = (cookie: string, serverId: number) => call(`/api/admin/servers/${serverId}/update-agent`, { method: 'POST', cookie })
const detailOf = async (cookie: string, serverId: number) => (await call(`/api/servers/${serverId}`, { cookie })).json<ServerDetail>()

describe('per-server agent update', () => {
  it('enforces admin role, password confirmation, 404 for ungranted member, and agent capability', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    const { server } = await onlineServer(admin.cookie, 'Old Agent', OLD_HELLO)

    expect((await trigger(member, server.id)).status).toBe(403)
    expect((await call(`/api/servers/${server.id}`, { cookie: member })).status).toBe(404)
    expect((await trigger(admin.cookie, 9999)).status).toBe(404)

    // Requires password confirmation (`srv_reauth`).
    const noReauth = await trigger(admin.cookie, server.id)
    expect(noReauth.status).toBe(403)
    expect(await noReauth.json()).toMatchObject({ code: 'reauth' })
    expect((await reauth(admin.cookie)).status).toBe(200)

    // Old agent without `self_update` capability is refused and pointed at the tokenless update command.
    const oldRefused = await trigger(admin.cookie, server.id)
    expect(oldRefused.status).toBe(409)
    const oldError = (await oldRefused.json<{ error: string }>()).error
    expect(oldError).toContain('sh -s update')
    expect(oldError).not.toContain('Perintah pemasangan baru')

    // Already up-to-date agent is refused.
    const upToDate = await onlineServer(admin.cookie, 'Current Agent', CURRENT_SELF_UPDATE)
    expect((await trigger(admin.cookie, upToDate.server.id)).status).toBe(409)
  })

  it('sends FRAME.update without a URL, prevents concurrent updates, and logs status transitions', async () => {
    const admin = await bootstrapAdmin()
    expect((await reauth(admin.cookie)).status).toBe(200)
    const { server, agent } = await onlineServer(admin.cookie, 'Web 1', OUTDATED_SELF_UPDATE)

    const first = await trigger(admin.cookie, server.id)
    expect(first.status).toBe(202)
    const body = await first.json<{ update: AgentUpdate; closed_sessions: number }>()
    expect(body.update).toMatchObject({ from_version: '0.2.9', to_version: AGENT_VERSION, status: 'requested', actor_name: 'owner' })

    // Duplicate click while active is refused.
    expect((await trigger(admin.cookie, server.id)).status).toBe(409)

    await until(() => agent.received(FRAME.update, 0).length === 1)
    const sent = JSON.parse(agent.received(FRAME.update, 0)[0]!) as Record<string, unknown>
    expect(sent).toEqual({ to: AGENT_VERSION })
    expect(sent.url).toBeUndefined()

    agent.send(FRAME.update, 0, JSON.stringify({ state: 'restarting', from: '0.2.9', to: AGENT_VERSION }))
    await until(async () => (await detailOf(admin.cookie, server.id)).updates?.[0]?.status === 'restarting')

    agent.send(FRAME.update, 0, JSON.stringify({ state: 'failed', from: '0.2.9', to: AGENT_VERSION, reason: 'Checksum tidak cocok.' }))
    await until(async () => (await detailOf(admin.cookie, server.id)).updates?.[0]?.status === 'failed')
    expect((await detailOf(admin.cookie, server.id)).updates?.[0]).toMatchObject({
      status: 'failed',
      error: 'Checksum tidak cocok.',
    })

    // After failure, admin can retry and a new hello with the target version marks it succeeded.
    expect((await trigger(admin.cookie, server.id)).status).toBe(202)
    agent.send(FRAME.hello, 0, JSON.stringify(CURRENT_SELF_UPDATE))
    await until(async () => (await detailOf(admin.cookie, server.id)).updates?.[0]?.status === 'succeeded')
    expect((await detailOf(admin.cookie, server.id)).updates?.length).toBe(2)

    // If the agent rolls back after hello already marked the newest row succeeded, its failed report corrects it.
    agent.send(FRAME.update, 0, JSON.stringify({ state: 'failed', from: '0.2.9', to: '9.9.9', reason: 'Wrong version' }))
    agent.send(FRAME.update, 0, JSON.stringify({ state: 'restarting', from: '0.2.9', to: AGENT_VERSION }))
    await new Promise(resolve => setTimeout(resolve, 100))
    expect((await detailOf(admin.cookie, server.id)).updates?.[0]?.status).toBe('succeeded')

    agent.send(FRAME.update, 0, JSON.stringify({ state: 'failed', from: '0.2.9', to: AGENT_VERSION, reason: 'Rollback setelah crash.' }))
    await until(async () => (await detailOf(admin.cookie, server.id)).updates?.[0]?.status === 'failed')
    expect((await detailOf(admin.cookie, server.id)).updates?.[0]).toMatchObject({
      status: 'failed',
      to_version: AGENT_VERSION,
      error: 'Rollback setelah crash.',
    })

    // Nothing else may change a finished failed row.
    agent.send(FRAME.update, 0, JSON.stringify({ state: 'ok', from: '0.2.9', to: AGENT_VERSION }))
    await new Promise(resolve => setTimeout(resolve, 100))
    expect((await detailOf(admin.cookie, server.id)).updates?.[0]?.status).toBe('failed')
  })
})
