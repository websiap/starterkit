// The reasons of failed sends: plain for staff, the channel's own words kept, and no secret in either (SPEC 7.7).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { explainSendError, NOT_SET_UP, sendErrorOf, withoutSecrets } from './channels/send-error'
import type { ChannelConfig, ChannelId, ThreadMessage } from './contract'
import { inDatabase, saveTelegram } from './testing'

afterEach(() => vi.unstubAllGlobals())

const telegram = (status: number, description: string) => `Telegram sendMessage HTTP ${status}: ${JSON.stringify({ ok: false, error_code: status, description })}`
const meta = (status: number, code: number, message = 'x') =>
  `WhatsApp Cloud API HTTP ${status}: ${JSON.stringify({ error: { message: `(#${code}) ${message}`, type: 'OAuthException', code, fbtrace_id: 'A' } })}`
const gowa = (status: number, code: string, message: string) => `GOWA send/message HTTP ${status}: ${JSON.stringify({ status, code, message, results: null })}`

it.each<[string, ChannelId, string, RegExp]>([
  ['blocked', 'telegram', telegram(403, 'Forbidden: bot was blocked by the user'), /memblokir bot/],
  ['account gone', 'telegram', telegram(403, 'Forbidden: user is deactivated'), /sudah dihapus/],
  ['never wrote', 'telegram', telegram(400, 'Bad Request: chat not found'), /mengirim pesan ke bot Anda lebih dulu/],
  ['wrong token', 'telegram', telegram(401, 'Unauthorized'), /token bot.*Koneksi Kanal/],
  ['misshapen token', 'telegram', telegram(404, 'Not Found'), /token bot/],
  ['too many', 'telegram', telegram(429, 'Too Many Requests: retry after 30'), /Terlalu banyak pesan/],
  ['expired token', 'whatsapp', meta(401, 190, 'Error validating access token: Session has expired'), /kedaluwarsa.*Koneksi Kanal/],
  ['expired token, cut off before the code', 'whatsapp', 'WhatsApp Cloud API HTTP 401: {"error":{"message":"Error validating', /kedaluwarsa/],
  ['no permission', 'whatsapp', meta(403, 10), /izin/],
  ['not on WhatsApp', 'whatsapp', meta(400, 131026, 'Message undeliverable'), /tidak terdaftar di WhatsApp/],
  ['24 hours', 'whatsapp', meta(400, 131047, 'Re-engagement message'), /24 jam/],
  ['test number', 'whatsapp', meta(400, 131030, 'Recipient phone number not in allowed list'), /nomor uji coba/],
  ['too many for one customer', 'whatsapp', meta(400, 131056), /Terlalu banyak pesan/],
  ['Meta is down and says so', 'whatsapp', meta(500, 131000), /tidak bisa dihubungi/],
  ['wrong password', 'gowa', 'GOWA send/message HTTP 401: Unauthorized', /kata sandinya/],
  ['number unlinked', 'gowa', gowa(401, 'NOT_LOGGED_IN', 'you are not logged in'), /menautkan nomornya lagi/],
  ['not on WhatsApp', 'gowa', gowa(400, 'INVALID_JID', 'recipient is not on WhatsApp'), /tidak terdaftar di WhatsApp/],
  ['anti-spam', 'gowa', gowa(429, 'WA_REACHOUT_TIMELOCK', 'error 463'), /Terlalu banyak pesan/],
  ['server off', 'gowa', 'GOWA send/message HTTP 530: error code: 1016', /server GOWA menyala/],
  ['not set up', 'gowa', NOT_SET_UP.gowa, /belum diatur lengkap/],
  ['something else', 'whatsapp', meta(400, 100), /menolak pesan ini/],
])('explains a message that did not arrive: %s (%s)', (_, channel, error, words) => {
  const { problem, uncertain } = explainSendError(channel, error)
  expect(problem).toMatch(words)
  expect(uncertain).toBe(false)
})

it.each<[ChannelId, string, RegExp]>([
  ['whatsapp', 'Kanal tidak menjawab dalam 15 detik.', /tidak menjawab tepat waktu/],
  ['telegram', 'The operation was aborted due to timeout', /tidak menjawab tepat waktu/],
  ['gowa', gowa(504, 'GATEWAY_TIMEOUT', 'Request timed out waiting for WhatsApp server response'), /tidak menjawab tepat waktu/],
  ['gowa', gowa(500, 'INTERNAL_SERVER_ERROR', 'timed out waiting for message send response'), /sedang bermasalah/],
  ['gowa', 'GOWA send/message HTTP 502: Bad Gateway', /sedang bermasalah/],
  ['gowa', 'Network connection lost.', /terputus/],
])('says that a message may have arrived: %s, %s', (channel, error, words) => {
  const { problem, uncertain } = explainSendError(channel, error)
  expect(problem).toMatch(words)
  expect(problem).toContain('mungkin sudah sampai')
  expect(uncertain).toBe(true)
})

it('keeps no secret of a channel, and leaves the rest of its words', () => {
  const cfg = { telegramBotToken: '123:ABCdef', waAccessToken: 'odd-token', gowaPassword: 'rahasia', waVerifyToken: 'abc' } as ChannelConfig
  expect(sendErrorOf(new Error('odd-token and rahasia at https://api.telegram.org/bot123:ABCdef/x abc'), cfg)).toBe('<TOKEN> and <TOKEN> at https://api.telegram.org/bot<TOKEN>/x abc')
  expect(withoutSecrets('Malformed access token EAAGm0PX4ZCpsBAKZAbc123')).toBe('Malformed access token <TOKEN>')
  expect(withoutSecrets('Authorization: Basic dXNlcjpwYXNz to http://user:pass@gowa.example.com/send')).toBe('Authorization: Basic <TOKEN> to http://gowa.example.com/send')
  const plain = 'Error validating access token: Session has expired. Basic authentication, Bearer token.'
  expect(withoutSecrets(plain)).toBe(plain)
})

describe('in the Inbox', () => {
  it('explains a failure that 0.1.3 kept, with the channel\'s words beside it and without a token', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await database(env).sapabotGetOrCreateConv('whatsapp', '628')
    const message = await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Halo' })
    await database(env).sapabotAppendMessage({ conversationId: id, role: 'assistant', content: 'Sampai' })
    // As 0.1.3 stored it: straight into the table.
    await inDatabase(({ sql }) => sql.exec('UPDATE sb_messages SET send_error = ? WHERE id = ?', meta(401, 190, 'Malformed access token EAAGm0PX4ZCpsBA'), message))
    const { messages } = await (await call(`/api/sapabot/inbox/${id}`, { cookie })).json<{ messages: ThreadMessage[] }>()
    expect(messages[0]).toMatchObject({ send_problem: expect.stringContaining('menolak token'), send_uncertain: false, send_error: expect.stringContaining('Malformed access token <TOKEN>') })
    expect(messages[1]).toMatchObject({ send_problem: null, send_uncertain: false, send_error: null })
  })

  it('explains to staff why their own reply was not sent', async () => {
    const { cookie } = await bootstrapAdmin()
    await saveTelegram()
    const { id } = await database(env).sapabotGetOrCreateConv('telegram', '9')
    vi.stubGlobal('fetch', async () => Response.json({ ok: false, description: 'Forbidden: bot was blocked by the user' }, { status: 403 }))
    const response = await call(`/api/sapabot/inbox/${id}/reply`, { method: 'POST', cookie, body: { text: 'Halo' } })
    expect(response.status).toBe(502)
    expect(await response.json()).toEqual({ error: expect.stringMatching(/^Pelanggan ini memblokir/), detail: expect.stringContaining('blocked by the user') })
    expect(await database(env).sapabotLastMessages(id)).toEqual([])
  })
})
