// Alerts (SPEC section 9): one per event, a switch per kind, and a failed delivery that does not stop monitoring.
// Telegram is a stub of the Bot API; email stops at the starter's outbox (its delivery is the mail plugin's tests).
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { encryptSecret } from '@/features/settings/crypto'
import { putSetting } from '@/features/settings/server'
import { addSite, connect, drain, fakeSite, main, raw } from '@/features/sites/test-helpers'
import type { AlertsOverview } from './contract'
import { raiseAlert } from './server'

afterEach(() => { vi.restoreAllMocks() })

const TOKEN = '123456:AAHk9vYbZ3xQe7Lm2Np4Rt6Uw8Yz0Ab1Cd3'
const CHAT = '-1001234567890'

/**
 * The fake WordPress site of sites/test-helpers.ts, with the Bot API (api.telegram.org) answered here first. `answer`
 * decides Telegram's reply; `sent` records each message.
 */
function stubTelegram() {
  const site = fakeSite()
  const stub = { site, sent: [] as { chat_id: string; text: string }[], answer: (): Response => Response.json({ ok: true, result: {} }) }
  const sites = vi.mocked(globalThis.fetch).getMockImplementation()!
  vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname !== 'api.telegram.org') return sites(input, init)
    stub.sent.push(JSON.parse(String(init?.body ?? '{}')))
    return stub.answer()
  })
  return stub
}

const saveAlerts = async (cookie: string, changes: Record<string, unknown>) => {
  const response = await call('/api/admin/settings/alerts', { method: 'PUT', cookie, body: { changes } })
  expect(response.status).toBe(200)
}
const telegramOn = (cookie: string) => saveAlerts(cookie, { 'alerts.botToken': TOKEN, 'alerts.chatId': CHAT })
const overview = async (cookie: string) => (await call('/api/alerts', { cookie })).json<AlertsOverview>()

/** Makes the site's uptime check due, then runs one alarm (checks, then alerts). */
async function check(id: number) {
  await raw("UPDATE mon_checks SET next_at = '2000-01-01T00:00:00.000Z' WHERE site_id = ?", id)
  await runInDurableObject(main(), (_, state) => state.storage.setAlarm(Date.now()))
  await runDurableObjectAlarm(main())
}
async function connected(cookie: string, site: ReturnType<typeof fakeSite>) {
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  return ticket.site.id
}
const broken = () => new Response('Fatal error', { status: 500 })
const fine = () => new Response('<title>Beranda</title>')

describe('down and back up (TC-20)', () => {
  it('sends one alert when an incident opens and one when it closes', { timeout: 30_000 }, async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await telegramOn(cookie)
    const id = await connected(cookie, telegram.site)

    telegram.site.home = broken
    await check(id)
    expect(telegram.sent).toEqual([])
    await check(id)
    await check(id)
    expect(telegram.sent.map(m => m.text.split('\n')[0])).toEqual(['🔴 Zaduna: situs turun'])
    expect(telegram.sent[0]).toMatchObject({ chat_id: CHAT, text: expect.stringContaining('Beranda menjawab HTTP 500.') })

    telegram.site.home = fine
    await check(id)
    await check(id)
    expect(telegram.sent.map(m => m.text.split('\n')[0])).toEqual(['🔴 Zaduna: situs turun', '🟢 Zaduna: situs naik lagi'])
    expect(telegram.sent[1].text).toMatch(/Turun selama \d+ menit\./)

    const log = (await overview(cookie)).log
    expect(log.map(entry => [entry.kind, entry.telegram, entry.email])).toEqual([['up', 'sent', 'off'], ['down', 'sent', 'off']])
    expect(JSON.stringify(log)).not.toContain(TOKEN)
  })

  it('sends one alert when a connected site stops answering, not one per failed sync', { timeout: 30_000 }, async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await telegramOn(cookie)
    const id = await connected(cookie, telegram.site)
    telegram.site.mode = 'firewall'
    for (let i = 0; i < 2; i++) {
      await call('/api/sites/sync', { method: 'POST', cookie, body: { ids: [id] } })
      await drain()
    }
    const lost = telegram.sent.filter(m => m.text.includes('koneksi terputus'))
    expect(lost).toHaveLength(1)
    expect(lost[0].text).toContain('Diblokir firewall situs (HTTP 403).')
  })
})

describe('switches and failures (TC-25)', () => {
  it('records nothing for a kind that is turned off', { timeout: 30_000 }, async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await telegramOn(cookie)
    await saveAlerts(cookie, { 'alerts.down': false })
    const id = await connected(cookie, telegram.site)
    telegram.site.home = broken
    await check(id)
    await check(id)
    expect(telegram.sent).toEqual([])
    expect((await overview(cookie)).log).toEqual([])
    expect(await raw('SELECT count(*) AS n FROM mon_incidents')).toEqual([{ n: 1 }])
  })

  it('keeps checking when Telegram refuses, and never sends the failed alert again', { timeout: 30_000 }, async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    await telegramOn(cookie)
    const id = await connected(cookie, telegram.site)
    telegram.answer = () => Response.json({ ok: false, description: 'Forbidden: bot was kicked from the group chat' }, { status: 403 })
    telegram.site.home = broken
    await check(id)
    await check(id)
    telegram.site.home = fine
    await check(id)
    const log = (await overview(cookie)).log
    expect(log.map(entry => [entry.kind, entry.telegram])).toEqual([['up', 'failed'], ['down', 'failed']])
    expect(log[1].telegram_error).toContain('bot was kicked')
    expect(telegram.sent).toHaveLength(2)
    await check(id)
    expect(telegram.sent).toHaveLength(2)
    expect((await raw<{ ended_at: string | null }>('SELECT ended_at FROM mon_incidents'))[0].ended_at).not.toBeNull()
  })

  it('records the event as not sent while Telegram is not set up', { timeout: 30_000 }, async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    const id = await connected(cookie, telegram.site)
    telegram.site.home = broken
    await check(id)
    await check(id)
    expect((await overview(cookie)).log.map(entry => [entry.kind, entry.telegram, entry.email])).toEqual([['down', 'off', 'off']])
    expect(telegram.sent).toEqual([])
  })
})

describe('email', () => {
  it('hands the alert to the outbox with the same text, when an address and SMTP are set', async () => {
    await runInDurableObject(main(), async (_, state) => {
      const sql = state.storage.sql
      for (const [key, value] of Object.entries({ 'mail.enabled': true, 'mail.host': 'smtp.kantor.id', 'mail.fromAddress': 'noreply@kantor.id', 'mail.username': 'noreply@kantor.id', 'alerts.email': 'pemilik@kantor.id' })) {
        putSetting(sql, key, value, null)
      }
      putSetting(sql, 'mail.password', await encryptSecret(env.SETTINGS_KEY, 'mail.password', 'rahasia'), null)
      const id = raiseAlert(sql, { kind: 'down', site: { id: 7, name: 'Toko', url: 'https://toko.example.com' }, detail: 'Beranda menjawab HTTP 502.' })
      const [mail] = sql.exec<{ to_address: string; subject: string; text_body: string; ref: string }>('SELECT to_address, subject, text_body, ref FROM mail_outbox').toArray()
      expect(mail).toEqual({ to_address: 'pemilik@kantor.id', subject: 'Toko: situs turun', text_body: '🔴 Toko: situs turun\nBeranda menjawab HTTP 502.\nhttps://toko.example.com', ref: `alerts:${id}` })
      expect(sql.exec('SELECT telegram, email FROM alr_log').toArray()).toEqual([{ telegram: 'off', email: 'queued' }])
    })
  })

  it('does not queue email while SMTP is off', async () => {
    await runInDurableObject(main(), (_, state) => {
      putSetting(state.storage.sql, 'alerts.email', 'pemilik@kantor.id', null)
      raiseAlert(state.storage.sql, { kind: 'up', site: { id: 7, name: 'Toko', url: null }, detail: '' })
      expect(state.storage.sql.exec('SELECT count(*) AS n FROM mail_outbox').one().n).toBe(0)
      expect(state.storage.sql.exec('SELECT email FROM alr_log').one().email).toBe('off')
    })
  })
})

describe('the Peringatan page', () => {
  it('sends a test even while every kind is off, and refuses when nothing is set up', { timeout: 20_000 }, async () => {
    const telegram = stubTelegram()
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/alerts/test', { method: 'POST', cookie })).status).toBe(400)
    await telegramOn(cookie)
    await saveAlerts(cookie, { 'alerts.down': false, 'alerts.up': false, 'alerts.lost': false })
    expect((await call('/api/alerts/test', { method: 'POST', cookie })).status).toBe(200)
    expect(telegram.sent).toMatchObject([{ chat_id: CHAT, text: '✅ Peringatan Jagawp sampai ke sini.' }])

    telegram.answer = () => Response.json({ ok: false, description: 'Bad Request: chat not found' }, { status: 400 })
    const refused = await call('/api/alerts/test', { method: 'POST', cookie })
    expect(refused.status).toBe(502)
    expect((await refused.json<{ error: string }>()).error).toBe('Telegram menolak: Bad Request: chat not found')

    const page = await overview(cookie)
    expect(page).toMatchObject({ telegram: true, email: { address: '', ready: false }, kinds: { down: false, up: false, lost: false } })
    expect(page.log.map(entry => [entry.kind, entry.telegram])).toEqual([['test', 'failed'], ['test', 'sent'], ['test', 'off']])
  })

  it('refuses members and malformed settings', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie, 'alice')
    expect((await call('/api/alerts', { cookie: member })).status).toBe(404)
    expect((await call('/api/alerts/test', { method: 'POST', cookie: member })).status).toBe(404)
    const bad = await call('/api/admin/settings/alerts', { method: 'PUT', cookie, body: { changes: { 'alerts.botToken': 'bukan-token', 'alerts.chatId': 'grup saya', 'alerts.email': 'bukan email' } } })
    expect(bad.status).toBe(422)
  })
})
