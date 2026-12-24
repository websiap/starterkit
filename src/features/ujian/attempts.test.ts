import { runDurableObjectAlarm } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { saveAttempt, startAttempt, submitAttempt } from './attempts'
import type { ShownQuestion } from './contract'
import { login } from './participants'
import { Browser, SAMPLE, at, db, inDb, json, makeSession, ok, setup } from './testing'

/** Moves an attempt's start (and its session's) into the past. */
const age = (id: number, minutes: number) => inDb(({ storage }) => {
  storage.sql.exec("UPDATE ujian_attempts SET started_at = strftime('%Y-%m-%dT%H:%M:%fZ', started_at, ?) WHERE id = ?", `-${minutes * 60} seconds`, id)
})
const row = (id: number) => inDb(({ storage }) => storage.sql.exec<{ answers: string; status: string; revision: number; score: number | null; scores: string | null; submitted_by: string | null; submitted_at: string; started_at: string }>('SELECT * FROM ujian_attempts WHERE id = ?', id).one())

/** The same database, counting the rows written through it. */
function counting(real: SqlStorage) {
  let rows = 0
  const sql = new Proxy(real, { get: (target, key) => key !== 'exec' ? Reflect.get(target, key)
    : (query: string, ...values: unknown[]) => { const cursor = target.exec(query, ...values), list = cursor.toArray(); rows += cursor.rowsWritten; return { toArray: () => list, one: () => list[0] } } })
  return { sql, written: () => rows }
}

/** The right answer to a shown question, as the page would send it. */
function solve(shown: ShownQuestion): unknown {
  const sample = SAMPLE.find(item => item.type === shown.type)!.content as never as Record<string, never>
  const find = (list: string[], text: string) => list.indexOf(text)
  switch (shown.type) {
    case 'single': return find(shown.options, 'Tokyo')
    case 'multiple': return [find(shown.options, '2'), find(shown.options, '5')]
    case 'truefalse': return { 0: true, 1: false }
    case 'match': return { 0: 'Denpasar', 1: 'Banda Aceh', 2: 'Pekanbaru' }
    case 'order': return (sample.items as string[]).map(item => find(shown.items, item))
    case 'category': return Object.fromEntries(shown.items.map((item, i) => [i, ['Paus', 'Kucing'].includes(item) ? 0 : 1]))
    case 'short': return '3.5'
    case 'blank': return { 1: 'telepon', 2: 'bell' }
    case 'essay': return 'Tumbuhan membuat makanan dengan cahaya.'
  }
}

describe('login (TC-16)', () => {
  it('makes one number wait after five wrong PINs, and nobody else', async () => {
    const { admin } = await setup()
    const add = async (number: string) => ok(await db().ujianParticipantCreate(admin.id, { number, name: `Siswa ${number}` })).pin
    const pinA = await add('A-01'), pinB = await add('A-02'), wrong = pinA === '000000' ? '111111' : '000000'
    const browser = new Browser()
    for (let i = 0; i < 5; i++) expect(await (await browser.login('a-01', wrong)).json()).toEqual({ error: 'Nomor atau PIN salah.' })
    const sixth = await browser.login('A-01', pinA)
    expect(sixth.status).toBe(429)
    expect(await sixth.json()).toEqual({ error: 'Terlalu banyak percobaan. Coba lagi 15 menit lagi, atau minta PIN baru.' })
    expect((await browser.login(' a-02 ', pinB)).status).toBe(200)
    expect(await json(browser.call('me'))).toMatchObject({ name: 'Siswa A-02', sessions: [] })
    expect((await new Browser().login('TIDAK-ADA', '123456')).status).toBe(403)
  })
})

describe('starting (TC-17)', () => {
  const refusal = async (code: string, body?: Record<string, unknown>) => (await json(new Browser().start(code, body))).error
  it('refuses before, after, with a wrong token, and when full', async () => {
    const { admin, exam } = await setup()
    const open = (input: Record<string, unknown>) => makeSession(admin.id, exam, input)
    expect(await refusal((await open({ starts_at: at(10) })).code)).toBe('Sesi ini belum dibuka.')
    const past = await open({ starts_at: at(-60) })
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET ends_at = ? WHERE id = ?', at(-1), past.id) })
    expect(await refusal(past.code)).toBe('Sesi ini sudah berakhir.')
    const guarded = await open({ needsToken: true })
    expect(await refusal(guarded.code, { name: 'Budi', token: 'SALAH' })).toBe('Token salah. Tanyakan kepada pengawas.')
    expect((await new Browser().start(guarded.code, { name: 'Budi', token: ` ${guarded.token!.toLowerCase()} ` })).status).toBe(200)
    const small = await open({ max_open: 1 })
    await new Browser().begin(small.code)
    expect(await refusal(small.code)).toBe('Sesi ini sudah penuh.')
    expect(await refusal('TIDAKADA22')).toBe('Sesi tidak ditemukan.')
    expect(await refusal((await open({ ask_group: true })).code, { name: 'Budi' })).toBe('Isi kelas kamu, paling panjang 60 karakter.')
  })
  it('refuses a registered participant without tries left, or who is not in the session', async () => {
    const { admin, exam } = await setup()
    const { id, pin } = ok(await db().ujianParticipantCreate(admin.id, { number: '1', name: 'Ani' })), other = ok(await db().ujianParticipantCreate(admin.id, { number: '2', name: 'Beni' }))
    const { code } = await makeSession(admin.id, exam, { entry: 'registered', participants: [id] })
    const browser = new Browser(), stranger = new Browser()
    expect((await browser.start(code)).status).toBe(401)
    await browser.login('1', pin); await stranger.login('2', other.pin)
    expect((await stranger.start(code)).status).toBe(404)
    expect((await stranger.call(`link/${code}`)).status).toBe(404)
    const attempt = await browser.begin(code)
    expect(await browser.begin(code)).toBe(attempt) // going on, not a second try
    expect((await stranger.call(`attempts/${attempt}`)).status).toBe(404)
    expect((await browser.submit(attempt, 1, {})).status).toBe(200)
    expect(await json(browser.start(code))).toMatchObject({ error: 'Kesempatan mengerjakan ujian ini sudah habis.' })
  })
})

describe('working', () => {
  it('sends no key or explanation in any response (TC-18)', async () => {
    const { session } = await setup()
    const browser = new Browser(), texts: string[] = [], keep = async (response: Response) => { const text = await response.text(); texts.push(text); return JSON.parse(text) }
    await keep(await browser.call(`link/${session.code}`))
    const { id } = await keep(await browser.start(session.code))
    const page = await keep(await browser.call(`attempts/${id}`))
    expect(page.paper.questions).toHaveLength(9)
    const answers = Object.fromEntries((page.paper.questions as ShownQuestion[]).map(shown => [shown.id, solve(shown)]))
    await keep(await browser.save(id, 1, answers)); await keep(await browser.call(`attempts/${id}`))
    await keep(await browser.submit(id, 2, answers)); await keep(await browser.call(`attempts/${id}`))
    for (const text of texts) expect(text).not.toMatch(/KUNCI|"ok":(true|false)|explanation|"scores"|"seed"|rubric|"score"/)
    const stored = await row(id)
    expect(stored).toMatchObject({ status: 'submitted', submitted_by: 'participant', score: null })
    expect(Object.values(JSON.parse(stored.scores!)).filter(points => points !== null).sort()).toEqual([1, 1, 2, 2, 2, 3, 4, 4])
  })

  it('keeps the order across reloads, and differs between attempts (TC-19)', async () => {
    const { session } = await setup(), order = async (browser: Browser, id: number) => (await browser.read(id)).paper!.questions.map(q => q.id).join()
    const one = new Browser(), id = await one.begin(session.code), first = await order(one, id)
    expect(await order(one, id)).toBe(first)
    const others = new Set<string>()
    for (let i = 0; i < 4; i++) { const browser = new Browser(); others.add(await order(browser, await browser.begin(session.code))) }
    expect(others.size).toBeGreaterThan(1)
  })

  it('gives back what was saved, and ignores an older revision (TC-22)', async () => {
    const { session } = await setup(), browser = new Browser(), id = await browser.begin(session.code)
    const page = await browser.read(id), essay = page.paper!.questions.find(q => q.type === 'essay')!.id
    expect(await json(browser.save(id, 5, { [essay]: 'baru' }, { flags: { [essay]: true } }))).toMatchObject({ revision: 5, status: 'active' })
    expect(await json(browser.save(id, 4, { [essay]: 'lama' }))).toMatchObject({ revision: 5 })
    expect(await json(browser.save(id, 5, { [essay]: 'ulang' }))).toMatchObject({ revision: 5 })
    expect(await browser.read(id)).toMatchObject({ answers: { [essay]: 'baru' }, flags: { [essay]: true }, revision: 5 })
    expect((await new Browser().call(`attempts/${id}`)).status).toBe(404)
  })

  it('writes exactly one row per save (TC-23)', async () => {
    const { session } = await setup(), browser = new Browser(), id = await browser.begin(session.code)
    const questions = (await browser.read(id)).paper!.questions, answers = Object.fromEntries(questions.map(shown => [shown.id, solve(shown)]))
    const written = await inDb(({ storage }) => {
      const caller = { login: null, device: storage.sql.exec<{ device_hash: string }>('SELECT device_hash FROM ujian_attempts WHERE id = ?', id).one().device_hash }
      const { sql, written } = counting(storage.sql)
      const result = saveAttempt(sql, id, caller, { revision: 1, answers, flags: {}, plays: {} })
      return { rows: written(), result }
    })
    expect(written.result).toMatchObject({ revision: 1 })
    expect(written.rows).toBe(1)
    expect(Object.keys((await browser.read(id)).answers)).toHaveLength(9)
  })

  it('writes no more rows to enter, start, and submit than SPEC 14 counts (TC-37)', async () => {
    const { admin, exam } = await setup({ settings: { lock: 0 } })
    const { id, pin } = ok(await db().ujianParticipantCreate(admin.id, { number: '1', name: 'Ani' }))
    const { code } = await makeSession(admin.id, exam, { entry: 'registered', participants: [id] })
    const rows = await inDb(({ storage }) => {
      const caller = { login: 'l'.repeat(64), device: 'd'.repeat(64) }, count = {} as Record<string, number>
      const step = (name: string, run: (sql: SqlStorage) => unknown) => { const { sql, written } = counting(storage.sql); ok(run(sql)); count[name] = written() }
      step('login', sql => login(sql, '1', pin, caller.login))
      let attempt = 0
      step('start', sql => { attempt = ok(startAttempt(sql, code, caller, {})).id })
      step('violation', sql => saveAttempt(sql, attempt, caller, { revision: 1, answers: {}, violation: 'hidden' }))
      step('submit', sql => submitAttempt(sql, attempt, caller, { revision: 2, answers: {} }))
      return count
    })
    expect(rows).toEqual({ login: 1, start: 5, violation: 3, submit: 2 })
  })

  it('keeps a save within the 30 seconds and refuses a later one (TC-21)', async () => {
    const { session } = await setup({ settings: { minutes: 10 } }), browser = new Browser(), id = await browser.begin(session.code)
    const essay = (await browser.read(id)).paper!.questions.find(q => q.type === 'essay')!.id
    await age(id, 10 + 20 / 60)
    expect(await json(browser.save(id, 1, { [essay]: 'terlambat sedikit' }))).toMatchObject({ revision: 1, status: 'submitted', left: 0 })
    await age(id, 20 / 60)
    const late = await browser.save(id, 2, { [essay]: 'terlalu lambat' })
    expect(late.status).toBe(409)
    expect(await late.json()).toEqual({ error: 'Waktu habis. Jawaban terakhir yang tersimpan sudah dikumpulkan.', code: 'submitted' })
    const stored = await row(id)
    expect(stored.answers).toContain('terlambat sedikit')
    expect(stored).toMatchObject({ status: 'submitted', submitted_by: 'time' })
  })

  it('lets the alarm submit and grade what nobody submitted (TC-24)', async () => {
    const { session } = await setup({ settings: { minutes: 10 }, questions: SAMPLE.slice(0, 2) }), browser = new Browser(), id = await browser.begin(session.code)
    const other = await new Browser().begin(session.code)
    const single = (await browser.read(id)).paper!.questions.find(q => q.type === 'single')!
    await browser.save(id, 1, { [single.id]: solve(single) })
    expect(await inDb(({ storage }) => storage.getAlarm())).toBeGreaterThan(Date.now())
    await age(id, 11)
    expect(await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))).toBe(true)
    const stored = await row(id)
    expect(stored).toMatchObject({ status: 'submitted', submitted_by: 'time', score: 33.33 })
    expect(Date.parse(stored.submitted_at) - Date.parse(stored.started_at)).toBe(10 * 60_000)
    expect(await row(other)).toMatchObject({ status: 'active' })
    expect(await inDb(({ storage }) => storage.getAlarm())).toBeGreaterThan(Date.now()) // for the other one
  })

  it('refuses to submit too early or with empty questions when the exam says so', async () => {
    const { session } = await setup({ settings: { minutes: 60, least: 10, all: true }, questions: SAMPLE.slice(0, 2) }), browser = new Browser(), id = await browser.begin(session.code)
    const questions = (await browser.read(id)).paper!.questions, single = questions.find(q => q.type === 'single')!
    expect(await json(browser.submit(id, 1, {}))).toMatchObject({ error: 'Belum bisa dikumpulkan. Waktu pengerjaan paling singkat 10 menit.' })
    await age(id, 11)
    expect(await json(browser.submit(id, 2, { [single.id]: 0 }))).toMatchObject({ error: 'Masih ada 1 soal yang belum dijawab.' })
    expect(await json(browser.submit(id, 3, Object.fromEntries(questions.map(q => [q.id, solve(q)]))))).toMatchObject({ status: 'submitted' })
    expect(await row(id)).toMatchObject({ score: 100 })
    expect(await json(browser.save(id, 4, {}))).toMatchObject({ error: 'Ujian ini sudah dikumpulkan.', code: 'submitted' })
  })
})
