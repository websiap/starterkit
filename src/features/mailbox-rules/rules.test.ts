import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession, call } from '../../../tests/helpers'
import { addAlias, deliver, emptyBucket, eml, setting, setup, sql } from '../mailbox/fixtures'
import { matches, parseRule, type RuleInfo, type RuleInput } from './contract'

// Routing rules (docs/mailbox/SPEC.md "Routing rules"): the admin API, the order, and what each action does to a
// delivery through the Worker's email handler.

afterEach(async () => {
  vi.restoreAllMocks()
  await emptyBucket()
})

const API = '/api/admin/mailbox-rules'
const rule = (input: Partial<RuleInput>) => ({ field: 'from', match: 'contains', value: 'promo', action: 'store', ...input })
const create = async (cookie: string, input: Partial<RuleInput>) => {
  const response = await call(API, { method: 'POST', cookie, body: rule(input) })
  expect(response.status).toBe(201)
  return response.json<RuleInfo>()
}
const list = async (cookie: string) => (await (await call(API, { cookie })).json<{ items: RuleInfo[] }>()).items
const stored = () => sql(db => db.exec<{ subject: string }>('SELECT subject FROM mailbox_emails ORDER BY received_at, rowid').toArray().map(row => row.subject))
const aliasCount = () => sql(db => db.exec('SELECT count(*) AS n FROM mailbox_aliases').one().n)

describe('rule input and matching', () => {
  it('needs a condition, a value, and an action; forwarding needs an address', () => {
    expect(parseRule({ field: 'from', match: 'contains', value: ' Promo ', action: 'reject' }))
      .toEqual({ name: '', field: 'from', match: 'contains', value: 'promo', action: 'reject', forwardTo: '', keepCopy: false, telegram: false, telegramFormat: 'full', telegramRich: false, enabled: true })
    expect(parseRule({ field: 'to', match: 'equals', value: 'a@contoh.id', action: 'forward', forwardTo: 'Bendahara@Gmail.com' }))
      .toMatchObject({ forwardTo: 'bendahara@gmail.com', keepCopy: true })
    for (const bad of [{ field: 'body' }, { match: 'regex' }, { value: '' }, { value: 'x'.repeat(201) }, { action: 'delete' }, { action: 'forward' }, { action: 'forward', forwardTo: 'bukan alamat' }, { enabled: 'ya' }]) {
      expect(parseRule({ ...rule({}), ...bad } as Record<string, unknown>)).toBeNull()
    }
  })

  it('takes "every message" without a value, and Telegram only for a message that is stored', () => {
    expect(parseRule({ field: 'any', match: 'contains', value: 'diabaikan', action: 'store', telegram: true, telegramFormat: 'notify', telegramRich: true }))
      .toMatchObject({ field: 'any', value: '', telegram: true, telegramFormat: 'notify', telegramRich: true })
    expect(parseRule({ ...rule({}), telegram: true, telegramRich: true })).toMatchObject({ telegram: true, telegramFormat: 'full', telegramRich: true })
    expect(parseRule({ ...rule({}), telegramRich: true })).toMatchObject({ telegram: false, telegramRich: false })
    for (const bad of [
      { action: 'reject', telegram: true }, { action: 'drop', telegram: true },
      { action: 'forward', forwardTo: 'a@gmail.com', keepCopy: false, telegram: true },
      { telegram: true, telegramFormat: 'html' }, { telegram: 'ya' },
    ]) expect(parseRule({ ...rule({}), ...bad } as Record<string, unknown>)).toBeNull()
    expect(parseRule({ ...rule({}), action: 'forward', forwardTo: 'a@gmail.com', telegram: true })).toMatchObject({ keepCopy: true, telegram: true })
    expect(matches({ field: 'any', match: 'contains', value: '' }, { to: 'x@contoh.id', from: [], subject: '' })).toBe(true)
  })

  it('compares without case; the sender matches on any of its forms', () => {
    const envelope = { to: 'tagihan@contoh.id', from: ['bounce@toko.example', 'promo@toko.example', 'toko serba ada'], subject: 'diskon 50%' }
    expect(matches({ field: 'from', match: 'equals', value: 'promo@toko.example' }, envelope)).toBe(true)
    expect(matches({ field: 'from', match: 'starts', value: 'toko serba' }, envelope)).toBe(true)
    expect(matches({ field: 'to', match: 'ends', value: '@contoh.id' }, envelope)).toBe(true)
    expect(matches({ field: 'subject', match: 'contains', value: 'diskon' }, envelope)).toBe(true)
    expect(matches({ field: 'subject', match: 'equals', value: 'diskon' }, envelope)).toBe(false)
  })
})

describe('admin API', () => {
  it('is for admins only', async () => {
    const { cookie } = await setup()
    const member = await accountSession(cookie, 'budi')
    expect((await call(API, { cookie: member })).status).toBe(403)
    expect((await call(API, { method: 'POST', cookie: member, body: rule({}) })).status).toBe(403)
  })

  it('creates in order, moves, edits, and deletes', async () => {
    const { cookie } = await setup()
    const a = await create(cookie, { value: 'a' })
    const b = await create(cookie, { value: 'b' })
    const c = await create(cookie, { value: 'c' })
    expect((await list(cookie)).map(r => r.value)).toEqual(['a', 'b', 'c'])
    expect((await call(`${API}/${c.id}/move`, { method: 'POST', cookie, body: { direction: 'up' } })).status).toBe(200)
    await call(`${API}/${a.id}/move`, { method: 'POST', cookie, body: { direction: 'up' } }) // already on top
    expect((await list(cookie)).map(r => r.value)).toEqual(['a', 'c', 'b'])

    const edited = await call(`${API}/${b.id}`, { method: 'PUT', cookie, body: rule({ value: 'B2', action: 'drop', enabled: false }) })
    expect(await edited.json()).toMatchObject({ value: 'b2', action: 'drop', enabled: false, hits: 0 })
    expect((await call(`${API}/${a.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`${API}/${a.id}`, { method: 'DELETE', cookie })).status).toBe(404)
    expect((await call(`${API}/${a.id}`, { method: 'PUT', cookie, body: rule({}) })).status).toBe(404)
    expect((await list(cookie)).map(r => r.value)).toEqual(['c', 'b2'])
  })

  it('refuses forwarding to the mail domain, which would loop', async () => {
    const { cookie } = await setup()
    for (const forwardTo of ['lain@contoh.id', 'x@sub.contoh.id']) {
      const response = await call(API, { method: 'POST', cookie, body: rule({ action: 'forward', forwardTo }) })
      expect(response.status).toBe(400)
    }
    expect((await call(API, { method: 'POST', cookie, body: rule({ action: 'forward', forwardTo: 'x@contoh.id.example' }) })).status).toBe(201)
  })
})

describe('rules on delivery', () => {
  it('rejects before an alias is created, and counts the hit', async () => {
    const { cookie } = await setup()
    await create(cookie, { field: 'subject', match: 'contains', value: 'undian', action: 'reject' })
    expect(await deliver('baru@contoh.id', eml({ to: 'baru@contoh.id', subject: 'Selamat! Anda menang UNDIAN' }))).toEqual(['Message rejected'])
    expect(await aliasCount()).toBe(0)
    expect(await stored()).toEqual([])
    expect((await list(cookie))[0]).toMatchObject({ hits: 1, last_hit_at: expect.any(Number) })
  })

  it('reads an encoded subject and the From header', async () => {
    const { cookie } = await setup()
    await create(cookie, { field: 'subject', match: 'equals', value: 'diskon 50%', action: 'drop' })
    await create(cookie, { field: 'from', match: 'contains', value: 'toko serba', action: 'drop' })
    expect(await deliver('kerja@contoh.id', eml({ subject: '=?UTF-8?B?RGlza29uIDUwJQ==?=' }))).toEqual([])
    expect(await deliver('kerja@contoh.id', eml({ from: 'Toko Serba Ada <halo@toko.example>', subject: 'Katalog' }))).toEqual([])
    expect(await deliver('kerja@contoh.id', eml({ subject: 'Rapat' }))).toEqual([])
    expect(await stored()).toEqual(['Rapat'])
    expect((await list(cookie)).map(r => r.hits)).toEqual([1, 1])
  })

  it('takes the first match: a store rule above is an exception to a wider one below', async () => {
    const { cookie } = await setup()
    await create(cookie, { field: 'from', match: 'equals', value: 'bos@toko.example', action: 'store' })
    await create(cookie, { field: 'from', match: 'ends', value: '@toko.example', action: 'drop' })
    await create(cookie, { field: 'from', match: 'ends', value: '@toko.example', action: 'reject', enabled: false })
    await deliver('kerja@contoh.id', eml({ from: 'bos@toko.example', subject: 'Penting' }))
    await deliver('kerja@contoh.id', eml({ from: 'iklan@toko.example', subject: 'Iklan' }))
    expect(await stored()).toEqual(['Penting'])
    expect((await list(cookie)).map(r => r.hits)).toEqual([1, 1, 0])
  })

  it('forwards, with or without a copy', async () => {
    const { cookie } = await setup()
    await create(cookie, { field: 'to', match: 'equals', value: 'tagihan@contoh.id', action: 'forward', forwardTo: 'bendahara@gmail.com', keepCopy: false })
    await create(cookie, { field: 'to', match: 'equals', value: 'kerja@contoh.id', action: 'forward', forwardTo: 'arsip@gmail.com' })
    const forwarded: string[] = []
    const forward = async (to: string) => { forwarded.push(to) }
    expect(await deliver('tagihan@contoh.id', eml({ to: 'tagihan@contoh.id', subject: 'Faktur' }), { forward })).toEqual([])
    expect(await deliver('kerja@contoh.id', eml({ subject: 'Notulen' }), { forward })).toEqual([])
    expect(forwarded).toEqual(['bendahara@gmail.com', 'arsip@gmail.com'])
    expect(await stored()).toEqual(['Notulen'])
  })

  it('does not refuse a forwarded copy that has nowhere to be stored', async () => {
    const { cookie } = await setup()
    await setting('mailbox.catchAll', false)
    await create(cookie, { field: 'to', match: 'ends', value: '@contoh.id', action: 'forward', forwardTo: 'arsip@gmail.com' })
    const forwarded: string[] = []
    expect(await deliver('tidakada@contoh.id', eml({ to: 'tidakada@contoh.id' }), { forward: async to => { forwarded.push(to) } })).toEqual([])
    expect(forwarded).toEqual(['arsip@gmail.com'])
    expect(await stored()).toEqual([])
  })

  it('stores the message when forwarding fails', async () => {
    const { cookie } = await setup()
    await addAlias('kerja')
    await create(cookie, { field: 'to', match: 'contains', value: 'kerja', action: 'forward', forwardTo: 'belum@gmail.com', keepCopy: false })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const forward = async () => { throw new Error('destination address not verified') }
    expect(await deliver('kerja@contoh.id', eml({ subject: 'Tetap ada' }), { forward })).toEqual([])
    expect(await stored()).toEqual(['Tetap ada'])
    expect(warn).toHaveBeenCalledWith('mailbox-rules: forward failed, storing instead', expect.any(String), 'destination address not verified')
  })
})
