import { describe, expect, it } from 'vitest'
import { accountSession, ORIGIN } from '../../../tests/helpers'
import { env, exports } from 'cloudflare:workers'
import type { BankPage, BankSummary } from './contract'
import { parseRange } from './file-store'
import { sweep } from './jobs'
import { Browser, SAMPLE, bootstrapAdmin, call, db, inDb, json, makeExam, makeSession, ok, setup } from './testing'

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], MP3 = [0x49, 0x44, 0x33]
const bytes = (head: number[], size = 64) => { const all = new Uint8Array(size); all.set(head); for (let i = head.length; i < Math.min(size, 5000); i++) all[i] = i % 251; return all }
const send = (cookie: string, kind: string, data: Uint8Array<ArrayBuffer>, name = 'x') => { const body = new FormData(); body.set('kind', kind); body.set('file', new File([data], name)); return exports.default.fetch(new Request(`${ORIGIN}/api/ujian/files`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body })) }
const uploaded = async (cookie: string, kind: 'image' | 'audio', size?: number) => (await json<{ id: string }>(send(cookie, kind, bytes(kind === 'image' ? PNG : MP3, size)))).id
const single = (body: string, more: Record<string, unknown> = {}) => ({ type: 'single', body, content: { options: [{ t: 'a', ok: true }, { t: 'b' }] }, ...more })

async function teachers() {
  const { cookie, user } = await bootstrapAdmin(), first = await accountSession(cookie, 'guru_a'), second = await accountSession(cookie, 'guru_b')
  const api = (who: string) => <T = Record<string, unknown>>(path: string, method = 'GET', body?: unknown) => call(`/api/ujian/${path}`, { method, body, cookie: who }) as Promise<Response & { json(): Promise<T> }>
  return { cookie, user, a: api(first), b: api(second), first, second }
}

describe('banks (TC-02, in part)', () => {
  it('are private until shared; a shared one can be read and copied, not changed', async () => {
    const { a, b } = await teachers(), { id } = await json<{ id: number }>(a('banks', 'POST', { name: 'Aljabar', subject: 'Matematika' }))
    const passage = await json<{ id: number }>(a(`banks/${id}/passages`, 'POST', { title: 'Teks', body: 'Isi' }))
    const question = await json<{ id: number }>(a(`banks/${id}/questions`, 'POST', single('1 + 1?', { passage_id: passage.id, tags: ['mudah'] })))
    expect((await b(`banks/${id}`)).status).toBe(404)
    expect((await b(`banks/${id}/copy`, 'POST', {})).status).toBe(404)
    expect((await json<{ banks: BankSummary[] }>(b('banks'))).banks).toEqual([])
    expect((await json<{ tags: string[] }>(b('tags'))).tags).toEqual([])
    await a(`banks/${id}`, 'PUT', { shared: true })
    expect((await json<BankPage>(b(`banks/${id}`)))).toMatchObject({ bank: { mine: false, owner: 'guru_a' }, questions: [{ body: '1 + 1?', tags: ['mudah'] }] })
    const refused: [string, string, unknown?][] = [[`banks/${id}`, 'PUT', { name: 'x' }], [`banks/${id}`, 'DELETE'], [`banks/${id}/questions`, 'POST', single('x')], [`banks/${id}/questions/${question.id}`, 'PUT', single('x')], [`banks/${id}/questions/${question.id}`, 'DELETE'],
      [`banks/${id}/questions/${question.id}`, 'PATCH', { to: 0 }], [`banks/${id}/questions`, 'PATCH', { ids: [question.id], active: false }], [`banks/${id}/passages/${passage.id}`, 'PUT', { title: 'x', body: 'x' }], [`banks/${id}/passages/${passage.id}`, 'DELETE']]
    for (const [path, method, body] of refused) expect((await b(path, method, body)).status, `${method} ${path}`).toBe(404)
    const copy = await json<{ id: number }>(b(`banks/${id}/copy`, 'POST', {})), copied = await json<BankPage>(b(`banks/${copy.id}`))
    expect(copied).toMatchObject({ bank: { name: 'Salinan Aljabar', mine: true, shared: false }, questions: [{ body: '1 + 1?' }], passages: [{ title: 'Teks' }] })
    expect(copied.questions[0]!.passage_id).toBe(copied.passages[0]!.id)
    expect((await b(`banks/${copy.id}/questions/${copied.questions[0]!.id}`, 'PUT', single('2 + 2?'))).status).toBe(200)
    expect((await json<BankPage>(a(`banks/${id}`))).questions[0]!.body).toBe('1 + 1?')
  })
  it('keep their order when a question is moved', async () => {
    const { a } = await teachers(), { id } = await json<{ id: number }>(a('banks', 'POST', { name: 'B' })), ids: number[] = []
    for (const body of ['A', 'B', 'C', 'D']) ids.push((await json<{ id: number }>(a(`banks/${id}/questions`, 'POST', single(body)))).id)
    const order = async () => (await json<BankPage>(a(`banks/${id}`))).questions.map(question => question.body).join('')
    await a(`banks/${id}/questions/${ids[3]}`, 'PATCH', { to: 1 }); expect(await order()).toBe('ADBC')
    await a(`banks/${id}/questions/${ids[0]}`, 'PATCH', { to: 3 }); expect(await order()).toBe('DBCA')
    expect((await a(`banks/${id}/questions/${ids[0]}`, 'PATCH', { to: 4 })).status).toBe(400)
  })
})

describe('tags (TC-44)', () => {
  it('are cleaned, limited, and added to several questions or none', async () => {
    const { a } = await teachers(), { id } = await json<{ id: number }>(a('banks', 'POST', { name: 'B' }))
    const one = await json<{ id: number }>(a(`banks/${id}/questions`, 'POST', single('A', { tags: [' #Aljabar ', 'aljabar', 'KELAS  7'] })))
    const two = await json<{ id: number }>(a(`banks/${id}/questions`, 'POST', single('B', { tags: ['1', '2', '3', '4'] })))
    const tags = async () => (await json<BankPage>(a(`banks/${id}`))).questions.map(question => question.tags)
    expect(await tags()).toEqual([['aljabar', 'kelas 7'], ['1', '2', '3', '4']])
    expect(await json(a(`banks/${id}/questions`, 'POST', single('C', { tags: ['1', '2', '3', '4', '5', '6'] })))).toEqual({ error: 'Paling banyak 5 tag untuk satu soal.' })
    expect(await json(a(`banks/${id}/questions`, 'POST', single('C', { tags: ['x'.repeat(31)] })))).toEqual({ error: 'Tag paling panjang 30 karakter.' })
    expect(await json(a(`banks/${id}/questions`, 'PATCH', { ids: [one.id, two.id], tags: ['5', '6'] }))).toEqual({ error: 'Paling banyak 5 tag untuk satu soal.' })
    expect((await tags())[0]).toEqual(['aljabar', 'kelas 7'])
    await a(`banks/${id}/questions`, 'PATCH', { ids: [one.id, two.id], tags: ['Mudah'] })
    expect(await tags()).toEqual([['aljabar', 'kelas 7', 'mudah'], ['1', '2', '3', '4', 'mudah']])
    expect((await json<{ tags: string[] }>(a('tags'))).tags[0]).toBe('mudah')
  })
})

describe('switching off (TC-45)', () => {
  it('keeps a question out of exams, and refuses to publish a draft that uses it', async () => {
    const { admin, bank, questions, exam } = await setup({ questions: SAMPLE.slice(0, 3) }), id = admin.id
    const draft = ok(await db().ujianExamCreate(id, { title: 'Draf' })).id
    ok(await db().ujianExamAdd(id, draft, questions))
    ok(await db().ujianQuestionsChange(id, bank, { ids: [questions[0]!], active: false }))
    expect(ok(await db().ujianBank(id, bank)).questions[0]).toMatchObject({ active: false, used: { titles: ['Draf'], others: 0 } })
    expect(await db().ujianExamPublish(id, draft)).toMatchObject({ error: '1 soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian.' })
    const other = ok(await db().ujianExamCreate(id, { title: 'Lain' })).id
    expect(ok(await db().ujianExamAdd(id, other, questions)).added).toBe(2)
    ok(await db().ujianBankUpdate(id, bank, { active: false }))
    expect(await db().ujianExamPublish(id, draft)).toMatchObject({ error: '3 soal tidak aktif. Aktifkan lagi atau keluarkan dari ujian.' })
    expect(ok(await db().ujianExamAdd(id, ok(await db().ujianExamCreate(id, { title: 'C' })).id, questions)).added).toBe(0)
    const session = await makeSession(id, exam, { name: 'Sesi 2' }), browser = new Browser(), attempt = await browser.begin(session.code)
    expect((await browser.read(attempt)).paper!.questions).toHaveLength(3) // the published copy stays
  })
  it('does not name another teacher’s draft', async () => {
    const { a, b } = await teachers(), { id } = await json<{ id: number }>(a('banks', 'POST', { name: 'B' })), question = await json<{ id: number }>(a(`banks/${id}/questions`, 'POST', single('A')))
    await a(`banks/${id}`, 'PUT', { shared: true })
    const exam = await json<{ id: number }>(b('exams', 'POST', { title: 'Rahasia' }))
    await b(`exams/${exam.id}/questions`, 'POST', { ids: [question.id] })
    expect((await json<BankPage>(a(`banks/${id}`))).questions[0]!.used).toEqual({ titles: [], others: 1 })
  })
})

describe('passages (TC-43)', () => {
  it('are copied once into an exam, which later changes do not touch, and stay while in use', async () => {
    const { cookie, user: { id } } = await bootstrapAdmin(), bank = ok(await db().ujianBankCreate(id, { name: 'B' })).id
    const passage = ok(await db().ujianPassageSave(id, bank, { title: 'T', body: 'Bacaan lama' })).id, made: number[] = []
    for (const body of ['A', 'B']) made.push(ok(await db().ujianQuestionSave(id, bank, single(body, { passage_id: passage }))).id)
    const exam = await makeExam(id, made), session = await makeSession(id, exam)
    ok(await db().ujianPassageSave(id, bank, { title: 'T', body: 'Bacaan baru' }, passage))
    const browser = new Browser(), { paper } = await browser.read(await browser.begin(session.code))
    expect(paper!.passages.map(item => item.body)).toEqual(['Bacaan lama'])
    expect(new Set(paper!.questions.map(question => question.passage)).size).toBe(1)
    expect(await json(call(`/api/ujian/banks/${bank}/passages/${passage}`, { method: 'DELETE', cookie }))).toEqual({ error: 'Bacaan ini masih dipakai 2 soal.' })
    for (const question of made) ok(await db().ujianQuestionDelete(id, bank, question))
    expect((await call(`/api/ujian/banks/${bank}/passages/${passage}`, { method: 'DELETE', cookie })).status).toBe(200)
  })
})

describe('files (TC-10)', () => {
  it('are taken by their bytes and size', async () => {
    const { cookie } = await bootstrapAdmin(), said = async (kind: string, data: Uint8Array<ArrayBuffer>) => { const response = await send(cookie, kind, data); return [response.status, (await response.json<{ error?: string }>()).error] }
    expect(await said('image', bytes(PNG))).toEqual([201, undefined])
    expect(await said('image', bytes(PNG, 500 * 1024 + 1))).toEqual([413, 'Gambar terlalu besar (maksimal 500 KB).'])
    expect(await said('audio', bytes(MP3, 10 * 1024 * 1024 + 1))).toEqual([413, 'Audio terlalu besar (maksimal 10 MB). Potong atau kecilkan dulu.'])
    expect(await said('image', bytes(MP3))).toEqual([415, 'Gambar harus berupa JPEG, PNG, atau WebP.'])
    expect(await said('audio', bytes(PNG))).toEqual([415, 'Audio harus berupa MP3 atau M4A.'])
    expect(await said('image', new TextEncoder().encode('<svg onload=alert(1)>'))).toEqual([415, 'Gambar harus berupa JPEG, PNG, atau WebP.'])
    expect((await send('', 'image', bytes(PNG))).status).toBe(401)
    expect(await inDb(({ storage }) => storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM ujian_files').one().n)).toBe(1)
  })
  it('reach only staff who may see the question and participants whose paper shows them', async () => {
    const { cookie, a, b, user } = await teachers(), image = await uploaded(cookie, 'image'), hidden = await uploaded(cookie, 'image'), other = await uploaded(cookie, 'image')
    const bank = ok(await db().ujianBankCreate(user.id, { name: 'B' })).id
    const first = ok(await db().ujianQuestionSave(user.id, bank, { ...single(`Lihat ![](file:${image})`), explanation: `![](file:${hidden})` })).id, second = ok(await db().ujianQuestionSave(user.id, bank, single(`![](file:${other})`))).id
    expect((await a(`banks/${bank}/files/${image}`)).status).toBe(404)
    ok(await db().ujianBankUpdate(user.id, bank, { shared: true }))
    const seen = await a(`banks/${bank}/files/${image}`)
    expect([seen.status, seen.headers.get('content-type'), seen.headers.get('cache-control')]).toEqual([200, 'image/png', 'private, max-age=86400, immutable'])
    const mine = await json<{ id: number }>(b('banks', 'POST', { name: 'Punya B' }))
    expect((await b(`banks/${mine.id}/files/${image}`)).status).toBe(404) // not in that bank

    const exam = await makeExam(user.id, [first]), session = await makeSession(user.id, exam), attempt = await makeExam(user.id, [second])
    const browser = new Browser(), id = await browser.begin(session.code), file = (name: string) => browser.call(`attempts/${id}/files/${name}`)
    expect((await file(image)).status).toBe(200)
    expect([(await file(other)).status, (await file(hidden)).status]).toEqual([404, 404])
    expect((await new Browser().call(`attempts/${id}/files/${image}`)).status).toBe(404)
    expect((await call(`/api/ujian/exams/${exam}/files/${image}`, { cookie })).status).toBe(200)
    expect((await call(`/api/ujian/exams/${attempt}/files/${image}`, { cookie })).status).toBe(404)
    expect((await a(`exams/${exam}/files/${image}`)).status).toBe(404)
  })
  it('refuses a question whose image is gone', async () => {
    const { user: { id } } = await bootstrapAdmin(), bank = ok(await db().ujianBankCreate(id, { name: 'B' })).id
    expect(await db().ujianQuestionSave(id, bank, single('![](file:0123456789abcdef)'))).toMatchObject({ status: 400 })
  })
})

describe('audio in ranges (TC-39)', () => {
  it('reads a range', () => {
    expect(parseRange(null, 100)).toBeNull(); expect(parseRange('bytes=0-1', 100)).toEqual({ offset: 0, length: 2 }); expect(parseRange('bytes=90-', 100)).toEqual({ offset: 90, length: 10 })
    expect(parseRange('bytes=-5', 100)).toEqual({ offset: 95, length: 5 }); expect(parseRange('bytes=5-999', 100)).toEqual({ offset: 5, length: 95 })
    for (const wrong of ['bytes=100-', 'bytes=-', 'bytes=5-4', 'lines=1-2', 'bytes=-0']) expect(parseRange(wrong, 100), wrong).toBe('invalid')
  })
  it('answers 206 with the right bytes', async () => {
    const { cookie, user: { id } } = await bootstrapAdmin(), clip = await uploaded(cookie, 'audio', 4000), all = bytes(MP3, 4000), bank = ok(await db().ujianBankCreate(id, { name: 'B' })).id
    const question = ok(await db().ujianQuestionSave(id, bank, single('Dengar.', { audio_id: clip, audio_plays: 2 }))).id, session = await makeSession(id, await makeExam(id, [question]))
    const browser = new Browser(), attempt = await browser.begin(session.code), path = `/api/ujian/p/attempts/${attempt}/files/${clip}`
    const part = await call(path, { cookie: browser.cookie, headers: { Range: 'bytes=100-199' } })
    expect([part.status, part.headers.get('content-range'), part.headers.get('content-length'), part.headers.get('content-type')]).toEqual([206, 'bytes 100-199/4000', '100', 'audio/mpeg'])
    expect(new Uint8Array(await part.arrayBuffer())).toEqual(all.slice(100, 200))
    const whole = await call(path, { cookie: browser.cookie })
    expect(whole.status).toBe(200); expect(new Uint8Array(await whole.arrayBuffer())).toEqual(all)
    const wrong = await call(path, { cookie: browser.cookie, headers: { Range: 'bytes=4000-' } })
    expect([wrong.status, wrong.headers.get('content-range')]).toEqual([416, 'bytes */4000'])
  })
})

describe('plays (TC-40)', () => {
  it('are counted per clip, not per question, and never go down', async () => {
    const { cookie, user: { id } } = await bootstrapAdmin(), clip = await uploaded(cookie, 'audio'), bank = ok(await db().ujianBankCreate(id, { name: 'B' })).id, made: number[] = []
    for (const body of ['A', 'B']) made.push(ok(await db().ujianQuestionSave(id, bank, single(body, { audio_id: clip, audio_plays: 2 }))).id)
    const session = await makeSession(id, await makeExam(id, made)), browser = new Browser(), attempt = await browser.begin(session.code)
    expect((await browser.read(attempt)).paper!.questions.map(question => question.audio)).toEqual([{ id: clip, plays: 2 }, { id: clip, plays: 2 }])
    await browser.save(attempt, 1, {}, { plays: { [clip]: 2, lain: 9 } }); expect((await browser.read(attempt)).plays).toEqual({ [clip]: 2 })
    await browser.save(attempt, 2, {}, { plays: { [clip]: 1 } }); expect((await browser.read(attempt)).plays).toEqual({ [clip]: 2 })
  })
})

describe('the sweep (TC-38)', () => {
  it('removes a file nobody mentions after a day, and keeps one that only a published exam mentions', async () => {
    const { cookie, user: { id } } = await bootstrapAdmin(), bank = ok(await db().ujianBankCreate(id, { name: 'B' })).id
    const [unused, image, clip, passage] = [await uploaded(cookie, 'image'), await uploaded(cookie, 'image'), await uploaded(cookie, 'audio'), await uploaded(cookie, 'image')]
    const text = ok(await db().ujianPassageSave(id, bank, { title: 'T', body: `![](file:${passage})` })).id
    const question = ok(await db().ujianQuestionSave(id, bank, { ...single('A', { audio_id: clip, passage_id: text }), content: { options: [{ t: `![](file:${image})`, ok: true }, { t: 'b' }] } })).id
    await makeExam(id, [question]); ok(await db().ujianBankDelete(id, bank))
    const run = (now: number) => inDb(({ storage }) => sweep({ sql: storage.sql, storage, env, write: async step => step() }, now))
    const left = async () => (await inDb(({ storage }) => storage.sql.exec<{ id: string }>('SELECT id FROM ujian_files').toArray().map(row => row.id))).sort()
    await run(Date.now() + 3600_000); expect(await left()).toHaveLength(4)
    await run(Date.now() + 25 * 3600_000); expect(await left()).toEqual([image, clip, passage].sort())
    expect(await env.FILES!.head(unused)).toBeNull(); expect(await env.FILES!.head(image)).not.toBeNull()
  })
})
