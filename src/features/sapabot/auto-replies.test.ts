// Auto replies and menus: what staff may save (SPEC 7.2), and what a message gets (SPEC 7.3 to 7.5).
import { describe, expect, it } from 'vitest'
import { env, runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import { keywordWarnings, normalizeText, type AutoReply, type AutoReplyItem } from './auto/contract'
import {
  EXPIRED_TEXT, GONE_TEXT, NEW_STATE, decide, isGreeting, matchesKeyword, numberedText,
  type AutoContext, type AutoMessage, type AutoState, type Decision,
} from './auto/decide'
import { NEW_MEMORY, answerWithin } from './auto/limits'
import { activeEntries, countUse } from './auto/server'
import { NICHE_EXAMPLES } from './niche-examples'
import { NICHE_PACKS, type NicheId } from './niches'
import settings from './settings'

const DEFAULT_ESCALATION = settings.settings['sapabot.escalationKeywords'].default.split(', ')

const API = '/api/sapabot/auto-replies'
const reply = (over: Record<string, unknown> = {}) => ({ kind: 'reply', name: 'Harga', body: 'Mulai Rp15.000.', keywords: ['harga'], ...over })
const menu = (options: unknown, over: Record<string, unknown> = {}) => ({ kind: 'menu', name: 'Menu utama', body: 'Ada yang bisa dibantu?', options, ...over })

async function send(cookie: string, method: string, path: string, body?: unknown) {
  const response = await call(API + path, { method, cookie, body })
  return { status: response.status, json: await response.json<{ error?: string; item: AutoReplyItem; items: AutoReplyItem[] }>() }
}
const create = async (cookie: string, body: unknown) => {
  const { status, json } = await send(cookie, 'POST', '', body)
  expect(json.error).toBeUndefined()
  expect(status).toBe(201)
  return json.item
}
const list = async (cookie: string) => (await send(cookie, 'GET', '')).json.items
const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(database(env), (_, state) => run(state.storage.sql))

describe('examples per kind of business (TC-32)', () => {
  it.each(Object.keys(NICHE_PACKS))('adds a menu for %s, switched off until its gaps are filled', async (niche) => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/sapabot/agent/settings', { method: 'PUT', cookie, body: { changes: { 'sapabot.niche': niche } } })).status).toBe(200)
    expect((await send(cookie, 'GET', '')).json).toEqual({ items: [], exampleFor: NICHE_PACKS[niche as NicheId].label })
    const staff = await accountSession(cookie, 'staf-cs')
    // A double click adds one set.
    expect((await Promise.all([send(staff, 'POST', '/examples', {}), send(staff, 'POST', '/examples', {})])).map(r => r.status)).toEqual([201, 409])

    const items = await list(cookie)
    const main = items.at(-1)!
    expect(main).toMatchObject({ kind: 'menu', isWelcome: true, keywords: ['menu'], body: NICHE_EXAMPLES[niche as NicheId].menu })
    expect(main.options.length).toBeGreaterThanOrEqual(3)
    expect(main.options.length).toBeLessThanOrEqual(4)
    expect(main.options.flatMap(o => o.targetId ?? [])).toEqual(items.slice(0, -1).map(item => item.id))
    const escalations = DEFAULT_ESCALATION
    for (const item of items) {
      expect(item).toMatchObject({ enabled: false, warnings: [] })
      expect(item.keywords.filter(keyword => escalations.some(word => keyword.includes(word)))).toEqual([])
      const { status, json } = await send(cookie, 'PATCH', `/${item.id}`, { enabled: true })
      expect([status, json.error]).toEqual([400, 'Lengkapi dulu bagian [LENGKAPI DI SINI] sebelum mengaktifkan.'])
      // Valid as it is, and once filled in it can be switched on.
      const filled = JSON.parse(JSON.stringify(item).replaceAll('[LENGKAPI DI SINI]', 'x'))
      expect((await send(cookie, 'PUT', `/${item.id}`, { ...filled, enabled: true })).status).toBe(200)
    }
    expect((await send(cookie, 'GET', '')).json).toMatchObject({ exampleFor: null })
  })
})

describe('managing auto replies through the API', () => {
  it('TC-26: refuses each broken limit with its message', async () => {
    const { cookie } = await bootstrapAdmin()
    const target = await create(cookie, reply({ name: 'n'.repeat(60), body: 'b'.repeat(3500), keywords: Array.from({ length: 20 }, (_, i) => `kata ${i}`) }))
    const open = (label: string) => ({ label, action: 'open', targetId: target.id })
    const NAME = 'Nama wajib diisi, maksimal 60 karakter.'
    const BODY = 'Isi pesan wajib diisi, maksimal 3.500 karakter.'
    const KEYWORDS = 'Kata kunci maksimal 20, masing-masing 1 sampai 60 karakter.'
    const COUNT = 'Menu perlu 1 sampai 8 pilihan.'
    const LABEL = 'Label pilihan wajib diisi, maksimal 20 karakter.'
    const GAP = 'Lengkapi dulu bagian [LENGKAPI DI SINI] sebelum mengaktifkan.'
    const taken = (label: string) => `Label "${label}" sudah dipakai atau tidak boleh dipakai.`
    const cases: [unknown, string, number?][] = [
      [null, 'Data balasan tidak valid.'],
      [reply({ kind: 'gambar' }), 'Data balasan tidak valid.'],
      [reply({ matchMode: 'regex' }), 'Data balasan tidak valid.'],
      [reply({ name: '  ' }), NAME],
      [reply({ name: 'n'.repeat(61) }), NAME],
      [reply({ body: ' \n' }), BODY],
      [reply({ body: 'b'.repeat(3501) }), BODY],
      [reply({ keywords: Array.from({ length: 21 }, (_, i) => `kata ${i}`) }), KEYWORDS],
      [reply({ keywords: ['?!'] }), KEYWORDS],
      [reply({ keywords: ['k'.repeat(61)] }), KEYWORDS],
      [menu([]), COUNT],
      [menu(undefined), COUNT],
      [menu('ABCDEFGHI'.split('').map(open)), COUNT],
      [menu([open(' ')]), LABEL],
      [menu([open('l'.repeat(21))]), LABEL],
      [menu([open('Harga'), open('HARGA!')]), taken('HARGA!')],
      [menu([open('2.')]), taken('2.')],
      [menu([open('kembali')]), taken('kembali')],
      [menu([open('Menu Utama')]), taken('Menu Utama')],
      [menu([{ label: 'Harga', action: 'open' }]), 'Pilih balasan atau menu untuk "Harga".'],
      [menu([{ label: 'Tim', action: 'human', body: 'b'.repeat(3501) }]), BODY],
      [reply({ body: 'Buka jam [LENGKAPI DI SINI].' }), GAP],
      [menu([{ label: 'Tim', action: 'human', body: '[LENGKAPI DI SINI]' }]), GAP],
      [menu([{ label: 'Harga', action: 'open', targetId: 999 }]), 'Balasan tidak ditemukan.', 404],
    ]
    for (const [body, error, status = 400] of cases) {
      expect(await send(cookie, 'POST', '', body)).toMatchObject({ status, json: { error } })
    }
    // The longest allowed ones pass.
    await create(cookie, menu('ABCDEFGH'.split('').map(letter => open(letter.repeat(20)))))
    expect(await list(cookie)).toHaveLength(2)
  })

  it('TC-26: refuses number 101, unknown ids, and switching on a text with a gap', async () => {
    const { cookie } = await bootstrapAdmin()
    const draft = await create(cookie, reply({ body: 'Buka jam [LENGKAPI DI SINI].', enabled: false }))
    expect(await send(cookie, 'PATCH', `/${draft.id}`, { enabled: true })).toMatchObject({
      status: 400, json: { error: 'Lengkapi dulu bagian [LENGKAPI DI SINI] sebelum mengaktifkan.' },
    })
    expect((await send(cookie, 'PUT', `/${draft.id}`, reply({ enabled: false }))).status).toBe(200)
    expect((await send(cookie, 'PATCH', `/${draft.id}`, { enabled: true })).status).toBe(200)
    expect((await list(cookie))[0]).toMatchObject({ enabled: true, body: 'Mulai Rp15.000.' })

    const missing = { status: 404, json: { error: 'Balasan tidak ditemukan.' } }
    for (const id of ['999', 'abc', '0']) {
      expect(await send(cookie, 'PUT', `/${id}`, reply())).toMatchObject(missing)
      expect(await send(cookie, 'PATCH', `/${id}`, { enabled: false })).toMatchObject(missing)
      expect(await send(cookie, 'POST', `/${id}/move`, { direction: 'up' })).toMatchObject(missing)
      expect(await send(cookie, 'DELETE', `/${id}`)).toMatchObject(missing)
    }

    await inDb(sql => sql.exec(`WITH RECURSIVE n(i) AS (SELECT 2 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
      INSERT INTO sb_auto_replies (kind, name, body, match_mode, keywords_json, is_welcome, position, enabled, updated_at)
      SELECT 'reply', 'R' || i, 'x', 'word', '[]', 0, i, 1, 0 FROM n`))
    expect(await send(cookie, 'POST', '', reply())).toMatchObject({ status: 409, json: { error: 'Maksimal 100 balasan dan menu.' } })
    expect((await send(cookie, 'PUT', `/${draft.id}`, reply({ name: 'Baru' }))).status).toBe(200)
  })

  it('TC-26: an entry that a menu opens is not deleted; one that only opens itself is', async () => {
    const { cookie } = await bootstrapAdmin()
    const price = await create(cookie, reply())
    const main = await create(cookie, menu([{ label: 'Harga', action: 'open', targetId: price.id }]))
    expect(await send(cookie, 'DELETE', `/${price.id}`)).toMatchObject({
      status: 409, json: { error: 'Masih dipakai di menu "Menu utama". Hapus pilihannya dulu.' },
    })
    expect((await send(cookie, 'PUT', `/${main.id}`, menu([{ label: 'Ulang', action: 'open', targetId: main.id }]))).status).toBe(200)
    expect((await send(cookie, 'DELETE', `/${price.id}`)).status).toBe(200)
    expect((await send(cookie, 'DELETE', `/${main.id}`)).status).toBe(200)
    expect(await list(cookie)).toEqual([])
    // An old button never means a new entry.
    expect((await create(cookie, reply())).id).toBeGreaterThan(main.id)
  })

  it('TC-26: warns about a keyword that an entry above has, also after a move', async () => {
    const { cookie } = await bootstrapAdmin()
    const first = await create(cookie, reply({ name: 'Harga' }))
    const second = await create(cookie, reply({ name: 'Promo', keywords: ['diskon', 'HARGA!'] }))
    expect(first.warnings).toEqual([])
    expect(second.keywords).toEqual(['diskon', 'harga'])
    expect(second.warnings).toEqual(['Kata kunci "harga" juga ada di "Harga", yang dicek lebih dulu.'])

    expect((await send(cookie, 'POST', `/${second.id}/move`, { direction: 'up' })).status).toBe(200)
    expect((await send(cookie, 'POST', `/${second.id}/move`, { direction: 'up' })).status).toBe(200)
    expect((await list(cookie)).map(e => [e.name, e.warnings.length])).toEqual([['Promo', 0], ['Harga', 1]])
    expect((await send(cookie, 'POST', `/${second.id}/move`, { direction: 'left' })).status).toBe(400)
    expect(keywordWarnings({ keywords: ['a'] }, [])).toEqual([])
  })

  it('keeps an option id until its label or action changes, and has one first-message entry', async () => {
    const { cookie } = await bootstrapAdmin()
    const price = await create(cookie, reply({ isWelcome: true }))
    const hours = await create(cookie, reply({ name: 'Jam buka', keywords: [] }))
    const open = (label: string, targetId: number, id?: number) => ({ id, label, action: 'open', targetId })
    const main = await create(cookie, menu([open('Harga', price.id), open('Jam', hours.id), { label: 'Tim', action: 'human' }], { isWelcome: true }))
    const [a, b, c] = main.options
    expect(c!.body).toBe('Baik, tim kami akan membalas di sini.')
    expect((await list(cookie)).filter(e => e.isWelcome).map(e => e.id)).toEqual([main.id])
    await inDb(sql => countUse(sql, `option:${a!.id}`))
    await inDb(sql => countUse(sql, `menu:${main.id}`, 5))

    // Moved with another target: the same option. A new label, or a new action: a new one.
    const { json } = await send(cookie, 'PUT', `/${main.id}`, menu([
      { id: c!.id, label: 'Tim', action: 'ai' }, open('Jam buka', hours.id, b!.id), open('Harga', hours.id, a!.id),
    ]))
    const [tim, jam, harga] = json.item.options
    expect(harga).toMatchObject({ id: a!.id, targetId: hours.id, hits: 1 })
    expect(json.item).toMatchObject({ hits: 1, lastHitAt: 5, isWelcome: false })
    expect(Math.min(tim!.id, jam!.id)).toBeGreaterThan(c!.id)
    expect(tim!.body).toBe('Silakan tulis pertanyaan Anda.')

    // An id of another menu's option is not taken over.
    const other = await create(cookie, menu([open('Harga', price.id, a!.id)], { name: 'Lain' }))
    expect(other.options[0]!.id).toBeGreaterThan(jam!.id)
    expect((await list(cookie)).find(e => e.id === main.id)!.options).toHaveLength(3)
  })

  it('TC-27: a member manages entries, nobody does without a session, and deleting the member keeps them', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await accountSession(cookie, 'staf-cs')
    const item = await create(member, reply())
    expect((await send(member, 'PUT', `/${item.id}`, reply({ body: 'Mulai Rp20.000.' }))).json.item.body).toBe('Mulai Rp20.000.')
    expect((await send(member, 'PATCH', `/${item.id}`, { enabled: false })).status).toBe(200)

    for (const [method, path] of [['GET', ''], ['POST', ''], ['PUT', `/${item.id}`], ['PATCH', `/${item.id}`], ['DELETE', `/${item.id}`], ['POST', `/${item.id}/move`]] as const) {
      expect((await call(API + path, { method, ...(method === 'GET' ? {} : { body: {} }) })).status).toBe(401)
    }

    const editor = () => inDb(sql => sql.exec<{ id: number | null }>('SELECT updated_by_user_id AS id FROM sb_auto_replies').one().id)
    expect((await call(`/api/admin/users/${await editor()}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await editor()).toBeNull()
  })

  it('keeps the active entries in memory until a change', async () => {
    const { cookie } = await bootstrapAdmin()
    const item = await create(cookie, reply())
    const cached = () => inDb(sql => ({ same: activeEntries(sql) === activeEntries(sql), bodies: activeEntries(sql).map(e => e.body) }))
    expect(await cached()).toEqual({ same: true, bodies: ['Mulai Rp15.000.'] })
    await send(cookie, 'PUT', `/${item.id}`, reply({ body: 'Baru.' }))
    expect((await cached()).bodies).toEqual(['Baru.'])
    await send(cookie, 'PATCH', `/${item.id}`, { enabled: false })
    expect((await cached()).bodies).toEqual([])
    await send(cookie, 'PATCH', `/${item.id}`, { enabled: true })
    expect((await cached()).bodies).toEqual(['Baru.'])
    await send(cookie, 'DELETE', `/${item.id}`)
    expect((await cached()).bodies).toEqual([])
  })

  it('TC-02: with two matching entries the upper one is sent, also after a move', async () => {
    const { cookie } = await bootstrapAdmin()
    await create(cookie, reply({ name: 'Harga', body: 'A', keywords: ['harga', 'tarif'] }))
    const second = await create(cookie, reply({ name: 'Kopi', body: 'B', keywords: ['kopi'] }))
    const answer = async (text: string) => {
      const entries = await inDb(sql => activeEntries(sql))
      return decide(message(text), NEW_STATE, context(entries)).sends.map(s => s.text)
    }
    expect(await answer('harga kopi?')).toEqual(['A'])
    expect(await answer('tarifnya? tarif kopi')).toEqual(['A'])
    await send(cookie, 'POST', `/${second.id}/move`, { direction: 'up' })
    expect(await answer('harga kopi?')).toEqual(['B'])
  })
})

// --- decide -----------------------------------------------------------------

const NOW = 1_800_000_000_000
const MINUTE = 60_000

const message = (text: string, over: Partial<AutoMessage> = {}): AutoMessage => ({ channel: 'gowa', text, typed: true, first: false, ...over })
const context = (entries: AutoReply[], over: Partial<AutoContext> = {}): AutoContext =>
  ({ entries, escalationKeywords: ['refund'], hasAi: true, paused: false, now: NOW, ...over })

const entry = (id: number, over: Partial<AutoReply> = {}): AutoReply => ({
  id, kind: 'reply', name: `E${id}`, body: `isi ${id}`, matchMode: 'word', keywords: [], isWelcome: false, enabled: true,
  options: [], hits: 0, lastHitAt: null, ...over,
})
const option = (id: number, label: string, target: number | 'ai' | 'human') => typeof target === 'number'
  ? { id, label, action: 'open' as const, targetId: target, body: null, hits: 0 }
  : { id, label, action: target, targetId: null, body: `teks ${id}`, hits: 0 }

/** Main (1) opens Produk (2), which opens Kopi (3), which opens Main again. Replies: 10, 11, 12. */
const SHOP = () => [
  entry(1, {
    kind: 'menu', isWelcome: true, matchMode: 'exact', keywords: ['menu'],
    options: [option(101, 'Produk', 2), option(102, 'Jam buka', 10), option(103, 'Tanya AI', 'ai'), option(104, 'Hubungi tim', 'human')],
  }),
  entry(2, { kind: 'menu', options: [option(201, 'Kopi', 3), option(202, 'Teh', 11)] }),
  entry(3, { kind: 'menu', options: [option(301, 'Arabika', 12), option(302, 'Awal', 1)] }),
  entry(10, { keywords: ['jam buka'] }),
  entry(11),
  entry(12),
]

/** A customer who writes one message after the other. */
function customer(entries: AutoReply[], over: Partial<AutoContext> = {}) {
  let state: AutoState = NEW_STATE
  const chat = {
    entries,
    now: NOW,
    over,
    say(text: string, change: Partial<AutoMessage> = {}): Decision {
      const decision = decide(message(text, change), state, context(chat.entries, { now: chat.now, ...chat.over }))
      state = decision.state
      return decision
    },
    press: (ref: string) => chat.say('', { press: ref }),
    get state() { return state },
  }
  return chat
}
const refs = (decision: Decision) => decision.sends.map(s => s.ref)
const keys = (decision: Decision) => decision.sends.at(-1)!.rows.map(r => `${r.key}. ${r.label}`)
const toAi = { sends: [], toBuffer: true, callHuman: false }

describe('keywords (SPEC 7.4)', () => {
  it('TC-01: normalizes, and matches by word, whole message, or anywhere', () => {
    expect(['MENU!', '/menu', ' ｍｅｎｕ '].map(normalizeText)).toEqual(['menu', 'menu', 'menu'])
    const texts = ['BERAPA harga, kak?', 'seharga', 'harganya', 'harga', 'Harga!']
    const matching = (mode: AutoReply['matchMode']) => texts.filter(text => matchesKeyword(normalizeText(text), 'harga', mode))
    expect(matching('word')).toEqual(['BERAPA harga, kak?', 'harga', 'Harga!'])
    expect(matching('contains')).toEqual(texts)
    expect(matching('exact')).toEqual(['harga', 'Harga!'])
    expect(matchesKeyword('jam berapa buka', 'jam buka', 'word')).toBe(false)
  })

  it('sends a text that matches nothing, a photo, and an emoji on to the AI', () => {
    const chat = customer([entry(1, { keywords: ['harga'], matchMode: 'contains' })])
    expect(chat.say('ada stok?')).toMatchObject(toAi)
    expect(chat.say('harga', { typed: false })).toMatchObject(toAi)
    expect(chat.say('👍')).toMatchObject(toAi)
    expect(refs(chat.say('harga'))).toEqual(['reply:1'])
  })

  it('TC-09: an escalation keyword skips other keywords and the first-message entry, unless staff answered it', () => {
    const hours = entry(1, { keywords: ['jam buka'] })
    const welcome = entry(2, { kind: 'menu', isWelcome: true, options: [option(1, 'Jam', 1)] })
    const text = 'mau refund, jam buka?'
    expect(customer([hours, welcome]).say(text, { first: true })).toMatchObject(toAi)
    expect(refs(customer([hours, entry(3, { keywords: ['refund'] })]).say(text))).toEqual(['reply:3'])
    expect(refs(customer([hours]).say('refundable, jam buka?'))).toEqual(['reply:1'])
    // Without AI there is nobody else to take it.
    const alone = customer([hours], { hasAi: false }).say(text)
    expect(alone).toMatchObject({ callHuman: true, toBuffer: false, sends: [{ ref: 'human', text: 'Baik, tim kami akan membalas di sini.' }] })
  })
})

describe('the first message (SPEC 7.3)', () => {
  it('gets the first-message entry, and the AI answers a question in it as well', () => {
    const first = (text: string, change: Partial<AutoMessage> = {}) => customer(SHOP()).say(text, { first: true, ...change })
    expect(first('Halo')).toMatchObject({ sends: [{ ref: 'menu:1' }], toBuffer: false })
    expect(first('Halo, ada stok kopi?')).toMatchObject({ sends: [{ ref: 'menu:1' }], toBuffer: true })
    expect(first('jam buka?')).toMatchObject({ sends: [{ ref: 'reply:10' }], toBuffer: false })
    expect(first('Halo', { typed: false })).toMatchObject(toAi)
    expect(customer(SHOP()).say('Halo')).toMatchObject(toAi)
    expect(customer([entry(1)]).say('Halo', { first: true })).toMatchObject(toAi)
  })

  it('counts /start as a first message on Telegram only', () => {
    expect(customer(SHOP()).say('/start promo', { channel: 'telegram' })).toMatchObject({ sends: [{ ref: 'menu:1' }], toBuffer: false })
    expect(customer(SHOP()).say('/start')).toMatchObject(toAi)
    expect(customer(SHOP()).say('/started', { channel: 'telegram' })).toMatchObject(toAi)
  })

  it('knows a greeting from a question', () => {
    for (const text of ['Haloo kak', 'Selamat pagi 🙏', "Assalamu'alaikum wr. wb.", '👋', 'hallo min, permisi']) expect([text, isGreeting(normalizeText(text))]).toEqual([text, true])
    for (const text of ['halo, ada stok kopi?', 'pagi ini buka?', 'harga']) expect([text, isGreeting(normalizeText(text))]).toEqual([text, false])
  })
})

describe('menus (SPEC 7.5)', () => {
  it('shows the options as numbered lines, without those that are switched off', () => {
    const chat = customer(SHOP().filter(e => e.id !== 10))
    const [sent] = chat.say('menu').sends
    expect(numberedText(sent!)).toBe('isi 1\n\n1. Produk\n2. Tanya AI\n3. Hubungi tim')
    expect(chat.say('2').choice).toEqual({ ref: 'option:103', label: 'Tanya AI' })
    const alone = customer([entry(1, { kind: 'menu', keywords: ['menu'], options: [option(1, 'Mati', 9)] })])
    expect(numberedText(alone.say('menu').sends[0]!)).toBe('isi 1')
  })

  it('TC-11: a number, a number with a dot, and the label choose; other text goes to the AI and closes the menu', () => {
    for (const text of ['2', '2.', '2)', 'jam BUKA!']) {
      const chat = customer(SHOP())
      chat.say('menu')
      const chosen = chat.say(text)
      expect(chosen).toMatchObject({ choice: { ref: 'option:102', label: 'Jam buka' }, sends: [{ ref: 'reply:10' }], toBuffer: false })
      expect(keys(chosen)).toEqual(['0. Kembali'])
      // After a reply the menu stays open.
      expect(refs(chat.say('1'))).toEqual(['menu:2'])
    }
    for (const text of ['5', 'yang murah apa?']) {
      const chat = customer(SHOP())
      chat.say('menu')
      expect(chat.say(text)).toMatchObject({ ...toAi, state: { menu: null } })
      expect(chat.say('1')).toMatchObject(toAi)
    }
    const withoutAi = customer(SHOP(), { hasAi: false })
    withoutAi.say('menu')
    expect(withoutAi.say('yang murah apa?')).toMatchObject(toAi)
    expect(refs(withoutAi.say('1'))).toEqual(['menu:2'])
  })

  it('TC-12: goes back and to the main menu by number, word, and button, also in a cycle', () => {
    const chat = customer(SHOP())
    expect(keys(chat.say('menu'))).toHaveLength(4)
    expect(refs(chat.say('0'))).toEqual(['menu:1'])
    expect(keys(chat.say('1'))).toEqual(['1. Kopi', '2. Teh', '0. Kembali'])
    expect(keys(chat.say('1'))).toEqual(['1. Arabika', '2. Awal', '0. Kembali', '00. Menu utama'])
    expect(keys(chat.say('1'))).toEqual(['0. Kembali', '00. Menu utama'])
    expect(refs(chat.say('kembali'))).toEqual(['menu:3'])
    expect(refs(chat.say('0'))).toEqual(['menu:2'])
    expect(chat.say('0')).toMatchObject({ sends: [{ ref: 'menu:1' }], choice: { ref: 'back:1', label: 'Kembali' } })
    chat.say('1')
    chat.say('1')
    expect(chat.say('00')).toMatchObject({ sends: [{ ref: 'menu:1' }], choice: { ref: 'home:1', label: 'Menu utama' } })
    // Main, Produk, Kopi, and Main again: back at the start of the path.
    chat.say('1')
    chat.say('1')
    chat.say('2')
    expect(chat.state.menu!.path).toEqual([1])
    // Every button does what the typed number does.
    chat.press('option:101')
    const deepest = chat.press('option:201')
    expect(deepest.sends[0]!.rows.map(r => r.ref)).toEqual(['option:301', 'option:302', 'back:2', 'home:1'])
    expect(chat.press('back:2')).toMatchObject({ sends: [{ ref: 'menu:2' }], choice: { label: 'Kembali' } })
    expect(chat.state.menu!.path).toEqual([1, 2])
    expect(refs(chat.press('home:1'))).toEqual(['menu:1'])
  })

  it('a keyword works inside a menu, and "Kembali" then returns to that menu', () => {
    const chat = customer(SHOP())
    chat.say('menu')
    chat.say('1')
    expect(chat.say('kak jam buka?').sends).toEqual([{ ref: 'reply:10', text: 'isi 10', rows: [] }])
    expect(refs(chat.say('0'))).toEqual(['menu:2'])
  })

  it('TC-04: the word "menu" opens the menu again after a choice, also within 30 seconds', () => {
    let memory = NEW_MEMORY
    let now = NOW
    const say = (text: string) => {
      now += 6_000
      const answer = answerWithin(message(text), memory, context(SHOP(), { now }))
      memory = answer.state
      return answer.sends.map(s => s.ref)
    }
    expect(['menu', 'menu', '2', 'menu', '/menu'].map(say)).toEqual([['menu:1'], [], ['reply:10'], ['menu:1'], []])
  })

  it('TC-13: an expired menu is sent again with a notice, and not when something else came after it', () => {
    const chat = customer(SHOP())
    chat.say('menu')
    chat.now += 29 * MINUTE
    chat.say('1')
    chat.now += 29 * MINUTE
    expect(refs(chat.say('0'))).toEqual(['menu:1'])
    chat.say('1')
    chat.now += 31 * MINUTE
    expect(chat.say('teh')).toMatchObject(toAi)

    for (const text of ['1', '0']) {
      const late = customer(SHOP())
      late.say('menu')
      late.say('1')
      late.now += 31 * MINUTE
      expect(late.say(text).sends).toMatchObject([{ ref: 'notice', text: EXPIRED_TEXT }, { ref: 'menu:2' }])
      expect(refs(late.say('2'))).toEqual(['reply:11'])
      late.now += 31 * MINUTE
      expect(late.say('1')).toMatchObject(toAi)
      // A button works at any age.
      expect(refs(late.press('option:202'))).toEqual(['reply:11'])
    }
  })

  it('TC-14: a number counts as shown when the menu was edited, and the current text is sent', () => {
    const chat = customer(SHOP())
    chat.say('menu')
    const edited = SHOP()
    edited[0]!.options.reverse()
    edited[3]!.body = 'Baru'
    chat.entries = edited
    expect(chat.say('2').sends[0]).toMatchObject({ ref: 'reply:10', text: 'Baru' })
  })

  it('TC-14: an option that is gone, or opens a switched-off entry, gives the notice and the menu', () => {
    const gone = { ref: 'notice', text: GONE_TEXT }
    // Removed, or renamed: a new label means a new id.
    const renamed = SHOP()
    renamed[0]!.options[1] = option(105, 'Jam', 10)
    for (const act of ['2', 'option:102'] as const) {
      const chat = customer(SHOP())
      chat.say('menu')
      chat.entries = renamed
      const result = act === '2' ? chat.say(act) : chat.press(act)
      expect(result.sends).toMatchObject([gone, { ref: 'menu:1' }])
      expect(refs(chat.say('2'))).toEqual(['reply:10'])
    }
    // The target is off.
    for (const text of ['2', 'jam buka']) {
      const chat = customer(SHOP())
      chat.say('menu')
      chat.entries = SHOP().filter(e => e.id !== 10)
      expect(chat.say(text).sends).toMatchObject([gone, { ref: 'menu:1' }])
      // It is no longer shown, so its label is an ordinary text now.
      expect(chat.say('jam buka')).toMatchObject(toAi)
    }
    expect(customer(SHOP()).press('option:999').sends).toMatchObject([gone, { ref: 'menu:1' }])
    expect(customer(SHOP().slice(1)).press('apa saja').sends).toMatchObject([gone])
  })

  it('TC-14: a menu that is off or deleted counts as closed', () => {
    const inProducts = () => {
      const chat = customer(SHOP())
      chat.say('menu')
      chat.say('1')
      chat.entries = SHOP().filter(e => e.id !== 2)
      return chat
    }
    expect(inProducts().say('1').sends).toMatchObject([{ text: GONE_TEXT }, { ref: 'menu:1' }])
    expect(inProducts().press('option:201').sends).toMatchObject([{ text: GONE_TEXT }, { ref: 'menu:1' }])
    expect(inProducts().say('kopi')).toMatchObject(toAi)
    const alone = inProducts()
    alone.entries = alone.entries.slice(1)
    expect(refs(alone.say('1'))).toEqual(['notice'])
    // A menu on the way back is skipped when it is off.
    const deep = customer(SHOP())
    for (const text of ['menu', '1', '1']) deep.say(text)
    deep.entries = SHOP().filter(e => e.id !== 2)
    expect(refs(deep.say('0'))).toEqual(['menu:1'])
  })

  it('TC-15, TC-23: calls a human, also for "Tanya AI" without AI', () => {
    const chat = customer(SHOP())
    chat.say('menu')
    expect(chat.say('4')).toMatchObject({ callHuman: true, toBuffer: false, sends: [{ ref: 'option:104', text: 'teks 104' }], state: { menu: null } })
    const withoutAi = customer(SHOP(), { hasAi: false })
    withoutAi.say('menu')
    expect(withoutAi.say('3')).toMatchObject({ callHuman: true, sends: [{ text: 'Baik, tim kami akan membalas di sini.' }] })
  })

  it('TC-16: after "Tanya AI" the next text goes to the AI, and only exact keywords match for 30 minutes', () => {
    const chat = customer(SHOP())
    chat.say('menu')
    expect(chat.say('3')).toMatchObject({ callHuman: false, toBuffer: false, sends: [{ ref: 'option:103', text: 'teks 103' }] })
    expect(chat.say('jam buka hari raya?')).toMatchObject(toAi)
    expect(chat.say('2')).toMatchObject(toAi)
    expect(refs(chat.say('menu'))).toEqual(['menu:1'])
    chat.now += 31 * MINUTE
    expect(refs(chat.say('jam buka hari raya?'))).toEqual(['reply:10'])
  })

  it('TC-07: a pause sends nothing and closes the menu', () => {
    const chat = customer(SHOP())
    chat.say('menu')
    chat.over = { paused: true }
    expect(chat.press('option:102')).toMatchObject({ sends: [], toBuffer: false, callHuman: false, state: { menu: null } })
    chat.over = {}
    expect(chat.say('2')).toMatchObject(toAi)
  })
})
