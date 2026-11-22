import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORIGIN, accountSession, call } from '../../../tests/helpers'
import { deliver, emptyBucket, eml, setting, setup, sql, userId } from '../mailbox/fixtures'
import { MAX_PARTS, PART_SIZE, formatEmail, splitText } from './telegram'

// Forwarding to Telegram (docs/mailbox/SPEC.md "Telegram"): the settings, the forwarding after a message is stored, and
// the admin's status, test, and chat search. The Bot API is replaced by a stub that records each call.

const TOKEN = '123456:AAHk9vYbZ3xQe7Lm2Np4Rt6Uw8Yz0Ab1Cd3'
type Sent = { method: string; body: Record<string, unknown> }
let sent: Sent[] = []
let answer: (method: string) => Response = () => Response.json({ ok: true, result: {} })

beforeEach(() => {
  sent = []
  answer = () => Response.json({ ok: true, result: {} })
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname !== 'api.telegram.org') return real(input, init)
    const method = url.pathname.split('/').pop()!
    sent.push({ method, body: JSON.parse(String(init?.body ?? '{}')) })
    return answer(method)
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  await emptyBucket()
})

/**
 * Sets Telegram settings the way the admin page does: the token through POST /token (checked with a stubbed getMe), the
 * rest straight into the settings table (null deletes). The calls it makes to Telegram are not kept in `sent`.
 */
async function save(cookie: string, changes: Record<string, unknown>) {
  const { 'telegram.botToken': token, ...plain } = changes
  if (token !== undefined) {
    const keep = answer
    answer = () => Response.json({ ok: true, result: { username: 'surat_bot' } })
    expect((await call('/api/admin/mailbox-telegram/token', { method: 'POST', cookie, body: { token } })).status).toBe(200)
    answer = keep
    sent = []
  }
  for (const [key, value] of Object.entries(plain)) {
    if (value === null) await sql(db => db.exec('DELETE FROM settings WHERE key = ?', key))
    else await setting(key, value)
  }
}

/** A rule that sends the matching messages to Telegram. */
async function telegramRule(cookie: string, rule: Record<string, unknown> = {}) {
  const response = await call('/api/admin/mailbox-rules', { method: 'POST', cookie, body: { field: 'any', match: 'contains', action: 'store', telegram: true, ...rule } })
  expect(response.status).toBe(201)
}

/** Token, chat, forwarding on, and a rule sending every message. */
async function configured(changes: Record<string, unknown> = {}) {
  const world = await setup()
  await save(world.cookie, { 'telegram.botToken': TOKEN, 'telegram.chatId': '-1001234567890', 'telegram.enabled': true, ...changes })
  await telegramRule(world.cookie)
  return world
}
const messages = () => sent.filter(call => call.method === 'sendMessage')

describe('formatEmail', () => {
  const email = { id: 'e-1', fromAddress: 'laras@studio.example', fromName: 'Laras', toAddress: 'kerja@contoh.id', subject: 'Notulen', bodyText: 'Isi email.', attachments: 2 }
  const plain = (format: 'full' | 'short' | 'notify') => ({ format, rich: false })
  const APP = 'https://email.contoh.id'

  it('full: the sender, subject, attachment count, and link above the whole body', () => {
    expect(formatEmail(email, plain('full'), APP)).toEqual({ html: false, parts: [
      'Email baru untuk kerja@contoh.id\nDari: Laras <laras@studio.example>\nSubjek: Notulen\nLampiran: 2\nBuka: https://email.contoh.id/app/mail?m=e-1\n\nIsi email.',
    ] })
    expect(formatEmail({ ...email, fromName: '', subject: '', bodyText: '  ', attachments: 0 }, plain('full')).parts)
      .toEqual(['Email baru untuk kerja@contoh.id\nDari: laras@studio.example\nSubjek: (tanpa subjek)\n\n(tanpa isi teks)'])
  })

  it('short: the header and a snippet; notify: one line and the link', () => {
    const long = { ...email, bodyText: 'kata\n\n'.repeat(200) }
    const [short] = formatEmail(long, plain('short'), APP).parts
    expect(short).toMatch(/^Email baru untuk kerja@contoh.id\n.*\nBuka: https:\/\/email.contoh.id\/app\/mail\?m=e-1\n\nkata kata .*…$/s)
    expect(short!.split('\n\n')[1]!.length).toBeLessThanOrEqual(301)
    expect(formatEmail(long, plain('notify'), APP).parts).toEqual(['Laras: Notulen\nBuka: https://email.contoh.id/app/mail?m=e-1'])
    expect(formatEmail({ ...email, fromName: '' }, plain('notify')).parts).toEqual(['laras@studio.example: Notulen'])
  })

  it('rich: bold labels and a link in HTML, the mail\'s own text escaped', () => {
    const hostile = { ...email, fromName: '<b>Bos</b>', subject: 'A & B <script>', bodyText: '1 < 2 & 3 > 2' }
    expect(formatEmail(hostile, { format: 'full', rich: true }, APP)).toEqual({ html: true, parts: [
      '<b>Email baru</b> untuk kerja@contoh.id\n<b>Dari:</b> &lt;b&gt;Bos&lt;/b&gt; &lt;laras@studio.example&gt;\n<b>Subjek:</b> A &amp; B &lt;script&gt;\n' +
      '<b>Lampiran:</b> 2\n<a href="https://email.contoh.id/app/mail?m=e-1">Buka di aplikasi</a>\n\n1 &lt; 2 &amp; 3 &gt; 2',
    ] })
    expect(formatEmail(hostile, { format: 'notify', rich: true }).parts).toEqual(['<b>&lt;b&gt;Bos&lt;/b&gt;</b>: A &amp; B &lt;script&gt;'])
  })

  it('splits a long body under the limit, escaped or not, and stops after MAX_PARTS with a note', () => {
    const line = 'kata '.repeat(30) + '\n'
    const { parts } = formatEmail({ ...email, bodyText: line.repeat(100) }, plain('full'))
    expect(parts.length).toBe(4)
    expect(parts[1]).toMatch(/^\(lanjutan 2\)\n\n/)
    expect(parts.join('').split('kata').length - 1).toBe(3000)
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(PART_SIZE)

    const huge = formatEmail({ ...email, bodyText: line.repeat(2000) }, plain('full')).parts
    expect(huge.length).toBe(MAX_PARTS)
    expect(huge.at(-1)).toMatch(/terpotong, baca selengkapnya di aplikasi\)$/)
    for (const part of huge) expect(part.length).toBeLessThanOrEqual(PART_SIZE)

    // `&` becomes five characters: the parts still fit, and no entity is cut in half.
    const ampersands = formatEmail({ ...email, bodyText: '& '.repeat(5000) }, { format: 'full', rich: true }).parts
    expect(ampersands.length).toBe(MAX_PARTS)
    for (const part of ampersands) {
      expect(part.length).toBeLessThanOrEqual(PART_SIZE)
      expect(part.replace(/&(amp|lt|gt);/g, '')).not.toMatch(/&/)
    }
  })

  it('never cuts an emoji in half', () => {
    const pieces = splitText('😀'.repeat(50), 9)
    expect(pieces.join('')).toBe('😀'.repeat(50))
    for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(9)
  })
})

describe('forwarding after a message is stored', () => {
  it('sends the message to the saved chat once it is stored', async () => {
    await configured()
    expect(await deliver('kerja@contoh.id', eml({ subject: 'Faktur Oktober', text: 'Terlampir faktur.' }))).toEqual([])
    expect(messages()).toHaveLength(1)
    expect(messages()[0]!.body).toMatchObject({ chat_id: '-1001234567890' })
    const id = await sql(db => db.exec<{ id: string }>('SELECT id FROM mailbox_emails').one().id)
    // The link uses the address the admin saved the token from.
    expect(messages()[0]!.body.text).toBe(`Email baru untuk kerja@contoh.id\nDari: Laras Wibowo <laras@studio.example>\nSubjek: Faktur Oktober\nBuka: ${ORIGIN}/app/mail?m=${id}\n\nTerlampir faktur.`)
    expect(messages()[0]!.body).not.toHaveProperty('parse_mode')
  })

  it('sends only what a rule chooses, in that rule\'s style', async () => {
    const { cookie } = await setup()
    await save(cookie, { 'telegram.botToken': TOKEN, 'telegram.chatId': '-1001234567890', 'telegram.enabled': true })
    await deliver('kerja@contoh.id', eml({ subject: 'Tanpa aturan' }))
    expect(messages()).toEqual([])

    await telegramRule(cookie, { field: 'subject', value: 'faktur', telegramFormat: 'notify', telegramRich: true })
    await call('/api/admin/mailbox-rules', { method: 'POST', cookie, body: { field: 'from', match: 'contains', value: 'laras', action: 'store' } })
    await deliver('kerja@contoh.id', eml({ subject: 'Faktur & kuitansi' }))
    await deliver('kerja@contoh.id', eml({ subject: 'Rapat' })) // the second rule matches: stored, not sent
    expect(messages().map(call => call.body)).toEqual([expect.objectContaining({
      parse_mode: 'HTML', text: expect.stringMatching(/^<b>Laras Wibowo<\/b>: Faktur &amp; kuitansi\n<a href="http:\/\/[^"]+\/app\/mail\?m=[0-9a-f-]+">Buka di aplikasi<\/a>$/),
    })])
  })

  it('sends nothing while off, without a chat id, or for a refused message', async () => {
    const { cookie } = await configured({ 'telegram.enabled': false })
    await deliver('kerja@contoh.id')
    await save(cookie, { 'telegram.enabled': true, 'telegram.chatId': null })
    await deliver('kerja@contoh.id')
    await save(cookie, { 'telegram.chatId': '-1001234567890' })
    await setting('mailbox.catchAll', false)
    expect(await deliver('baru@contoh.id')).toEqual(['Address not found'])
    expect(sent).toEqual([])
  })

  it('keeps the message and accepts the delivery when Telegram fails', async () => {
    await configured()
    answer = () => Response.json({ ok: false, description: 'Bad Request: chat not found' }, { status: 400 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await deliver('kerja@contoh.id')).toEqual([])
    expect(await sql(db => db.exec('SELECT count(*) AS n FROM mailbox_emails').one().n)).toBe(1)
    expect(warn).toHaveBeenCalledWith('mailbox-telegram: forwarding failed', expect.any(String), 'Bad Request: chat not found')
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN)
  })
})

describe('settings and admin routes', () => {
  it('saves the app\'s address on the first visit of the page, for the links', async () => {
    const { cookie } = await setup()
    const appUrl = () => sql(db => db.exec<{ value: string }>("SELECT value FROM settings WHERE key = 'telegram.appUrl'").toArray()[0]?.value)
    expect(await appUrl()).toBeUndefined()
    expect(await (await call('/api/admin/mailbox-telegram', { cookie })).json()).toMatchObject({ appUrl: ORIGIN })
    expect(await appUrl()).toBe(JSON.stringify(ORIGIN))
  })

  it('lives only on /admin/telegram: hidden from the settings form, which refuses it', async () => {
    const { cookie } = await setup()
    const form = await (await call('/api/admin/settings', { cookie })).json<{ settings: Record<string, unknown> }>()
    expect(Object.keys(form.settings).filter(key => key.startsWith('telegram.'))).toEqual([])
    const put = await call('/api/admin/settings/mailbox-telegram', { method: 'PUT', cookie, body: { changes: { 'telegram.chatId': '42' } } })
    expect(put.status).toBe(422)
  })

  it('switches forwarding and takes a chat id typed by hand, checked', async () => {
    const { cookie } = await configured({ 'telegram.enabled': false })
    const patch = (body: Record<string, unknown>) => call('/api/admin/mailbox-telegram', { method: 'PATCH', cookie, body })
    for (const bad of [{ chatId: 'grup saya' }, { enabled: 'ya' }, {}]) expect((await patch(bad)).status).toBe(400)
    expect(await (await patch({ chatId: ' @kanal_surat ', enabled: true })).json()).toMatchObject({ enabled: true, chatId: '@kanal_surat' })
    expect(await (await patch({ enabled: false })).json()).toMatchObject({ enabled: false, chatId: '@kanal_surat' })
    expect(await sql(db => db.exec<{ updated_by: number }>("SELECT updated_by FROM settings WHERE key = 'telegram.enabled'").one().updated_by)).toBe(await userId('owner'))
  })

  it('reports the state without the token, to admins only', async () => {
    const { cookie } = await configured()
    const response = await call('/api/admin/mailbox-telegram', { cookie })
    const text = await response.text()
    expect(JSON.parse(text)).toEqual({ enabled: true, tokenSaved: true, tokenUsable: true, settingsKeyMissing: false, chatId: '-1001234567890', rules: 1, appUrl: ORIGIN })
    expect(text).not.toContain(TOKEN)
    const member = await accountSession(cookie, 'budi')
    for (const path of ['', '/chats']) expect((await call(`/api/admin/mailbox-telegram${path}`, { cookie: member })).status).toBe(403)
    expect((await call('/api/admin/mailbox-telegram', { method: 'PATCH', cookie: member, body: { enabled: false } })).status).toBe(403)
    expect((await call('/api/admin/mailbox-telegram/test', { method: 'POST', cookie: member, body: {} })).status).toBe(403)
  })

  it('sends a test message even while forwarding is off, and passes on a refusal', async () => {
    const { cookie } = await setup()
    const test = () => call('/api/admin/mailbox-telegram/test', { method: 'POST', cookie, body: {} })
    expect(await (await test()).json()).toEqual({ error: 'Simpan token bot dulu.' })
    await save(cookie, { 'telegram.botToken': TOKEN })
    expect(await (await test()).json()).toEqual({ error: 'Hubungkan sebuah chat dulu.' })
    await save(cookie, { 'telegram.chatId': '42' })
    expect((await test()).status).toBe(200)
    expect(messages()[0]!.body).toMatchObject({ chat_id: '42' })

    answer = () => Response.json({ ok: false, description: 'Bad Request: group chat was upgraded to a supergroup chat', parameters: { migrate_to_chat_id: -1009 } }, { status: 400 })
    const refused = await test()
    expect(refused.status).toBe(502)
    expect(await refused.json()).toEqual({ error: 'Telegram menolak: Bad Request: group chat was upgraded to a supergroup chat. Grup ini pindah: ganti chat id menjadi -1009.' })
  })

  it('lists the chats that wrote to the bot', async () => {
    const { cookie } = await configured()
    answer = method => Response.json({
      ok: true,
      result: method === 'getMe' ? { username: 'surat_bot' } : [
        { message: { chat: { id: 77, type: 'private', first_name: 'Sari', last_name: 'Dewi' } } },
        { my_chat_member: { chat: { id: -1001234567890, type: 'supergroup', title: 'Tim Email' } } },
        { message: { chat: { id: 77, type: 'private', first_name: 'Sari' } } },
        { edited_message: {} },
      ],
    })
    const response = await call('/api/admin/mailbox-telegram/chats', { cookie })
    expect(await response.json()).toEqual({
      bot: 'surat_bot',
      chats: [{ id: '77', type: 'private', title: 'Sari' }, { id: '-1001234567890', type: 'supergroup', title: 'Tim Email' }],
    })
  })})

describe('connecting with one tap', () => {
  const start = (cookie: string) => call(`${API}/connect`, { method: 'POST', cookie, body: {} })
  const check = (cookie: string, code: string) => call(`${API}/connect/check`, { method: 'POST', cookie, body: { code } })
  const status = async (cookie: string) => (await call(API, { cookie })).json<{ enabled: boolean; chatId: string; tokenUsable: boolean }>()
  const API = '/api/admin/mailbox-telegram'

  it('checks the token with Telegram before saving it', async () => {
    const { cookie } = await setup()
    answer = () => Response.json({ ok: false, description: 'Unauthorized' }, { status: 401 })
    const refused = await call(`${API}/token`, { method: 'POST', cookie, body: { token: TOKEN } })
    expect(refused.status).toBe(502)
    expect(await refused.json()).toEqual({ error: 'Telegram menolak: Unauthorized' })
    expect((await status(cookie)).tokenUsable).toBe(false)
    expect((await call(`${API}/token`, { method: 'POST', cookie, body: { token: 'bukan' } })).status).toBe(400)

    answer = () => Response.json({ ok: true, result: { username: 'surat_bot' } })
    const saved = await call(`${API}/token`, { method: 'POST', cookie, body: { token: ` ${TOKEN} ` } })
    expect(await saved.json()).toEqual({ bot: 'surat_bot' })
    expect((await status(cookie)).tokenUsable).toBe(true)
    expect(sent.map(call => call.method)).toEqual(['getMe', 'getMe'])
  })

  it('gives links with a fresh code, then saves the chat that pressed Start with it and turns forwarding on', async () => {
    const { cookie } = await setup()
    await save(cookie, { 'telegram.botToken': TOKEN })
    let updates: unknown[] = []
    answer = method => Response.json({ ok: true, result: method === 'getMe' ? { username: 'surat_bot' } : method === 'getUpdates' ? updates : {} })

    const started = await (await start(cookie)).json<{ bot: string; code: string; links: { private: string; group: string } }>()
    expect(started.code).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(started.links).toEqual({ private: `https://t.me/surat_bot?start=${started.code}`, group: `https://t.me/surat_bot?startgroup=${started.code}` })
    expect((await (await start(cookie)).json<{ code: string }>()).code).not.toBe(started.code)

    // Nothing yet, then a stranger's /start with another code, then the group's.
    expect(await (await check(cookie, started.code)).json()).toEqual({ chat: null })
    updates = [
      { update_id: 10, message: { chat: { id: 5, type: 'private', first_name: 'Orang' }, text: '/start abcdefghijklmnopqrstuv' } },
      { update_id: 11, message: { chat: { id: -100777, type: 'supergroup', title: 'Tim Email' }, text: `/start@surat_bot ${started.code}` } },
    ]
    sent = []
    expect(await (await check(cookie, started.code)).json()).toEqual({ chat: { id: '-100777', type: 'supergroup', title: 'Tim Email' } })
    expect(sent.map(call => call.method)).toEqual(['getUpdates', 'getUpdates', 'sendMessage'])
    expect(sent[1]!.body).toMatchObject({ offset: 12 })
    expect(sent[2]!.body).toMatchObject({ chat_id: '-100777' })
    expect(await status(cookie)).toMatchObject({ enabled: true, chatId: '-100777' })

    expect((await call(`${API}/disconnect`, { method: 'POST', cookie, body: {} })).status).toBe(200)
    expect(await status(cookie)).toMatchObject({ enabled: false, chatId: '', tokenUsable: true })
  })

  it('refuses a malformed code, a missing token, and members', async () => {
    const { cookie } = await setup()
    expect((await check(cookie, 'pendek')).status).toBe(400)
    expect((await check(cookie, 'a'.repeat(22))).status).toBe(400)
    expect(await (await start(cookie)).json()).toEqual({ error: 'Simpan token bot dulu.' })
    const member = await accountSession(cookie, 'budi')
    for (const path of ['/token', '/connect', '/connect/check', '/disconnect']) {
      expect((await call(`${API}${path}`, { method: 'POST', cookie: member, body: {} })).status).toBe(403)
    }
  })

  it('explains a webhook that blocks getUpdates', async () => {
    const { cookie } = await setup()
    await save(cookie, { 'telegram.botToken': TOKEN })
    answer = () => Response.json({ ok: false, description: "Conflict: can't use getUpdates method while webhook is active" }, { status: 409 })
    const response = await check(cookie, 'a'.repeat(22))
    expect(response.status).toBe(502)
    expect((await response.json<{ error: string }>()).error).toContain('buat bot baru khusus untuk aplikasi ini')
  })
})
