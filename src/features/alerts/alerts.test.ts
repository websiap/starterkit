import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { LOG_KEEP, type AlertsOverview } from './contract'
import { record } from './server'
import { CHAT, saveAlerts, stubTelegram, TOKEN } from './test-kit'
import { duration } from './telegram'

// The alerts plugin's own parts: settings, the admin's test message, and the log. Down and recovery alerts are
// tested with the relay, in src/features/servers/status.test.ts.

afterEach(() => { vi.restoreAllMocks() })

const overview = async (cookie: string) => (await call('/api/admin/alerts', { cookie })).json<AlertsOverview>()
const sendTest = (cookie: string) => call('/api/admin/alerts/test', { method: 'POST', cookie })

describe('alerts', () => {
  it('sends a test message once Telegram is set up, even while alerts are off, and logs it', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    expect(await overview(admin.cookie)).toEqual({ enabled: false, ready: false, log: [] })
    expect((await sendTest(admin.cookie)).status).toBe(400)
    expect(telegram.sent).toEqual([])

    await saveAlerts(admin.cookie, { 'alerts.botToken': TOKEN, 'alerts.chatId': CHAT })
    expect((await sendTest(admin.cookie)).status).toBe(200)
    expect(telegram.sent).toMatchObject([{ method: 'sendMessage', body: { chat_id: CHAT } }])

    telegram.answer = () => Response.json({ ok: false, description: 'Forbidden: bot was kicked from the group chat' }, { status: 403 })
    const refused = await sendTest(admin.cookie)
    expect(refused.status).toBe(502)
    expect((await refused.json<{ error: string }>()).error).toContain('bot was kicked')

    const after = await overview(admin.cookie)
    expect(after).toMatchObject({ enabled: false, ready: true })
    expect(after.log.map(entry => [entry.kind, entry.status])).toEqual([['test', 'failed'], ['test', 'sent'], ['test', 'off']])
    expect(JSON.stringify(after)).not.toContain(TOKEN)
  })

  it('refuses a malformed token or chat id, and members', async () => {
    const admin = await bootstrapAdmin()
    const bad = await call('/api/admin/settings/alerts', { method: 'PUT', cookie: admin.cookie, body: { changes: { 'alerts.botToken': 'not-a-token', 'alerts.chatId': 'grup saya' } } })
    expect(bad.status).toBe(422)
    const member = await accountSession(admin.cookie, 'alice')
    expect((await call('/api/admin/alerts', { cookie: member })).status).toBe(403)
    expect((await sendTest(member)).status).toBe(403)
  })

  it('keeps only the latest entries', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      for (let i = 0; i < LOG_KEEP + 5; i++) record(state.storage.sql, { kind: 'test', serverId: null, serverName: null, status: 'off', error: null })
      const { n, first } = state.storage.sql.exec<{ n: number; first: number }>('SELECT count(*) AS n, min(id) AS first FROM alr_log').one()
      expect([n, first]).toEqual([LOG_KEEP, 6])
    })
  })

  it('writes durations people read', () => {
    expect([duration(2 * 60_000), duration(61 * 60_000), duration(120 * 60_000), duration(26 * 3_600_000)]).toEqual(['2 menit', '1 jam 1 menit', '2 jam', '1 hari 2 jam'])
  })
})
