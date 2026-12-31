import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { LOG_KEEP, type AlertsOverview } from './contract'
import { record } from './server'
import { CHAT, saveAlerts, stubTelegram, TOKEN } from './test-kit'
import { duration, sendTelegram } from './telegram'

afterEach(() => { vi.restoreAllMocks() })

const overview = async (cookie: string) => (await call('/api/admin/alerts', { cookie })).json<AlertsOverview>()
const sendTest = (cookie: string) => call('/api/admin/alerts/test', { method: 'POST', cookie })

describe('alerts', () => {
  it('sends a test message once Telegram is set up, even while alerts are off, and logs it without leaking the token', async () => {
    const telegram = stubTelegram()
    const admin = await bootstrapAdmin()
    expect(await overview(admin.cookie)).toEqual({ enabled: false, ready: false, log: [] })
    expect((await sendTest(admin.cookie)).status).toBe(400)
    expect(telegram.sent).toEqual([])

    await saveAlerts(admin.cookie, { 'alerts.botToken': TOKEN, 'alerts.chatId': CHAT })
    expect((await sendTest(admin.cookie)).status).toBe(200)
    expect(telegram.sent).toMatchObject([{ method: 'sendMessage', body: { chat_id: CHAT } }])

    telegram.answer = () => Response.json({ ok: false, description: `Forbidden: bad token ${TOKEN}` }, { status: 403 })
    const refused = await sendTest(admin.cookie)
    expect(refused.status).toBe(502)
    const refusedBody = await refused.text()
    expect(refusedBody).toContain('Forbidden')
    expect(refusedBody).not.toContain(TOKEN)

    const after = await overview(admin.cookie)
    expect(after).toMatchObject({ enabled: false, ready: true })
    expect(after.log.map(entry => [entry.kind, entry.status])).toEqual([['test', 'failed'], ['test', 'sent'], ['test', 'off']])
    expect(JSON.stringify(after)).not.toContain(TOKEN)
  })

  it('redacts token on network error as well', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error(`connect failed https://api.telegram.org/bot${TOKEN}/sendMessage`))
    await expect(sendTelegram({ token: TOKEN, chatId: CHAT }, 'hi')).rejects.toThrow('Telegram tidak bisa dihubungi.')
  })

  it('validates token, chat id, and 0-100 thresholds with exact SPEC messages, and enforces admin access', async () => {
    const admin = await bootstrapAdmin()
    const bad = await call('/api/admin/settings/alerts', {
      method: 'PUT',
      cookie: admin.cookie,
      body: { changes: { 'alerts.botToken': 'not-a-token', 'alerts.chatId': 'grup saya' } },
    })
    expect(bad.status).toBe(422)

    for (const key of ['alerts.cpuThreshold', 'alerts.memThreshold', 'alerts.diskThreshold']) {
      for (const badVal of [-1, 101]) {
        const res = await call('/api/admin/settings/alerts', {
          method: 'PUT',
          cookie: admin.cookie,
          body: { changes: { [key]: badVal } },
        })
        expect(res.status, `${key}=${badVal}`).toBe(422)
        const json = await res.json<{ error?: string; errors?: Record<string, string> }>()
        expect(json.errors?.[key] ?? json.error).toBe('Isi angka 0 sampai 100.')
      }
    }

    await saveAlerts(admin.cookie, { 'alerts.cpuThreshold': 80, 'alerts.memThreshold': 0, 'alerts.diskThreshold': 100 })

    const member = await accountSession(admin.cookie, 'alice')
    expect((await call('/api/admin/alerts')).status).toBe(401)
    expect((await call('/api/admin/alerts', { cookie: member })).status).toBe(403)
    expect((await sendTest(member)).status).toBe(403)
  })

  it('keeps only the latest 200 entries in alerts_log', async () => {
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      for (let i = 0; i < LOG_KEEP + 5; i++) {
        record(state.storage.sql, { kind: 'test', serverId: null, serverName: null, status: 'off', error: null })
      }
      const { n, first } = state.storage.sql.exec<{ n: number; first: number }>('SELECT count(*) AS n, min(id) AS first FROM alerts_log').one()
      expect([n, first]).toEqual([LOG_KEEP, 6])
    })
  })

  it('writes durations people read', () => {
    expect([duration(2 * 60_000), duration(61 * 60_000), duration(120 * 60_000), duration(26 * 3_600_000)]).toEqual([
      '2 menit',
      '1 jam 1 menit',
      '2 jam',
      '1 hari 2 jam',
    ])
  })
})
