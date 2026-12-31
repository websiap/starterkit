import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call, PASSWORD } from '../../../tests/helpers'
import { alertsOn, stubTelegram } from '@/features/alerts/test-kit'
import { DOWN_AFTER_MS, type EnrollTicket, type Server } from './contract'
import { CLOSE } from './relay'
import { addServer, agent, connect, dbSql, enroll, list, serverOf, tokenOf, until } from './test-kit'

// Phase 1: servers, enrollment of an agent, and the agent's connection to the relay, with a fake agent.

describe('servers', () => {
  it('lets only admins add, rename, and delete servers, and shows the install command once', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    expect((await call('/api/admin/servers', { method: 'POST', cookie: member, body: { name: 'X' } })).status).toBe(403)
    expect((await call('/api/admin/servers', { method: 'POST', cookie: admin.cookie, body: { name: ' ' } })).status).toBe(400)

    const ticket = await addServer(admin.cookie)
    expect(ticket.command).toMatch(/^curl -fsSL http:\/\/example\.com\/install\.sh \| sudo sh -s [a-f0-9]{64}$/)
    expect(ticket.server).toMatchObject({ name: 'Web 1', enrolled: false, online: false })
    expect(JSON.stringify(await list(admin.cookie))).not.toContain(tokenOf(ticket))

    const renamed = await call(`/api/admin/servers/${ticket.server.id}`, { method: 'PATCH', cookie: admin.cookie, body: { name: 'Web utama' } })
    expect((await renamed.json<Server>()).name).toBe('Web utama')
    expect((await call('/api/admin/servers/999', { method: 'PATCH', cookie: admin.cookie, body: { name: 'X' } })).status).toBe(404)
    expect((await call(`/api/admin/servers/${ticket.server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect(await list(admin.cookie)).toEqual([])
  })

  it('shows a member only the servers granted to them', async () => {
    const admin = await bootstrapAdmin()
    const member = await accountSession(admin.cookie, 'alice')
    const granted = await addServer(admin.cookie, 'Granted')
    await addServer(admin.cookie, 'Other')
    expect(await list(member)).toEqual([])
    const memberId = (await (await call('/api/auth/me', { cookie: member })).json<{ user: { id: number } }>()).user.id
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec(`INSERT INTO srv_grants (server_id, user_id, created_at) VALUES (?, ?, 'now')`, granted.server.id, memberId)
    })
    expect((await list(member)).map(server => server.name)).toEqual(['Granted'])
    expect((await list(admin.cookie)).map(server => server.name)).toEqual(['Granted', 'Other'])
  })

  it('trades a token once, never an expired one, and stores only hashes', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    expect((await enroll('not-a-token')).status).toBe(400)
    expect((await enroll('a'.repeat(64))).status).toBe(401)

    const first = await enroll(tokenOf(ticket))
    expect(first.credential).toMatch(new RegExp(`^${ticket.server.id}\\.[a-f0-9]{64}$`))
    expect((await enroll(tokenOf(ticket))).status).toBe(401)
    expect((await serverOf(admin.cookie, ticket.server.id))?.enrolled).toBe(true)

    const stored = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) =>
      JSON.stringify(state.storage.sql.exec('SELECT * FROM srv_servers').toArray()))
    expect(stored).not.toContain(first.credential!.split('.')[1])

    const again = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => { state.storage.sql.exec('UPDATE srv_enroll_tokens SET expires_at = 0') })
    expect((await enroll(tokenOf(again))).status).toBe(401)
  })

  it('refuses an agent without a valid secret', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    expect((await call('/api/agent/connect', { headers: { Upgrade: 'websocket' } })).status).toBe(401)
    expect((await connect(`${ticket.server.id}.${'0'.repeat(64)}`)).status).toBe(401)
    expect((await call('/api/agent/connect', { headers: { Authorization: `Bearer ${credential}` } })).status).toBe(426)
  })

  it('marks the server online after the hello and offline when the agent drops', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    const fake = await agent(credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)
    expect(await serverOf(admin.cookie, ticket.server.id)).toMatchObject({ hostname: 'web-1', os: 'Ubuntu 24.04', arch: 'amd64', agent_version: '0.1.0' })

    fake.ws.send('ping')
    await until(() => fake.pongs.includes('pong'))

    fake.ws.close(1000)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === false)
  })

  it('closes an agent that sends a bad hello or an unknown frame', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    const badHello = await agent(credential!, { version: '' })
    await until(() => badHello.closed() === CLOSE.badFrame)
    const unknown = await agent(credential!, null)
    unknown.ws.send(new Uint8Array([99, 0, 0, 0, 0]))
    await until(() => unknown.closed() === CLOSE.badFrame)
    expect((await serverOf(admin.cookie, ticket.server.id))?.online).toBe(false)
  })

  it('keeps one connection per server: a new one replaces the old without going offline', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const { credential } = await enroll(tokenOf(ticket))
    const first = await agent(credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)
    const second = await agent(credential!)
    await until(() => first.closed() === CLOSE.replaced)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect((await serverOf(admin.cookie, ticket.server.id))?.online).toBe(true)
    expect(second.closed()).toBeNull()
  })

  it('keeps the old agent alive on reinstall until the new agent connects, then revokes the old one', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    await alertsOn(admin.cookie)
    const ticket = await addServer(admin.cookie)
    const old = await enroll(tokenOf(ticket))
    // First install writes secret_hash directly with no pending secret.
    const afterFirst = await dbSql(sql =>
      sql.exec<{ secret_hash: string | null; pending_secret_hash: string | null }>(
        'SELECT secret_hash, pending_secret_hash FROM srv_servers WHERE id = ?',
        ticket.server.id,
      ).one())
    expect(afterFirst.secret_hash).not.toBeNull()
    expect(afterFirst.pending_secret_hash).toBeNull()

    const oldAgent = await agent(old.credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)

    // Open a terminal on the old agent so we can verify reinstall ends old terminals cleanly.
    expect((await call('/api/servers/reauth', { method: 'POST', cookie: admin.cookie, body: { password: PASSWORD } })).status).toBe(200)
    const sess = await (await call(`/api/servers/${ticket.server.id}/sessions`, { method: 'POST', cookie: admin.cookie, body: {} })).json<{ id: number }>()
    const termResp = await call(`/api/servers/${ticket.server.id}/terminal?session=${sess.id}&cols=80&rows=24`, {
      headers: { Upgrade: 'websocket', Origin: 'http://example.com', Cookie: admin.cookie },
    })
    expect(termResp.status).toBe(101)
    const termWs = termResp.webSocket!
    termWs.accept()
    let termClose: number | null = null
    termWs.addEventListener('close', event => { termClose = event.code })

    // Reinstall enroll stores a pending secret (hash only) and leaves the old agent online and working.
    const again = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    const fresh = await enroll(tokenOf(again))
    const stored = await dbSql(sql => JSON.stringify(sql.exec('SELECT * FROM srv_servers WHERE id = ?', ticket.server.id).toArray()))
    expect(stored).not.toContain(fresh.credential!.split('.')[1])
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(oldAgent.closed()).toBeNull()
    expect(termClose).toBeNull()
    expect((await serverOf(admin.cookie, ticket.server.id))?.online).toBe(true)

    // Connecting with the pending secret atomically promotes it, revokes the old agent (4001), ends the old terminal
    // (4006), keeps the new socket open, and leaves watch/alarm state intact (no false down alert).
    const freshAgent = await agent(fresh.credential!)
    await until(() => oldAgent.closed() === CLOSE.revoked)
    await until(() => termClose === 4006)
    expect(freshAgent.closed()).toBeNull()
    expect((await connect(old.credential!)).status).toBe(401)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)

    const afterSwitch = await dbSql(sql =>
      sql.exec<{ pending_secret_hash: string | null }>(
        'SELECT pending_secret_hash FROM srv_servers WHERE id = ?',
        ticket.server.id,
      ).one())
    expect(afterSwitch.pending_secret_hash).toBeNull()

    // Old terminal row is recorded as agent_lost.
    const endedReason = await dbSql(sql =>
      sql.exec<{ end_reason: string | null }>('SELECT end_reason FROM srv_sessions WHERE id = ?', sess.id).one().end_reason)
    expect(endedReason).toBe('agent_lost')

    // Relay watch state stays 'up' (no spurious down/recovery alert after DOWN_AFTER_MS).
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + DOWN_AFTER_MS + 10_000)
      await runDurableObjectAlarm(env.RELAY.getByName(String(ticket.server.id)))
    } finally {
      vi.useRealTimers()
    }
    expect(telegram.sent).toEqual([])

    // Deleting the server closes the active agent with 4001 and refuses reconnect.
    expect((await call(`/api/admin/servers/${ticket.server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    await until(() => freshAgent.closed() === CLOSE.revoked)
    expect((await connect(fresh.credential!)).status).toBe(401)
  })

  it('replaces an earlier pending secret on a second enroll, keeps it valid across days, and deletes both on server delete', async () => {
    const admin = await bootstrapAdmin()
    const ticket = await addServer(admin.cookie)
    const old = await enroll(tokenOf(ticket))
    const oldAgent = await agent(old.credential!)
    await until(async () => (await serverOf(admin.cookie, ticket.server.id))?.online === true)

    // First pending enroll, then second pending enroll replaces it.
    const t1 = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    const pending1 = await enroll(tokenOf(t1))
    const t2 = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    const pending2 = await enroll(tokenOf(t2))

    expect((await connect(pending1.credential!)).status).toBe(401)
    expect(oldAgent.closed()).toBeNull()

    // Move time far ahead (7 days): old secret still works before, and pending secret is still valid and promotes.
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 7 * 24 * 60 * 60 * 1000)
      const oldReconnected = await agent(old.credential!)
      await until(() => oldAgent.closed() === CLOSE.replaced)
      const promoted = await agent(pending2.credential!)
      await until(() => oldReconnected.closed() === CLOSE.revoked)
      expect(promoted.closed()).toBeNull()
      expect((await connect(old.credential!)).status).toBe(401)
      const cleared = await dbSql(sql =>
        sql.exec<{ pending_secret_hash: string | null }>('SELECT pending_secret_hash FROM srv_servers WHERE id = ?', ticket.server.id).one())
      expect(cleared.pending_secret_hash).toBeNull()
    } finally {
      vi.useRealTimers()
    }

    // A pending secret also stops working if the server is deleted before it connects.
    const t3 = await (await call(`/api/admin/servers/${ticket.server.id}/token`, { method: 'POST', cookie: admin.cookie })).json<EnrollTicket>()
    const pending3 = await enroll(tokenOf(t3))
    expect((await call(`/api/admin/servers/${ticket.server.id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect((await connect(pending2.credential!)).status).toBe(401)
    expect((await connect(pending3.credential!)).status).toBe(401)
  })

  it('serves the install script with update mode, in-agent guard, and non-blocking restart', async () => {
    const response = await call('/install.sh')
    expect(response.status).toBe(200)
    const script = await response.text()
    expect(script).toContain("origin='http://example.com'")
    expect(script).not.toContain('__ORIGIN__')
    expect(script).toContain('run_update')
    expect(script).toContain('in_agent')
    expect(script).toContain('websiap-agent\\.service')
    expect(script).toContain('systemctl --no-block restart websiap-agent')
    expect(script).toContain('"$tmp/$file" enroll "$origin" "$token"')
  })
})

describe('home', () => {
  it('sends the site’s home to the app, whose home is the server list', async () => {
    const response = await call('/')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/app')
  })
})
