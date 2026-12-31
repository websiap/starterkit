import { runDurableObjectAlarm } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN, PASSWORD } from '../../../tests/helpers'
import { recordingPrefix, TERMINAL_CLOSE, type ServerAccess, type SessionHistoryEntry } from './contract'
import { FRAME } from './frames'
import { dbSql, onlineServer, until } from './test-kit'

// Phase 4: who may reach a server, recordings of output, and the session history.

const MEMBER_PASSWORD = 'Permanent-member-123!'
const reauth = (cookie: string, password: string) => call('/api/servers/reauth', { method: 'POST', cookie, body: { password } })
const userIdOf = async (cookie: string) => (await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()).user.id
const grant = (cookie: string, serverId: number, userId: unknown, account: object = { mode: 'root' }) =>
  call(`/api/admin/servers/${serverId}/access`, { method: 'POST', cookie, body: { user_id: userId, ...account } })
const revoke = (cookie: string, serverId: number, userId: number) => call(`/api/admin/servers/${serverId}/access/${userId}`, { method: 'DELETE', cookie })

/** Opens a terminal page for `cookie` (already confirmed) and collects what it receives. */
async function terminal(cookie: string, serverId: number) {
  const created = await call(`/api/servers/${serverId}/sessions`, { method: 'POST', cookie })
  expect(created.status).toBe(201)
  const { id } = await created.json<{ id: number }>()
  const response = await call(`/api/servers/${serverId}/terminal?session=${id}&cols=80&rows=24`, { cookie, headers: { Upgrade: 'websocket', Origin: ORIGIN } })
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  ws.accept()
  let closed: number | null = null
  ws.addEventListener('close', event => { closed = event.code })
  return { id, ws, closed: () => closed }
}

const recordingOf = (cookie: string, serverId: number, sessionId: number) => call(`/api/servers/${serverId}/sessions/${sessionId}/recording`, { cookie })
const ended = (sessionId: number) => dbSql(sql => sql.exec<{ end_reason: string | null }>('SELECT end_reason FROM srv_sessions WHERE id = ?', sessionId).one().end_reason)

async function setup() {
  const admin = await bootstrapAdmin()
  const online = await onlineServer(admin.cookie)
  expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)
  const member = await accountSession(admin.cookie, 'alice')
  expect((await reauth(member, MEMBER_PASSWORD)).status).toBe(200)
  return { admin, member, memberId: await userIdOf(member), ...online }
}

describe('access', () => {
  it('lets an admin give a member root access, logs it, and refuses what makes no sense', async () => {
    const { admin, member, memberId, server } = await setup()
    expect((await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie: member })).status).toBe(404)
    expect((await grant(member, server.id, memberId)).status).toBe(403)
    expect((await grant(admin.cookie, server.id, admin.user.id)).status).toBe(400)
    expect((await grant(admin.cookie, server.id, 9999)).status).toBe(400)
    expect((await grant(admin.cookie, 9999, memberId)).status).toBe(404)
    expect((await grant(admin.cookie, server.id, memberId)).status).toBe(201)
    expect((await grant(admin.cookie, server.id, memberId)).status).toBe(409)

    expect((await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie: member })).status).toBe(201)
    const access = await (await call(`/api/admin/servers/${server.id}/access`, { cookie: admin.cookie })).json<ServerAccess>()
    expect(access.grants).toMatchObject([{ user_id: memberId, user_name: 'alice', linux_user: 'root', granted_by: 'owner' }])
    expect(access.log).toMatchObject([{ action: 'grant', user_name: 'alice', linux_user: 'root', actor_name: 'owner' }])
  })

  it('closes the member’s running sessions when access is taken away', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    await grant(admin.cookie, server.id, memberId)
    const page = await terminal(member, server.id)
    const response = await revoke(admin.cookie, server.id, memberId)
    expect(await response.json()).toEqual({ revoked: true, closed: 1 })
    await until(() => page.closed() === TERMINAL_CLOSE.revoked)
    await until(() => agent.received(FRAME.close, page.id).length === 1)
    await until(async () => await ended(page.id) === 'forced')
    expect((await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie: member })).status).toBe(404)
    expect((await revoke(admin.cookie, server.id, memberId)).status).toBe(404)
    const access = await (await call(`/api/admin/servers/${server.id}/access`, { cookie: admin.cookie })).json<ServerAccess>()
    expect(access.grants).toEqual([])
    expect(access.log.map(entry => entry.action)).toEqual(['revoke', 'grant'])
  })
})

describe('recordings', () => {
  it('records output and resizes, never input, and plays only for the admin and the session’s owner', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    await grant(admin.cookie, server.id, memberId)
    const page = await terminal(member, server.id)
    page.ws.send(new TextEncoder().encode('mysql -p SECRET-INPUT\r'))
    await until(() => agent.received(FRAME.data, page.id).length === 1)
    agent.send(FRAME.data, page.id, 'halo dari server\r\n')
    page.ws.send(JSON.stringify({ t: 'resize', cols: 100, rows: 30 }))
    await until(() => agent.received(FRAME.resize, page.id).length === 1)
    agent.send(FRAME.exit, page.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(page.id) === 'exit')

    const played = await recordingOf(member, server.id, page.id)
    expect(played.status).toBe(200)
    const lines = (await played.text()).trim().split('\n').map(line => JSON.parse(line))
    expect(lines[0]).toMatchObject({ version: 2, width: 80, height: 24 })
    expect(lines.slice(1).map(([, type, data]) => [type, data])).toEqual([['o', 'halo dari server\r\n'], ['r', '100x30']])
    expect(JSON.stringify(lines)).not.toContain('SECRET-INPUT')
    expect((await recordingOf(admin.cookie, server.id, page.id)).status).toBe(200)

    const other = await accountSession(admin.cookie, 'bob')
    expect((await recordingOf(other, server.id, page.id)).status).toBe(404)
  })

  it('writes large output in chunks and joins them in order', async () => {
    const { admin, server, agent } = await setup()
    const page = await terminal(admin.cookie, server.id)
    for (let i = 0; i < 4; i++) agent.send(FRAME.data, page.id, `<${i}>` + 'x'.repeat(40_000))
    agent.send(FRAME.exit, page.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(page.id) === 'exit')
    const chunks = await env.RECORDINGS.list({ prefix: recordingPrefix(page.id) })
    expect(chunks.objects.length).toBeGreaterThan(1)
    const text = await (await recordingOf(admin.cookie, server.id, page.id)).text()
    const order = [...text.matchAll(/<(\d)>/g)].map(match => match[1])
    expect(order).toEqual(['0', '1', '2', '3'])
  })

  it('lists the history with how each session ended', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    await grant(admin.cookie, server.id, memberId)
    const mine = await terminal(admin.cookie, server.id)
    const theirs = await terminal(member, server.id)
    agent.send(FRAME.exit, mine.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(mine.id) === 'exit')

    const history = await (await call(`/api/servers/${server.id}/sessions`, { cookie: admin.cookie })).json<SessionHistoryEntry[]>()
    expect(history.map(entry => [entry.id, entry.end_reason, entry.recording])).toEqual([[theirs.id, null, true], [mine.id, 'exit', true]])
    const own = await (await call(`/api/servers/${server.id}/sessions`, { cookie: member })).json<SessionHistoryEntry[]>()
    expect(own.map(entry => entry.id)).toEqual([theirs.id])
  })

  it('deletes recordings 90 days after the session ended', async () => {
    const { admin, server, agent } = await setup()
    const old = await terminal(admin.cookie, server.id)
    const recent = await terminal(admin.cookie, server.id)
    for (const page of [old, recent]) {
      agent.send(FRAME.data, page.id, 'output\r\n')
      agent.send(FRAME.exit, page.id, JSON.stringify({ code: 0 }))
    }
    await until(async () => await ended(old.id) === 'exit' && await ended(recent.id) === 'exit')
    await dbSql(sql => sql.exec("UPDATE srv_sessions SET ended_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", old.id))

    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(old.id) })).objects).toEqual([])
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(recent.id) })).objects.length).toBe(1)
    expect((await recordingOf(admin.cookie, server.id, old.id)).status).toBe(410)
    const history = await (await call(`/api/servers/${server.id}/sessions`, { cookie: admin.cookie })).json<SessionHistoryEntry[]>()
    expect(history.find(entry => entry.id === old.id)?.recording).toBe(false)
  })
})

describe('deleted servers', () => {
  it('keeps the history and recordings for admins, and for nobody else', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    await grant(admin.cookie, server.id, memberId)
    const theirs = await terminal(member, server.id)
    agent.send(FRAME.data, theirs.id, 'jejak\r\n')
    agent.send(FRAME.exit, theirs.id, JSON.stringify({ code: 0 }))
    await until(async () => await ended(theirs.id) === 'exit')
    const running = await terminal(admin.cookie, server.id)
    const other = await onlineServer(admin.cookie, 'Web 2')
    const kept = await terminal(admin.cookie, other.server.id)
    const deleted = async () => (await (await call('/api/servers/deleted/sessions', { cookie: admin.cookie })).json<SessionHistoryEntry[]>())
      .map(entry => [entry.id, entry.server_name, entry.user_name, entry.end_reason, entry.recording])
    expect(await deleted()).toEqual([])

    expect((await call(`/api/admin/servers/${server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    await until(async () => await ended(running.id) === 'agent_lost')
    expect(await deleted()).toEqual([[running.id, 'Web 1', 'owner', 'agent_lost', true], [theirs.id, 'Web 1', 'alice', 'exit', true]])
    const played = await call(`/api/servers/deleted/sessions/${theirs.id}/recording`, { cookie: admin.cookie })
    expect(played.status).toBe(200)
    expect(await played.text()).toContain('jejak')
    // Only sessions of deleted servers, and only for admins.
    expect((await call(`/api/servers/deleted/sessions/${kept.id}/recording`, { cookie: admin.cookie })).status).toBe(404)
    expect((await call('/api/servers/deleted/sessions', { cookie: member })).status).toBe(400)
    expect((await call(`/api/servers/deleted/sessions/${theirs.id}/recording`, { cookie: member })).status).toBe(400)

    await dbSql(sql => sql.exec("UPDATE srv_sessions SET ended_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", theirs.id))
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect((await env.RECORDINGS.list({ prefix: recordingPrefix(theirs.id) })).objects).toEqual([])
    expect((await deleted()).map(([id]) => id)).toEqual([running.id])
  })
})
