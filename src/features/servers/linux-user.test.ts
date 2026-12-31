import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN, PASSWORD } from '../../../tests/helpers'
import { CAP_LINUX_USER, TERMINAL_CLOSE, type ServerAccess, type SessionHistoryEntry, type TerminalEvent } from './contract'
import { FRAME } from './frames'
import { RELAY_HEADERS, TERMINAL } from './relay'
import { dbSql, HELLO, onlineServer, until } from './test-kit'

const MEMBER_PASSWORD = 'Permanent-member-123!'
const HELLO_WITH_USER = { ...HELLO, version: '0.3.0', caps: [CAP_LINUX_USER], sessions: [] as number[] }
const relayOf = (serverId: number) => env.RELAY.getByName(String(serverId))
const reauth = (cookie: string, password: string) => call('/api/servers/reauth', { method: 'POST', cookie, body: { password } })
const userIdOf = async (cookie: string) => (await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()).user.id
const grant = (cookie: string, serverId: number, body: object) => call(`/api/admin/servers/${serverId}/access`, { method: 'POST', cookie, body })
const changeGrant = (cookie: string, serverId: number, userId: number, body: object) =>
  call(`/api/admin/servers/${serverId}/access/${userId}`, { method: 'PATCH', cookie, body })
const accessOf = async (cookie: string, serverId: number) =>
  (await call(`/api/admin/servers/${serverId}/access`, { cookie })).json<ServerAccess>()
const ended = (sessionId: number) =>
  dbSql(sql => sql.exec<{ end_reason: string | null }>('SELECT end_reason FROM srv_sessions WHERE id = ?', sessionId).one().end_reason)

async function openTerminal(cookie: string, serverId: number, extraQuery = '') {
  const created = await call(`/api/servers/${serverId}/sessions`, { method: 'POST', cookie })
  expect(created.status).toBe(201)
  const { id, linux_user } = await created.json<{ id: number; linux_user: string }>()
  const response = await call(`/api/servers/${serverId}/terminal?session=${id}&cols=80&rows=24${extraQuery}`, {
    cookie,
    headers: { Upgrade: 'websocket', Origin: ORIGIN },
  })
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  const events: TerminalEvent[] = []
  let closed: number | null = null
  ws.addEventListener('message', event => {
    if (typeof event.data === 'string' && event.data !== 'pong') events.push(JSON.parse(event.data))
  })
  ws.addEventListener('close', event => { closed = event.code })
  ws.accept()
  return { id, linux_user, ws, events, closed: () => closed }
}

async function setup(hello: object = HELLO_WITH_USER) {
  const admin = await bootstrapAdmin()
  const online = await onlineServer(admin.cookie, 'Web 1', hello)
  expect((await reauth(admin.cookie, PASSWORD)).status).toBe(200)
  const member = await accountSession(admin.cookie, 'alice')
  const other = await accountSession(admin.cookie, 'bob')
  expect((await reauth(member, MEMBER_PASSWORD)).status).toBe(200)
  return { admin, member, other, memberId: await userIdOf(member), ...online }
}

describe('per-grant Linux accounts', () => {
  it('validates Linux login names strictly, refuses typing root as an account, and protects rights', async () => {
    const { admin, member, other, memberId, server } = await setup()
    // Member cannot grant or change accounts; other member gets 404 on the server.
    expect((await grant(member, server.id, { user_id: memberId, mode: 'account', linux_user: 'deploy' })).status).toBe(403)
    expect((await call(`/api/servers/${server.id}`, { cookie: other })).status).toBe(404)

    const badBodies = [
      { user_id: memberId },
      { user_id: memberId, mode: 'other', linux_user: 'deploy' },
      { user_id: memberId, mode: 'account', linux_user: '' },
      { user_id: memberId, mode: 'account', linux_user: 'root' },
      { user_id: memberId, mode: 'account', linux_user: 'Root' },
      { user_id: memberId, mode: 'account', linux_user: 'Deploy' },
      { user_id: memberId, mode: 'account', linux_user: '-deploy' },
      { user_id: memberId, mode: 'account', linux_user: '1deploy' },
      { user_id: memberId, mode: 'account', linux_user: 'deploy;rm' },
      { user_id: memberId, mode: 'account', linux_user: 'deploy ' },
      { user_id: memberId, mode: 'account', linux_user: 'deploy\n' },
      { user_id: memberId, mode: 'account', linux_user: '../etc' },
      { user_id: memberId, mode: 'account', linux_user: 'a'.repeat(33) },
    ]
    for (const body of badBodies) {
      expect((await grant(admin.cookie, server.id, body)).status, JSON.stringify(body)).toBe(400)
    }

    expect((await grant(admin.cookie, server.id, { user_id: memberId, mode: 'account', linux_user: 'deploy_1' })).status).toBe(201)
    expect((await changeGrant(member, server.id, memberId, { mode: 'root' })).status).toBe(403)
    expect((await changeGrant(admin.cookie, server.id, memberId, { mode: 'account', linux_user: 'deploy_1' })).status).toBe(400)
    expect((await changeGrant(admin.cookie, server.id, memberId, { mode: 'account', linux_user: 'root' })).status).toBe(400)
    expect((await changeGrant(admin.cookie, server.id, memberId, { mode: 'account', linux_user: 'bad;user' })).status).toBe(400)
  })

  it('opens non-root sessions with the granted account from Db, never from the browser, and records privileged groups', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    expect((await grant(admin.cookie, server.id, { user_id: memberId, mode: 'account', linux_user: 'deploy' })).status).toBe(201)

    // Attempt to spoof root via query param: ignored, Db decides `deploy`.
    const page = await openTerminal(member, server.id, '&linux_user=root&user=root')
    expect(page.linux_user).toBe('deploy')
    await until(() => agent.received(FRAME.open, page.id).length === 1)
    expect(JSON.parse(agent.received(FRAME.open, page.id)[0]!)).toEqual({ cols: 80, rows: 24, user: 'deploy' })

    agent.send(FRAME.info, page.id, JSON.stringify({ privileged_groups: ['sudo', 'docker'] }))
    await until(async () => (await accessOf(admin.cookie, server.id)).grants[0]?.privileged_groups?.length === 2)
    expect((await accessOf(admin.cookie, server.id)).grants[0]?.privileged_groups).toEqual(['sudo', 'docker'])

    const history = await (await call(`/api/servers/${server.id}/sessions`, { cookie: member })).json<SessionHistoryEntry[]>()
    expect(history[0]).toMatchObject({ id: page.id, linux_user: 'deploy' })

    // Admin still gets root with absent `user` field in open frame.
    const adminPage = await openTerminal(admin.cookie, server.id)
    expect(adminPage.linux_user).toBe('root')
    await until(() => agent.received(FRAME.open, adminPage.id).length === 1)
    expect(JSON.parse(agent.received(FRAME.open, adminPage.id)[0]!)).toEqual({ cols: 80, rows: 24 })
  })

  it('closes running and resumable sessions on account change, refuses resume, logs changes, and clears privileged groups', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    expect((await grant(admin.cookie, server.id, { user_id: memberId, mode: 'account', linux_user: 'deploy' })).status).toBe(201)
    const shown = await openTerminal(member, server.id)
    const waiting = await openTerminal(member, server.id)
    await until(() => agent.received(FRAME.open, shown.id).length === 1 && agent.received(FRAME.open, waiting.id).length === 1)
    agent.send(FRAME.info, shown.id, JSON.stringify({ privileged_groups: ['docker'] }))
    await until(async () => (await accessOf(admin.cookie, server.id)).grants[0]?.privileged_groups?.includes('docker') === true)

    waiting.ws.close(4000)
    await until(() => runInDurableObject(relayOf(server.id), (_, state) =>
      !!state.storage.kv.get<{ detachedAt: number | null }>(`session:${waiting.id}`)?.detachedAt))

    const changed = await changeGrant(admin.cookie, server.id, memberId, { mode: 'account', linux_user: 'ops' })
    expect(changed.status).toBe(200)
    expect(await changed.json()).toEqual({ ok: true, linux_user: 'ops', closed: 2 })
    await until(() => shown.closed() === TERMINAL_CLOSE.revoked)
    await until(() => agent.received(FRAME.close, shown.id).length === 1 && agent.received(FRAME.close, waiting.id).length === 1)
    await until(async () => await ended(shown.id) === 'forced' && await ended(waiting.id) === 'forced')

    // Resume of the old-account session must be refused.
    const back = await call(`/api/servers/${server.id}/terminal?session=${waiting.id}&cols=80&rows=24&resume=1`, {
      cookie: member,
      headers: { Upgrade: 'websocket', Origin: ORIGIN },
    })
    expect(back.status).toBe(101)
    let backClosed: number | null = null
    back.webSocket!.addEventListener('close', event => { backClosed = event.code })
    back.webSocket!.accept()
    await until(() => backClosed === TERMINAL_CLOSE.gone)

    const access = await accessOf(admin.cookie, server.id)
    expect(access.grants[0]).toMatchObject({ linux_user: 'ops', privileged_groups: null })
    expect(access.log.map(entry => [entry.action, entry.linux_user])).toEqual([['change', 'ops'], ['grant', 'deploy']])
  })

  it('refuses claiming a pending session whose grant account changed before the WebSocket claim', async () => {
    const { admin, member, memberId, server } = await setup()
    expect((await grant(admin.cookie, server.id, { user_id: memberId, mode: 'account', linux_user: 'deploy' })).status).toBe(201)
    const pending = await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie: member })
    expect(pending.status).toBe(201)
    const { id } = await pending.json<{ id: number }>()
    expect((await changeGrant(admin.cookie, server.id, memberId, { mode: 'account', linux_user: 'ops' })).status).toBe(200)
    const claim = await call(`/api/servers/${server.id}/terminal?session=${id}&cols=80&rows=24`, {
      cookie: member,
      headers: { Upgrade: 'websocket', Origin: ORIGIN },
    })
    expect(claim.status).toBe(404)
  })

  it('refuses old agents (without linux_user cap) for ordinary accounts in both API and relay, while keeping root working', async () => {
    const { admin, member, memberId, server, agent } = await setup(HELLO)
    expect((await grant(admin.cookie, server.id, { user_id: memberId, mode: 'account', linux_user: 'deploy' })).status).toBe(201)

    // Early refusal in POST /api/servers/:id/sessions.
    const refused = await call(`/api/servers/${server.id}/sessions`, { method: 'POST', cookie: member })
    expect(refused.status).toBe(409)
    expect((await refused.json<{ error: string }>()).error).toContain('memperbarui agent')

    // Defense-in-depth refusal directly inside the relay before FRAME.open.
    const directId = await dbSql(sql => sql.exec<{ id: number }>(
      `INSERT INTO srv_sessions (server_id, server_name, user_id, user_name, linux_user, created_at, started_at, login_hash)
       VALUES (?, ?, ?, 'alice', 'deploy', ?, ?, 'tok') RETURNING id`,
      server.id, server.name, memberId, Date.now(), new Date().toISOString(),
    ).one().id)
    const relayResponse = await relayOf(server.id).fetch(new Request(ORIGIN, {
      headers: {
        Upgrade: 'websocket',
        [RELAY_HEADERS.serverId]: String(server.id),
        [RELAY_HEADERS.role]: TERMINAL,
        [RELAY_HEADERS.sessionId]: String(directId),
        [RELAY_HEADERS.login]: 'tok',
        [RELAY_HEADERS.linuxUser]: 'deploy',
        [RELAY_HEADERS.idleMs]: '60000',
        [RELAY_HEADERS.maxMs]: '60000',
        [RELAY_HEADERS.cols]: '80',
        [RELAY_HEADERS.rows]: '24',
      },
    }))
    expect(relayResponse.status).toBe(409)
    expect(agent.received(FRAME.open, directId)).toEqual([])
    expect(await ended(directId)).toBe('closed')

    // Root sessions still work on the old agent.
    const adminPage = await openTerminal(admin.cookie, server.id)
    await until(() => agent.received(FRAME.open, adminPage.id).length === 1)
    expect(JSON.parse(agent.received(FRAME.open, adminPage.id)[0]!)).toEqual({ cols: 80, rows: 24 })
  })

  it('forwards exit reason from the agent to the terminal page, even when it exceeds the 123-byte WebSocket close limit', async () => {
    const { admin, member, memberId, server, agent } = await setup()
    expect((await grant(admin.cookie, server.id, { user_id: memberId, mode: 'account', linux_user: 'missing' })).status).toBe(201)
    const page = await openTerminal(member, server.id)
    await until(() => agent.received(FRAME.open, page.id).length === 1)
    const longReason = ('Direktori home é—' + 'a'.repeat(185)).slice(0, 200)
    expect(longReason.length).toBe(200)
    expect(new TextEncoder().encode(longReason).length).toBeGreaterThan(123)
    agent.send(FRAME.exit, page.id, JSON.stringify({ code: -1, reason: longReason }))
    await until(() => page.events.some(event => event.t === 'exit' && event.reason === longReason))
    await until(() => page.closed() === 1000)
    await until(async () => await ended(page.id) === 'exit')
  })
})
