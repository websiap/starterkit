import { env as workerEnv, exports } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { accountSession, bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'
import type { NotificationsPayload, OrgMembership } from './contract'
import type { TelegramBot } from './contract-automation'
import { telegramWebhookSecret } from './crypto'
import { runAlarm } from './scheduler'

type Account = { id: number; cookie: string }
type Call = { method: string; token: string; body: Record<string, unknown> }
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const TOKEN = `1234:${'a'.repeat(35)}`
const BOT = '/api/admin/alurkerja/telegram'

let admin: Account
/** Calls the routes made to Telegram. */
let setup: Call[]
let answer: (method: string) => Response
const ok = (result: unknown = true) => Response.json({ ok: true, result })
const no = (status: number, description: string) => Response.json({ ok: false, description }, { status })

const parse = (url: string, init?: RequestInit): Call => {
  const [, token, method] = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/(\w+)$/.exec(url)!
  return { token: token!, method: method!, body: JSON.parse(String(init?.body)) as Record<string, unknown> }
}

beforeEach(async () => {
  const { cookie, user } = await bootstrapAdmin()
  admin = { id: user.id, cookie }
  setup = []
  answer = (method) => ok(method === 'getMe' ? { username: 'kantor_bot' } : true)
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const sent = parse(String(input), init)
    setup.push(sent)
    return answer(sent.method)
  })
})
afterEach(() => vi.restoreAllMocks())

const stub = () => workerEnv.DB.get(workerEnv.DB.idFromName('main'))
const count = (table: string) => runInDurableObject(stub(), (_i, state) => state.storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ${table}`).one().n)

/** Runs the alarm as if it were `at`; returns the messages it sent. */
async function tick(at: number, reply: (sent: Call) => Response | Error = () => ok()) {
  const sent: Call[] = []
  let held = false
  await runInDurableObject(stub(), (_i, state) => runAlarm({
    sql: state.storage.sql, storage: state.storage, state, env: workerEnv,
    write: async (work) => { held = true; try { return await work() } finally { held = false } },
  }, {
    clock: () => at,
    fetcher: async (url, init) => {
      expect(held, 'no request while the write lock is held').toBe(false)
      const message = parse(url, init)
      sent.push(message)
      const result = reply(message)
      if (result instanceof Error) throw result
      return result
    },
  }))
  return sent
}

async function member(username: string): Promise<Account> {
  const cookie = await accountSession(admin.cookie, username, 'member')
  return { id: (await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()).userId, cookie }
}
const connectBot = (token = TOKEN) => call(BOT, { method: 'PUT', cookie: admin.cookie, body: { token } })
const bot = async () => (await (await call(BOT, { cookie: admin.cookie })).json<{ bot: TelegramBot | null }>()).bot
const bell = async (who: Account) => (await call('/api/alurkerja/notifications', { cookie: who.cookie })).json<NotificationsPayload>()

/** What Telegram does when someone writes to the bot. */
async function write(text: string, chat: Record<string, unknown> = {}, secret?: string) {
  const res = await exports.default.fetch(new Request(`${ORIGIN}/api/v1/telegram`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret ?? await telegramWebhookSecret(workerEnv.SETTINGS_KEY) },
    body: JSON.stringify({ update_id: 1, message: { text, chat: { id: 777, type: 'private', first_name: 'Rina', last_name: 'S', ...chat } } }),
  }))
  return { status: res.status, body: await res.json<{ method?: string; chat_id?: number; text?: string }>() }
}
async function code(who: Account): Promise<string> {
  const { url } = await (await call('/api/alurkerja/telegram', { method: 'POST', cookie: who.cookie })).json<{ url: string }>()
  expect(url).toMatch(/^https:\/\/t\.me\/kantor_bot\?start=[0-9a-f]{64}$/)
  return url.split('=')[1]!
}
const link = async (who: Account, chatId = 777) => write(`/start ${await code(who)}`, { id: chatId })

/** A personal task due in five days; its notices go to its owner only. */
async function personalTask(who: Account, title: string): Promise<number> {
  const res = await call('/api/alurkerja/tasks', { method: 'POST', cookie: who.cookie, body: { title, dueDate: new Date(Date.now() + 5 * DAY).toISOString().slice(0, 10) } })
  return (await res.json<{ dueAt: number }>()).dueAt
}

describe('TC-18: Telegram bot', () => {
  it('checks the token with Telegram, sets the webhook, and never shows the token again', async () => {
    expect(await bot()).toBeNull()
    expect((await bell(admin)).telegram).toBeNull()
    expect((await call('/api/alurkerja/telegram', { method: 'POST', cookie: admin.cookie })).status).toBe(404)

    const res = await connectBot()
    expect(res.status).toBe(200)
    expect(await res.text()).not.toContain(TOKEN)
    expect(setup.map((s) => [s.token, s.method])).toEqual([[TOKEN, 'getMe'], [TOKEN, 'setWebhook']])
    expect(setup[1]!.body).toMatchObject({ url: `${ORIGIN}/api/v1/telegram`, secret_token: await telegramWebhookSecret(workerEnv.SETTINGS_KEY), allowed_updates: ['message'] })
    expect(await bot()).toEqual({ botId: '1234', username: 'kantor_bot', origin: ORIGIN, linked: 0, lastError: null, lastErrorAt: null })
    const stored = await runInDurableObject(stub(), (_i, state) => state.storage.sql.exec<{ token_enc: string }>('SELECT token_enc FROM ak_telegram_bot').one().token_enc)
    expect(stored).not.toContain('aaaa')
  })

  it('is for admins, and keeps nothing when Telegram refuses', async () => {
    const rina = await member('rina')
    expect((await call(BOT, { method: 'PUT', cookie: rina.cookie, body: { token: TOKEN } })).status).toBe(403)
    expect((await connectBot('bukan token')).status).toBe(400)
    expect(setup).toEqual([])
    answer = (method) => (method === 'getMe' ? no(401, 'Unauthorized') : ok())
    const refused = await connectBot()
    expect([refused.status, (await refused.json<{ error: string }>()).error]).toEqual([400, 'Telegram menolak: Unauthorized'])
    vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error(`failed: https://api.telegram.org/bot${TOKEN}/getMe`))
    expect((await (await connectBot()).json<{ error: string }>()).error).toBe('Telegram tidak bisa dihubungi.')
    expect(await bot()).toBeNull()
  })

  it('keeps the chats for a new token of the same bot, and refuses another bot until it is disconnected', async () => {
    await connectBot()
    await link(admin)
    expect((await connectBot(`1234:${'b'.repeat(35)}`)).status).toBe(200)
    expect((await bot())!.linked).toBe(1)
    setup = []
    expect((await connectBot(`99:${'c'.repeat(35)}`)).status).toBe(409)
    expect(setup).toEqual([])

    // Telegram being down does not keep the bot.
    answer = () => no(500, 'x')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect((await call(BOT, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect(setup.map((s) => s.method)).toEqual(['deleteWebhook'])
    expect(await bot()).toBeNull()
    expect(await count('ak_telegram_links')).toBe(0)
  })
})

describe('TC-18: linking a chat', () => {
  beforeEach(async () => { await connectBot() })

  it('links the chat that sends the code, once', async () => {
    const rina = await member('rina')
    expect((await bell(rina)).telegram).toEqual({ bot: 'kantor_bot', chat: null })
    const start = `/start ${await code(rina)}`
    const done = await write(start)
    expect(done.body).toMatchObject({ method: 'sendMessage', chat_id: 777 })
    expect(done.body.text).toContain('Terhubung dengan akun rina')
    expect((await bell(rina)).telegram).toEqual({ bot: 'kantor_bot', chat: 'Rina S' })
    expect((await bell(admin)).telegram!.chat).toBeNull()
    expect((await write(start, { id: 888 })).body.text).toContain('kedaluwarsa')
    expect((await bot())!.linked).toBe(1)
  })

  it('refuses replaced and expired codes, groups, and callers without the secret', async () => {
    const [old, fresh] = [await code(admin), await code(admin)]
    expect((await write(`/start ${old}`)).body.text).toContain('kedaluwarsa')
    expect((await write(`/start ${fresh}`, {}, 'salah')).status).toBe(401)
    expect((await write(`/start ${fresh}`, { id: -5, type: 'group' })).body).toEqual({})
    await runInDurableObject(stub(), (_i, state) => { state.storage.sql.exec('UPDATE ak_telegram_codes SET expires_at = ?', Date.now() - 1) })
    expect((await write(`/start ${fresh}`)).body.text).toContain('kedaluwarsa')
    expect((await write('halo')).body.text).toContain('lonceng notifikasi')
    expect((await bot())!.linked).toBe(0)
  })

  it('unlinks from the app and with /stop', async () => {
    await link(admin)
    expect((await call('/api/alurkerja/telegram', { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect((await bell(admin)).telegram!.chat).toBeNull()
    await link(admin)
    expect((await write('/stop', { id: 5 })).body.text).toContain('tidak terhubung')
    expect((await write('/stop')).body.text).toContain('Terputus')
    expect((await bell(admin)).telegram!.chat).toBeNull()
  })
})

describe('TC-18: messages', () => {
  let rina: Account
  beforeEach(async () => {
    await connectBot()
    rina = await member('rina')
  })

  it('sends reminders to linked members only, several as one message', async () => {
    await link(rina)
    const dueAt = await personalTask(rina, 'Bayar pajak')
    await personalTask(rina, 'Kirim laporan')
    await personalTask(admin, 'Tugas admin')
    const sent = await tick(dueAt)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ token: TOKEN, method: 'sendMessage', body: { chat_id: '777' } })
    expect(sent[0]!.body.text).toBe(`Tugas "Bayar pajak" melewati tenggat\n${ORIGIN}/app\n\nTugas "Kirim laporan" melewati tenggat\n${ORIGIN}/app`)
    expect(await tick(dueAt + DAY)).toEqual([])
    expect(await count('ak_jobs')).toBe(0)
  })

  it('tries again after a failure, tells the admin, and gives up after the third retry', async () => {
    await link(rina)
    const dueAt = await personalTask(rina, 'Bayar pajak')
    expect(await tick(dueAt, () => no(429, 'Too Many Requests'))).toHaveLength(1)
    expect((await bot())!.lastError).toBe('Telegram menolak: Too Many Requests')
    expect(await tick(dueAt + MINUTE - 1)).toEqual([])
    expect(await tick(dueAt + MINUTE)).toHaveLength(1)
    expect((await bot())!.lastError).toBeNull()

    const next = await personalTask(rina, 'Lain')
    const down = () => new Error(`https://api.telegram.org/bot${TOKEN}`)
    let at = next + DAY
    for (const wait of [0, 1, 5, 30]) expect(await tick(at += wait * MINUTE, down)).toHaveLength(1)
    expect((await bot())!.lastError).toBe('Telegram tidak bisa dihubungi.')
    expect(await count('ak_jobs')).toBe(0)
  })

  it('unlinks a chat that blocked the bot and says so in the app', async () => {
    await link(rina)
    const dueAt = await personalTask(rina, 'Bayar pajak')
    await tick(dueAt, () => no(403, 'Forbidden: bot was blocked by the user'))
    const after = await bell(rina)
    expect(after.telegram!.chat).toBeNull()
    expect(after.items[0]!.title).toContain('Telegram terputus')
    expect((await bot())!.lastError).toBeNull()
    expect(await count('ak_jobs')).toBe(0)
  })

  it('sends nothing to an account that was turned off or unlinked meanwhile', async () => {
    await link(rina)
    const dueAt = await personalTask(rina, 'Bayar pajak')
    await call('/api/alurkerja/telegram', { method: 'DELETE', cookie: rina.cookie })
    expect(await tick(dueAt)).toEqual([])
    await link(rina)
    const next = await personalTask(rina, 'Lain')
    await runInDurableObject(stub(), (_i, state) => { state.storage.sql.exec('UPDATE users SET active = 0 WHERE id = ?', rina.id) })
    expect(await tick(next + DAY)).toEqual([])
    expect(await count('ak_jobs')).toBe(0)
  })

  it('leaves the rest of many chats for the next run of the alarm', async () => {
    await link(rina)
    const at = Date.now()
    await runInDurableObject(stub(), (_i, state) => {
      const sql = state.storage.sql
      for (let i = 0; i < 20; i++) sql.exec("INSERT INTO ak_jobs (kind, payload_json, run_at, created_at) VALUES ('telegram', ?, ?, ?)", JSON.stringify({ userId: 1000 + i, title: 'x', href: '' }), at - 1, at)
    })
    await tick(at)
    expect(await count('ak_jobs')).toBe(5)
    expect(await runInDurableObject(stub(), (_i, state) => state.storage.getAlarm())).toBeLessThanOrEqual(Date.now() + 1000)
    await tick(at)
    expect(await count('ak_jobs')).toBe(0)
  })
})
