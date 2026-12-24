// Monitoring, violations, and the proctor's actions (SPEC 9).
import { runDurableObjectAlarm } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { accountSession, ORIGIN } from '../../../tests/helpers'
import type { AttemptEvent, AttemptState, WatchEvent, WatchPage } from './contract'
import { Browser, at, call, db, inDb, json, makeSession, ok, setup, type Setup } from './testing'

const settle = () => new Promise(resolve => setTimeout(resolve, 30))
async function listen<T>(path: string, cookie: string, origin = ORIGIN) {
  const response = await call(`/api/ujian/${path}/live`, { cookie, headers: { Upgrade: 'websocket', Origin: origin } }), events: T[] = []
  let closed = 0
  if (response.webSocket) {
    response.webSocket.accept()
    response.webSocket.addEventListener('message', event => { if (event.data !== 'pong') events.push(JSON.parse(String(event.data)) as T) })
    response.webSocket.addEventListener('close', event => { closed = event.code })
    await settle()
  }
  return { status: response.status, socket: response.webSocket!, events, closed: () => closed, take: async () => { await settle(); return events.splice(0) } }
}
const staff = (cookie: string, session: number) => ({
  page: async () => json<WatchPage>(call(`/api/ujian/sessions/${session}/watch`, { cookie })),
  send: (path: string, body: unknown = {}) => call(`/api/ujian/sessions/${session}/${path}`, { method: 'POST', body, cookie }),
  live: () => listen<WatchEvent>(`sessions/${session}`, cookie),
})
const person = async (admin: number, number = '1') => ok(await db().ujianParticipantCreate(admin, { number, name: `Siswa ${number}` }))
const registered = async ({ admin, exam }: Setup, number = '1') => {
  const { id, pin } = await person(admin.id, number), session = await makeSession(admin.id, exam, { entry: 'registered', participants: [id] }), browser = new Browser()
  await browser.login(number, pin)
  return { id, pin, session, browser, attempt: await browser.begin(session.code, {}) }
}
const userId = (name: string) => inDb(({ storage }) => storage.sql.exec<{ id: number }>('SELECT id FROM users WHERE username = ?', name).one().id)

describe('who may watch (TC-03)', () => {
  it('lets a proctor into the named session only, without questions, keys, or scores', async () => {
    const it = await setup(), proctor = await accountSession(it.admin.cookie, 'pengawas', 'member'), id = await userId('pengawas')
    const mine = await makeSession(it.admin.id, it.exam, { name: 'Dua', proctors: [id] }), browser = new Browser(), attempt = await browser.begin(mine.code)
    await browser.submit(attempt, 1, {})
    const watch = staff(proctor, mine.id), text = JSON.stringify(await watch.page())
    expect(JSON.parse(text)).toMatchObject({ name: 'Dua', owner: false, total: 9, rows: [{ status: 'submitted', name: 'Budi' }] })
    for (const secret of ['KUNCI', 'Tokyo', 'score', 'Ibu kota']) expect(text, secret).not.toContain(secret)
    const other = staff(proctor, it.session.id)
    expect((await other.live()).status).toBe(404)
    for (const path of ['watch', 'live']) expect((await call(`/api/ujian/sessions/${it.session.id}/${path}`, { cookie: proctor, headers: path === 'live' ? { Upgrade: 'websocket' } : {} })).status).toBe(404)
    for (const [path, body] of [['pause', { on: true }], ['token', {}], ['message', { text: 'Hai' }], [`attempts/${attempt}/unlock`, {}]] as const) expect((await other.send(path, body)).status, path).toBe(404)
    // The exam itself, and what its owner alone may do.
    for (const path of [`exams/${it.exam}`, `banks/${it.bank}`, `sessions/${mine.id}/why?number=1`]) expect((await call(`/api/ujian/${path}`, { cookie: proctor })).status, path).toBe(404)
    expect((await watch.send('close')).status).toBe(404)
    // An attempt of another session, reached through one's own.
    const outside = await new Browser().begin(it.session.code)
    expect((await watch.send(`attempts/${outside}/submit`)).status).toBe(404)
  })

  it('refuses other origins and anonymous callers, and lets go of a proctor taken off the session', async () => {
    const it = await setup(), proctor = await accountSession(it.admin.cookie, 'pengawas', 'member'), id = await userId('pengawas')
    const session = await makeSession(it.admin.id, it.exam, { proctors: [id] })
    expect((await listen(`sessions/${session.id}`, '')).status).toBe(401)
    expect((await listen(`sessions/${session.id}`, proctor, 'https://lain.example')).status).toBe(403)
    const live = await staff(proctor, session.id).live()
    expect(live.status).toBe(101)
    ok(await db().ujianSessionUpdate(it.admin.id, session.id, { name: 'S', entry: 'open', starts_at: await inDb(({ storage }) => storage.sql.exec<{ t: string }>('SELECT starts_at AS t FROM ujian_sessions WHERE id = ?', session.id).one().t), ends_at: at(100) }))
    await settle()
    expect(live.closed()).toBe(4001)
  })
})

describe('sockets (TC-28)', () => {
  it('give staff progress, and a participant only their own attempt', async () => {
    const it = await setup({ settings: { lock: 1 } }), watch = staff(it.admin.cookie, it.session.id), live = await watch.live()
    expect(await live.take()).toEqual([{ t: 'who', ids: [] }])
    const ani = new Browser(), beni = new Browser(), a = await ani.begin(it.session.code, { name: 'Ani' }), b = await beni.begin(it.session.code, { name: 'Beni' })
    expect((await live.take()).map(event => event.t === 'row' && [event.row.name, event.row.answered, event.row.status])).toEqual([['Ani', 0, 'active'], ['Beni', 0, 'active']])
    expect((await listen(`p/attempts/${a}`, beni.cookie)).status).toBe(404)
    const one = await listen<AttemptEvent>(`p/attempts/${a}`, ani.cookie), two = await listen<AttemptEvent>(`p/attempts/${b}`, beni.cookie)
    expect(await one.take()).toMatchObject([{ t: 'state', state: { id: a, status: 'active', paused: false } }])
    await two.take()
    expect(await live.take()).toEqual([{ t: 'online', id: a, on: true }, { t: 'online', id: b, on: true }])
    await ani.save(a, 1, { [(await ani.read(a)).paper!.questions[0]!.id]: 'x' })
    const [row] = await live.take()
    expect(row).toMatchObject({ t: 'row', row: { id: a } })
    expect(JSON.stringify(row)).not.toMatch(/score|answers|seed|KUNCI/)

    await watch.send(`attempts/${a}/minutes`, { minutes: 5 })
    expect(await one.take()).toMatchObject([{ t: 'state', state: { id: a } }, { t: 'message', text: 'Pengawas menambah waktumu 5 menit.' }])
    expect(await json(watch.send('message', { text: ' Tenang ya ' }))).toEqual({ reached: 2 })
    expect(await one.take()).toEqual([{ t: 'message', text: 'Tenang ya' }])
    await two.take(); await live.take()
    expect(await json(watch.send('message', { text: 'Untukmu', attempt: b }))).toEqual({ reached: 1 })
    expect(await two.take()).toEqual([{ t: 'message', text: 'Untukmu' }])
    expect((await watch.send('message', { text: 'x'.repeat(201) })).status).toBe(400)

    await watch.send('pause', { on: true })
    expect(await one.take()).toMatchObject([{ t: 'state', state: { paused: true } }])
    expect((await two.take())).toMatchObject([{ t: 'state', state: { id: b, paused: true } }])
    await watch.send('pause', { on: false })
    expect(await one.take()).toMatchObject([{ t: 'state', state: { paused: false } }])
    await two.take(); await live.take()
    await beni.save(b, 1, {}, { violation: 'hidden' })
    expect(await live.take()).toMatchObject([{ t: 'row', row: { id: b, status: 'locked', violations: 1 } }])
    expect(await one.take()).toEqual([])
    one.socket.send('ping'); live.socket.send('who')
    expect(await live.take()).toEqual([{ t: 'who', ids: [a, b] }])
    two.socket.close()
    expect(await live.take()).toEqual([{ t: 'online', id: b, on: false }])
    await watch.send('close')
    expect((await one.take()).at(-1)).toMatchObject({ t: 'state', state: { status: 'submitted', submitted_by: 'proctor' } })
  })

  it('hear of an attempt that the alarm submitted', async () => {
    const it = await setup(), live = await staff(it.admin.cookie, it.session.id).live(), browser = new Browser(), id = await browser.begin(it.session.code)
    await live.take()
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_attempts SET started_at = ? WHERE id = ?', at(-200), id) })
    await runDurableObjectAlarm(env.DB.get(env.DB.idFromName('main')))
    expect(await live.take()).toMatchObject([{ t: 'row', row: { id, status: 'submitted', submitted_by: 'time' } }])
  })
})

describe('violations (TC-26, TC-27)', () => {
  it('lock at the limit with the answers sent along; a proctor opens it, and the log says who', async () => {
    const it = await setup({ settings: { lock: 2 } }), browser = new Browser(), id = await browser.begin(it.session.code), watch = staff(it.admin.cookie, it.session.id)
    const essay = String((await browser.read(id)).paper!.questions.find(question => question.type === 'essay')!.id), long = () => inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_violations SET created_at = ?', at(-1)) })
    expect(await json<AttemptState>(browser.save(id, 1, { [essay]: 'satu' }, { violation: 'hidden' }))).toMatchObject({ status: 'active', violations: 1 })
    expect(await json<AttemptState>(browser.save(id, 2, { [essay]: 'dua' }, { violation: 'blur' }))).toMatchObject({ status: 'active', violations: 1 }) // within 3 seconds
    await long()
    expect(await json<AttemptState>(browser.save(id, 3, { [essay]: 'tiga' }, { violation: 'fullscreen' }))).toMatchObject({ status: 'locked', violations: 2 })
    expect((await browser.save(id, 4, { [essay]: 'empat' })).status).toBe(409)
    expect((await watch.send(`attempts/${id}/unlock`)).status).toBe(200)
    expect((await watch.send(`attempts/${id}/unlock`)).status).toBe(409)
    expect(await browser.read(id)).toMatchObject({ status: 'active', violations: 0, answers: { [essay]: 'tiga' } })
    await long()
    expect(await json<AttemptState>(browser.save(id, 5, {}, { violation: 'hidden' }))).toMatchObject({ status: 'active', violations: 1 })
    expect((await watch.page()).log).toMatchObject([{ action: 'unlock', whom: 'Budi', who: 'owner' }])
  })

  it('keep at most 50 rows', async () => {
    const it = await setup({ settings: { lock: 0 } }), browser = new Browser(), id = await browser.begin(it.session.code)
    for (let i = 1; i <= 53; i++) { await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_violations SET created_at = ?', at(-1)) }); await browser.save(id, i, {}, { violation: 'blur' }) }
    expect(await inDb(({ storage }) => storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_violations').one().n)).toBe(50)
    expect((await browser.read(id)).violations).toBe(53)
  })
})

describe('one device (TC-25)', () => {
  it('lets a registered participant go on elsewhere after a reset and a new login', async () => {
    const it = await setup(), { browser, attempt, pin, session } = await registered(it), second = new Browser(), watch = staff(it.admin.cookie, session.id)
    const essay = String((await browser.read(attempt)).paper!.questions.find(question => question.type === 'essay')!.id)
    await browser.save(attempt, 1, { [essay]: 'tersimpan' })
    await second.login('1', pin)
    expect(await json(second.call(`attempts/${attempt}/resume`, 'POST', {}))).toMatchObject({ code: 'device' })
    const live = await listen<AttemptEvent>(`p/attempts/${attempt}`, browser.cookie)
    await live.take()
    expect(await json(watch.send(`attempts/${attempt}/reset`))).toEqual({ code: null })
    expect((await live.take())).toEqual([{ t: 'reload' }])
    expect(live.closed()).toBe(4000)
    expect((await second.read(attempt)) as unknown).toMatchObject({ code: 'login' })
    await second.login('1', pin)
    expect(await json(second.call(`attempts/${attempt}/resume`, 'POST', {}))).toEqual({ id: attempt })
    expect(await second.read(attempt)).toMatchObject({ status: 'active', answers: { [essay]: 'tersimpan' } })
    await browser.login('1', pin)
    expect((await browser.save(attempt, 2, { [essay]: 'lama' })).status).toBe(409)
    expect(await json(browser.call(`attempts/${attempt}/resume`, 'POST', {}))).toMatchObject({ code: 'device' })
  })

  it('lets somebody from an open link go on with the code, once, and counts wrong ones', async () => {
    const it = await setup(), first = new Browser(), id = await first.begin(it.session.code), second = new Browser(), watch = staff(it.admin.cookie, it.session.id), resume = (code: string) => second.call(`link/${it.session.code}/resume`, 'POST', { code })
    expect((await resume('123456')).status).toBe(403)
    const { code } = await json<{ code: string }>(watch.send(`attempts/${id}/reset`))
    expect(code).toMatch(/^\d{6}$/)
    expect(await json(first.call(`attempts/${id}`))).toMatchObject({ code: 'resume' })
    const wrong = code === '000000' ? '111111' : '000000'
    for (let i = 0; i < 10; i++) expect((await resume(wrong)).status).toBe(403)
    expect((await resume(code)).status).toBe(429)
    const fresh = (await json<{ code: string }>(watch.send(`attempts/${id}/reset`))).code
    expect(await json(resume(fresh))).toEqual({ id })
    expect(await second.read(id)).toMatchObject({ status: 'active' })
    expect((await first.call(`attempts/${id}`)).status).toBe(404)
    expect((await new Browser().call(`link/${it.session.code}/resume`, 'POST', { code: fresh })).status).toBe(403)
  })
})

describe('actions on a session', () => {
  it('pause and go on give the time back, submit and token are logged', async () => {
    const it = await setup({ session: { needsToken: true } }), browser = new Browser(), id = await browser.begin(it.session.code, { name: 'Budi', token: it.session.token }), watch = staff(it.admin.cookie, it.session.id)
    const before = (await browser.read(id)).left
    expect((await watch.send('pause', { on: true })).status).toBe(200)
    expect((await watch.send('pause', { on: true })).status).toBe(409)
    expect(await browser.read(id)).toMatchObject({ paused: true, paper: null })
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET paused_at = ? WHERE id = ?', at(-10), it.session.id) })
    expect((await watch.send('pause', { on: false })).status).toBe(200)
    expect((await browser.read(id)).left - before).toBeGreaterThan(9.9 * 60_000)
    const { token } = await json<{ token: string }>(watch.send('token'))
    expect(token).not.toBe(it.session.token)
    expect((await new Browser().start(it.session.code, { name: 'Baru', token: it.session.token })).status).toBe(403)
    expect((await watch.send(`attempts/${id}/minutes`, { minutes: 61 })).status).toBe(400)
    expect((await watch.send(`attempts/${id}/submit`)).status).toBe(200)
    expect((await watch.send(`attempts/${id}/submit`)).status).toBe(409)
    const page = await watch.page()
    expect(page.log.map(row => row.action)).toEqual(['submit', 'token', 'resume', 'pause'])
    expect(page.rows).toMatchObject([{ id, status: 'submitted', submitted_by: 'proctor' }])
  })

  it('reads little: the page once, then nothing for a save that somebody watches', async () => {
    const it = await setup(), cost = async (run: (sql: SqlStorage) => void) => inDb(({ storage }) => {
      let read = 0
      const { sql } = storage, seen: { rowsRead: number }[] = [], counting = new Proxy(sql, { get: (_, key) => key === 'exec' ? (...args: Parameters<SqlStorage['exec']>) => { const cursor = sql.exec(...args); seen.push(cursor); return cursor } : Reflect.get(sql, key) as unknown })
      run(counting); for (const cursor of seen) read += cursor.rowsRead
      return read
    })
    const { watchPage, mayWatch } = await import('./monitor'), { saveAttempt } = await import('./attempts')
    const { browser, attempt, session } = await registered(it), hash = await inDb(({ storage }) => storage.sql.exec<{ login: string; device: string }>('SELECT (SELECT token_hash FROM ujian_logins) AS login, (SELECT device_hash FROM ujian_attempts WHERE id = ?) AS device', attempt).one())
    expect(session.id).toBeGreaterThan(0); expect(browser.cookie).toContain('peserta')
    await inDb(({ storage }) => { storage.sql.exec("INSERT INTO ujian_attempts (session_id, exam_id, name, seed, started_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300) SELECT ?, ?, 'P' || i, 's', ? FROM n", it.session.id, it.exam, at(-1)) })
    const open = await cost(sql => { watchPage(sql, it.admin.id, it.session.id) }), check = await cost(sql => { mayWatch(sql)(it.admin.id, 'x', it.session.id) })
    // The first save loads the paper into memory; every later one costs the difference.
    const saves = (from: number, to: number) => cost(sql => { for (let revision = from; revision <= to; revision++) ok(saveAttempt(sql, attempt, hash, { revision, answers: {}, flags: {}, plays: {} })) })
    const one = await saves(1, 1), save = await saves(2, 3) - one
    expect(save).toBeLessThan(10)
    expect(open).toBeLessThan(1000)
    expect(check).toBeLessThan(10)
  })
})
