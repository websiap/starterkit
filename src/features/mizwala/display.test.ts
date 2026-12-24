import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, ORIGIN } from '../../../tests/helpers'
import type { Screen, Snapshot, TickerRow } from './contract'
import { displayConfig } from './lib/config'
import { DEFAULT_PHASES } from './lib/phases'
import { fillTicker } from './lib/ticker'

async function pairedTv() {
  const { cookie } = await bootstrapAdmin()
  const pair = await call('/api/tv/pair', { method: 'POST', body: {} })
  const { code } = await pair.json<{ code: string }>()
  const approved = await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name: 'TV' } })
  expect(approved.status).toBe(201)
  return { cookie, screen: cookieOf(pair), id: (await approved.json<{ screens: Screen[] }>()).screens[0].id }
}

describe('running text shortcodes', () => {
  it('fills known shortcodes, keeps unknown braces, and leaves out rows with a missing value', () => {
    const rows = [
      { label: 'Imam', text: 'Imam {imam}, muadzin {muadzin}' },
      { label: '', text: 'Saldo kas {kas}' },
      { label: 'Info', text: 'Kode {promo} tetap tertulis' },
      { label: 'Kosong', text: '{quote}' },
    ]
    expect(fillTicker(rows, { imam: 'Ust. Ahmad', muadzin: 'Budi' })).toEqual([
      { label: 'Imam', text: 'Imam Ust. Ahmad, muadzin Budi' },
      { label: 'Info', text: 'Kode {promo} tetap tertulis' },
    ])
  })
})

describe('display settings', () => {
  it('falls back to the defaults for missing or out-of-range values', () => {
    expect(displayConfig({})).toMatchObject({ template: 'mozaik', palette: 'pelangi', textScale: 100, showLogo: true, showIqomah: true, tickerSeconds: 10, phases: DEFAULT_PHASES, sholatScreen: 'clock', beep: false })
    // Hiding the iqomah times leaves the wait, and with it the countdown, as it was.
    expect(displayConfig({ 'mizwala.showIqomah': false })).toMatchObject({ showIqomah: false, phases: DEFAULT_PHASES })
    const custom = displayConfig({ 'mizwala.template': 'panggung', 'mizwala.textScale': 300, 'mizwala.iqomahMaghrib': 3, 'mizwala.phasesOn': false, 'mizwala.tickerSpeed': 'fast' })
    expect(custom).toMatchObject({ template: 'panggung', textScale: 100, tickerSeconds: 7, phases: { on: false, iqomahMin: { maghrib: 3, subuh: 10 } } })
  })

  it('saves through the settings API with range checks', async () => {
    const { cookie } = await bootstrapAdmin()
    const save = (section: string, changes: Record<string, unknown>) => call(`/api/admin/settings/${section}`, { method: 'PUT', cookie, body: { changes } })
    const refused = await save('fase', { 'mizwala.adzanMin': 0, 'mizwala.iqomahIsya': 31 })
    expect(refused.status).toBe(422)
    expect(Object.keys((await refused.json<{ errors: Record<string, string> }>()).errors).sort()).toEqual(['mizwala.adzanMin', 'mizwala.iqomahIsya'])
    expect((await save('tampilan', { 'mizwala.template': 'fokus', 'mizwala.palette': 'malam', 'mizwala.textScale': 120 })).status).toBe(200)
    expect((await save('fase', { 'mizwala.iqomahMaghrib': 7, 'mizwala.sholatScreen': 'black' })).status).toBe(200)
  })
})

describe('running text API', () => {
  it('adds, edits, hides, reorders, and deletes rows; only shown rows reach the screen', async () => {
    const { cookie, screen } = await pairedTv()
    const rows = async (response: Response) => (await response.json<{ rows: TickerRow[] }>()).rows
    const post = (body: unknown) => call('/api/admin/mizwala/ticker', { method: 'POST', cookie, body })
    const patch = (id: number, body: unknown) => call(`/api/admin/mizwala/ticker/${id}`, { method: 'PATCH', cookie, body })
    await post({ label: 'Info', text: 'Kajian Ahad pagi' })
    const [first, second] = await rows(await post({ text: '  Jaga   kebersihan  ' }))
    expect([first.label, second.label, second.text, second.enabled]).toEqual(['Info', '', 'Jaga kebersihan', true])
    expect((await post({ text: '' })).status).toBe(400)
    expect((await post({ label: 'x'.repeat(41), text: 'a' })).status).toBe(400)

    expect((await rows(await patch(second.id, { move: 'up' }))).map(row => row.id)).toEqual([second.id, first.id])
    expect((await rows(await patch(second.id, { move: 'up' }))).map(row => row.id)).toEqual([second.id, first.id])
    expect((await rows(await patch(first.id, { label: 'Info', text: 'Kajian Ahad pagi', enabled: false })))[1].enabled).toBe(false)
    expect((await (await call('/api/tv/snapshot', { cookie: screen })).json<Snapshot>()).ticker).toEqual([{ label: '', text: 'Jaga kebersihan' }])

    expect((await call(`/api/admin/mizwala/ticker/${first.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/admin/mizwala/ticker/${first.id}`, { method: 'DELETE', cookie })).status).toBe(404)
    expect((await patch(999, { move: 'down' })).status).toBe(404)
  })
})

describe('test on TV', () => {
  it('sends the phase to connected screens and says how many got it', async () => {
    const { cookie, screen } = await pairedTv()
    const test = (phase: unknown) => call('/api/admin/mizwala/test-phase', { method: 'POST', cookie, body: { phase } })
    expect(await (await test('adzan')).json()).toEqual({ screens: 0 })
    const response = await call('/api/tv/live', { cookie: screen, headers: { Upgrade: 'websocket', Origin: ORIGIN } })
    const ws = response.webSocket!
    ws.accept()
    const message = Promise.withResolvers<string>()
    ws.addEventListener('message', event => message.resolve(String(event.data)), { once: true })
    expect(await (await test('iqomah')).json()).toEqual({ screens: 1 })
    expect(JSON.parse(await message.promise)).toEqual({ type: 'test', phase: 'iqomah' })
    expect((await test('normal')).status).toBe(400)
    expect((await test('dansa')).status).toBe(400)
    expect(await (await test(null)).json()).toEqual({ screens: 1 })
    ws.close()
  })
})
