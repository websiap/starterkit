// Grading, results, and their release (SPEC 10 and 11).
import { describe, expect, it } from 'vitest'
import { accountSession } from '../../../tests/helpers'
import type { AttemptReview, EssayPage, ExamPage, ExamSummary, Recap, Result, ResultsPage } from './contract'
import { reviewQuestion, showAnswer } from './paper'
import { bestOf, figures, ranked } from './stats'
import { Browser, at, call, db, inDb, json, makeSession, ok, setup, type Setup } from './testing'

const FLAT = { mixQuestions: false, mixOptions: false } as const
const TWO = [
  { type: 'single', body: 'Ibu kota Jepang?', explanation: 'KUNCI: Tokyo', points: 1, content: { options: [{ t: 'Kyoto' }, { t: 'Tokyo', ok: true }, { t: 'Osaka' }] } },
  { type: 'essay', body: 'Jelaskan fotosintesis.', explanation: 'KUNCI', points: 3, content: { rubric: 'RUBRIK' } },
] as const
const ONE = TWO.slice(0, 1)
const staff = (cookie: string) => ({
  get: (path: string) => call(`/api/ujian/${path}`, { cookie }),
  send: (method: string, path: string, body: unknown = {}) => call(`/api/ujian/${path}`, { method, body, cookie }),
})
const questionsOf = (exam: number) => inDb(({ storage }) => storage.sql.exec<{ id: number }>('SELECT id FROM ujian_exam_questions WHERE exam_id = ? ORDER BY position', exam).toArray().map(row => row.id))
const stored = (id: number) => inDb(({ storage }) => { const row = storage.sql.exec<{ score: number | null; scores: string; seconds: number }>('SELECT score, scores, seconds FROM ujian_attempts WHERE id = ?', id).one(); return { ...row, scores: Object.values(JSON.parse(row.scores)) } })
const over = (session: number) => inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET ends_at = ? WHERE id = ?', at(-1), session) })
/** Somebody with a browser of their own hands in these answers, in the exam's order; undefined leaves one empty. */
async function hand(it: Setup, name: string, answers: unknown[], code = it.session.code) {
  const browser = new Browser(), id = await browser.begin(code, { name }), ids = await questionsOf(it.exam)
  const done = await browser.submit(id, 1, Object.fromEntries(answers.flatMap((answer, i) => answer === undefined ? [] : [[ids[i], answer]])))
  if (!done.ok) throw new Error(await done.text())
  return { browser, id, result: async () => (await browser.read(id)).result }
}

describe('grading', () => {
  it('has no score until every essay is graded (TC-30)', async () => {
    const it = await setup({ settings: { ...FLAT, release: 'submit' }, questions: TWO }), owner = staff(it.admin.cookie), [, essay] = await questionsOf(it.exam)
    const budi = await hand(it, 'Budi', [1, 'Tumbuhan membuat makanan.']), dewi = await hand(it, 'Dewi', [1])
    expect(await budi.result()).toMatchObject({ score: null, waiting: true, passed: null })
    expect(await dewi.result()).toMatchObject({ score: 25, waiting: false })
    expect((await json<{ exams: ExamSummary[] }>(owner.get('exams'))).exams[0]!.waiting).toBe(1)
    const page = await json<EssayPage>(owner.get(`exams/${it.exam}/essays/${essay}`))
    expect(page).toMatchObject({ n: 2, points: 3, rubric: 'RUBRIK', empty: 1, answers: [{ attempt: budi.id, text: 'Tumbuhan membuat makanan.', points: null }] })
    const grade = (points: unknown, attempt = budi.id) => owner.send('PUT', `exams/${it.exam}/essays/${essay}`, { grades: [{ attempt, points }] })
    for (const [points, error] of [[4, 'Nilai harus antara 0 dan 3.'], [-1, 'Nilai harus antara 0 dan 3.'], ['2', 'Nilai harus antara 0 dan 3.'], [1.1, 'Nilai uraian memakai kelipatan 0,25.']] as const) {
      const refused = await grade(points)
      expect([refused.status, await json(refused)]).toEqual([400, { error }])
    }
    expect((await grade(1, dewi.id)).status).toBe(404) // left empty: nothing to grade
    expect(await json(grade(2.25))).toEqual({ saved: 1 })
    expect(await stored(budi.id)).toMatchObject({ score: 81.25, scores: [1, 2.25] })
    expect(await budi.result()).toMatchObject({ score: 81.25, waiting: false })
    await grade(null)
    expect((await stored(budi.id)).score).toBeNull()
  })

  it('counts the best try (TC-30)', async () => {
    const it = await setup({ settings: { ...FLAT, tries: 3, release: 'submit', ranking: true }, questions: ONE }), [question] = await questionsOf(it.exam)
    const made = ok(await db().ujianParticipantCreate(it.admin.id, { number: '1', name: 'Budi' }))
    const session = await makeSession(it.admin.id, it.exam, { entry: 'registered', participants: [made.id] }), browser = new Browser()
    await browser.login('1', made.pin)
    const ids: number[] = []
    for (const answer of [0, 1, 0]) { const id = await browser.begin(session.code); await browser.submit(id, 1, { [question!]: answer }); ids.push(id) }
    const page = await json<ResultsPage>(staff(it.admin.cookie).get(`exams/${it.exam}/results`))
    expect(page.rows).toMatchObject([{ id: ids[1], score: 100, tries: 3, number: '1' }])
    expect((await browser.read(ids[2]!)).result).toMatchObject({ score: 0, best: 100, ranking: { place: 1, of: 1 } })
    expect(await json(browser.call('me'))).toMatchObject({ results: [{ id: ids[1], score: 100, title: 'Ujian IPA' }] })
  })

  it('grades again when a key is corrected, and keeps essay points (TC-12)', async () => {
    const it = await setup({ settings: FLAT, questions: TWO }), owner = staff(it.admin.cookie), [single, essay] = await questionsOf(it.exam)
    const budi = await hand(it, 'Budi', [2, 'Esai']), dewi = await hand(it, 'Dewi', [1, 'Esai'])
    await owner.send('PUT', `exams/${it.exam}/essays/${essay}`, { grades: [{ attempt: budi.id, points: 3 }] })
    const correct = (question: number, body: unknown) => owner.send('PUT', `exams/${it.exam}/keys/${question}`, body)
    expect(await json(correct(single!, { key: [2], points: 1 }))).toEqual({ changed: 2, graded: 2 })
    expect(await stored(budi.id)).toMatchObject({ score: 100, scores: [1, 3] })
    expect(await stored(dewi.id)).toMatchObject({ score: null, scores: [0, null] }) // still waits
    // A question that turned out to have two right answers.
    expect(await json(correct(single!, { key: [1, 2], points: 1 }))).toEqual({ changed: 1, graded: 2 })
    expect(await json(correct(single!, { key: [1, 2], points: 1 }))).toEqual({ changed: 0, graded: 2 })
    // An essay that is worth less now never keeps more than that.
    await correct(essay!, { key: 'RUBRIK', points: 2 })
    expect(await stored(budi.id)).toMatchObject({ score: 100, scores: [1, 2] })
    for (const body of [{ key: [], points: 1 }, { key: [9], points: 1 }, { key: [1], points: 0 }]) expect((await correct(single!, body)).status).toBe(400)
    // Whoever submits later is graded with the corrected key, and the bank keeps its own.
    expect((await stored((await hand(it, 'Tono', [2])).id)).scores).toEqual([1, 0])
    expect(JSON.stringify(await db().ujianBank(it.admin.id, it.bank))).toContain('{"t":"Tokyo","ok":true}')
  })

  it('corrects the key of every type, so that the given answer becomes the right one', async () => {
    const it = await setup({ settings: FLAT }), owner = staff(it.admin.cookie), ids = await questionsOf(it.exam)
    const given = [0, [1, 3], { 0: false, 1: true }, { 0: 'Medan', 1: 'Denpasar', 2: 'Pekanbaru' }, undefined, { 0: 1, 1: 0, 2: 1, 3: 0 }, 'tiga', { 1: 'Radio', 2: 'Marconi' }]
    const browser = new Browser(), id = await browser.begin(it.session.code), order = (await browser.read(id)).paper!.questions[4]!
    if (order.type !== 'order') throw new Error('order expected')
    const wrong = ['Imago', 'Pupa', 'Larva', 'Telur']
    await browser.submit(id, 1, Object.fromEntries([...given.map((answer, i) => [ids[i], i === 4 ? wrong.map(text => order.items.indexOf(text)) : answer])]))
    expect((await stored(id)).scores).toEqual([0, 0, 0, 1, 0, 0, 0, 0, 0])
    const keys = [[0], [1, 3], [false, true], ['Medan', 'Denpasar', 'Pekanbaru'], [3, 2, 1, 0], [1, 0, 1, 0], ['tiga'], [['Radio'], ['Marconi']]], points = [1, 2, 2, 3, 4, 4, 1, 2]
    for (const [i, key] of keys.entries()) expect((await owner.send('PUT', `exams/${it.exam}/keys/${ids[i]}`, { key, points: points[i] })).status, String(i)).toBe(200)
    expect((await stored(id)).scores).toEqual([...points, 0])
  })
})

describe('results', () => {
  it('are for the exam\'s owner and admins (TC-02)', async () => {
    const it = await setup({ settings: FLAT, questions: TWO }), [single, essay] = await questionsOf(it.exam), budi = await hand(it, 'Budi', [1, 'x'])
    const other = staff(await accountSession(it.admin.cookie, 'guru', 'member'))
    for (const [method, path, body] of [['GET', ''], ['GET', '/results'], ['GET', `/results/${budi.id}`], ['GET', '/recap'], ['GET', `/essays/${essay}`], ['PUT', `/essays/${essay}`, { grades: [{ attempt: budi.id, points: 1 }] }], ['PUT', `/keys/${single}`, { key: [0], points: 1 }], ['POST', '/release', { on: true }], ['POST', '/sessions', {}]] as const)
      expect((await (method === 'GET' ? other.get(`exams/${it.exam}${path}`) : other.send(method, `exams/${it.exam}${path}`, body))).status, `${method} ${path}`).toBe(404)
    for (const path of [`sessions/${it.session.id}/watch`, `banks/${it.bank}`]) expect((await other.get(path)).status, path).toBe(404)
    // An attempt of another exam is not reached through one's own.
    const mine = ok(await db().ujianExamCreate(it.admin.id, { title: 'Lain', subject: '' })).id
    expect((await staff(it.admin.cookie).get(`exams/${mine}/results/${budi.id}`)).status).toBe(409)
  })

  it('list everybody\'s best, who never came, and what waits', async () => {
    const it = await setup({ settings: FLAT, questions: TWO }), owner = staff(it.admin.cookie), [, essay] = await questionsOf(it.exam)
    const group = ok(await db().ujianGroupSave(it.admin.id, { name: 'X 1' })).id, made = ok(await db().ujianParticipantCreate(it.admin.id, { number: '7', name: 'Sari', group_id: group }))
    const session = await makeSession(it.admin.id, it.exam, { name: 'Pagi', entry: 'registered', groups: [group] })
    const budi = await hand(it, 'Budi', [1, 'Daun']); await new Browser().begin(it.session.code, { name: 'Tono' })
    let page = await json<ResultsPage>(owner.get(`exams/${it.exam}/results`))
    expect(page).toMatchObject({ working: 1, absent: [], essays: [{ id: essay, n: 2, waiting: 1 }], rows: [{ id: budi.id, name: 'Budi', score: null, tries: 1, number: '' }] })
    await over(session.id)
    page = await json(owner.get(`exams/${it.exam}/results`))
    expect(page.absent).toEqual([{ name: 'Sari', number: '7', group: 'X 1', session: session.id }])
    expect(made.pin).toHaveLength(6)
    const review = await json<AttemptReview>(owner.get(`exams/${it.exam}/results/${budi.id}`))
    expect(review).toMatchObject({ session: 'Sesi 1', row: { name: 'Budi' }, items: [{ answer: 1, got: 1, explanation: 'KUNCI: Tokyo' }, { answer: 'Daun', got: null, content: { rubric: 'RUBRIK' } }] })
    expect(await json<Recap>(owner.get(`exams/${it.exam}/recap`))).toMatchObject({ rows: [{ id: budi.id }], questions: [{ type: 'single' }, { type: 'essay' }] })
    expect((await json<ExamPage>(owner.get(`exams/${it.exam}`))).waiting).toBe(1)
  })

  it('count the time worked without pauses, also ones after submitting', async () => {
    const it = await setup({ settings: FLAT, questions: ONE }), browser = new Browser(), id = await browser.begin(it.session.code)
    // Started 30 minutes ago, with a pause of 10 minutes since.
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_attempts SET started_at = ? WHERE id = ?', at(-30), id); storage.sql.exec('UPDATE ujian_sessions SET paused_seconds = 600 WHERE id = ?', it.session.id) })
    await browser.submit(id, 1, {})
    expect(Math.abs((await stored(id)).seconds - 1200)).toBeLessThan(5)
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET paused_seconds = 1200 WHERE id = ?', it.session.id) })
    expect(Math.abs((await json<ResultsPage>(staff(it.admin.cookie).get(`exams/${it.exam}/results`))).rows[0]!.seconds - 1200)).toBeLessThan(5)
  })
})

describe('release (TC-31)', () => {
  const settle = async (settings: Record<string, unknown>) => { const it = await setup({ settings: { ...FLAT, ...settings }, questions: TWO }); return { it, owner: staff(it.admin.cookie), budi: await hand(it, 'Budi', [1, 'Daun']) } }
  const shows = (result: Result | null) => !result ? 'none' : result.review ? 'answers' : 'score'

  it('by hand: hidden until the owner says so, and again when taken back', async () => {
    const { it, owner, budi } = await settle({ release: 'hand', shows: 'answers', pass: 75 }), release = (on: boolean) => owner.send('POST', `exams/${it.exam}/release`, { on })
    expect(await budi.result()).toBeNull()
    expect((await release(true)).status).toBe(200)
    const raw = await (await budi.browser.call(`attempts/${budi.id}`)).text()
    expect(raw).toContain('KUNCI: Tokyo')
    expect(raw).not.toContain('RUBRIK') // for whoever grades
    expect(raw).not.toContain('seed')
    expect(shows(await budi.result())).toBe('answers')
    await release(false)
    expect(await budi.result()).toBeNull()
    expect(await (await budi.browser.call(`attempts/${budi.id}`)).text()).not.toContain('KUNCI')
  })

  it('after submitting: answers wait for the other sessions', async () => {
    const { it, owner, budi } = await settle({ release: 'submit', shows: 'answers' })
    expect(shows(await budi.result())).toBe('answers') // their own session still runs
    const later = await makeSession(it.admin.id, it.exam, { name: 'Sesi 2', starts_at: at(60), ends_at: at(200) })
    expect(shows(await budi.result())).toBe('score')
    expect(await (await budi.browser.call(`attempts/${budi.id}`)).text()).not.toContain('KUNCI')
    expect((await owner.send('POST', `exams/${it.exam}/release`, { on: true })).status).toBe(409)
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_sessions SET starts_at = ?, ends_at = ? WHERE id = ?', at(-9), at(-1), later.id) })
    expect(shows(await budi.result())).toBe('answers')
  })

  it('after closing: waits for every session, and for whoever still works', async () => {
    const { it, budi } = await settle({ release: 'closed', shows: 'score' }), later = await makeSession(it.admin.id, it.exam, { name: 'Sesi 2' })
    const tono = new Browser(), working = await tono.begin(later.code, { name: 'Tono' })
    await over(it.session.id)
    expect(await budi.result()).toBeNull()
    await over(later.id)
    // A proctor gave more time: the session is over, the exam is not.
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_attempts SET extra_seconds = 3600 WHERE id = ?', working) })
    expect(await budi.result()).toBeNull()
    await tono.submit(working, 1, {})
    expect(shows(await budi.result())).toBe('score')
    // The open link leads back to what this browser handed in.
    expect(await json(budi.browser.call(`link/${it.session.code}`))).toMatchObject({ phase: 'done', results: [{ id: budi.id, name: 'Budi' }] })
    expect(await json(new Browser().call(`link/${it.session.code}`))).toMatchObject({ results: [] })
  })

  it('serves the pictures of explanations only with the answers', async () => {
    const it = await setup({ settings: { ...FLAT, release: 'hand', shows: 'answers' }, questions: ONE }), budi = await hand(it, 'Budi', [1])
    const file = 'gambarpembahasan', files = () => db().ujianAttemptFile(budi.id, caller, file)
    const caller = await inDb(({ storage }) => { storage.sql.exec("INSERT INTO ujian_files (id, key, kind, type, size, name, owner_id, created_at) VALUES (?, ?, 'image', 'image/png', 1, 'x', ?, ?)", file, file, it.admin.id, at(0)); storage.sql.exec('UPDATE ujian_exam_questions SET explanation = ? WHERE exam_id = ?', `![](file:${file})`, it.exam); return { login: null, device: storage.sql.exec<{ device_hash: string }>('SELECT device_hash FROM ujian_attempts').one().device_hash } })
    ok(await db().ujianRelease(it.admin.id, it.exam, false)) // reads the exam again
    expect(await files()).toMatchObject({ status: 404 })
    ok(await db().ujianRelease(it.admin.id, it.exam, true))
    expect(await files()).toMatchObject({ id: file })
  })

  it('ranks by score, then time, with ten names at most and no scores of others', async () => {
    const it = await setup({ settings: { ...FLAT, release: 'submit', ranking: true }, questions: ONE }), budi = await hand(it, 'Budi', [1]), dewi = await hand(it, 'Dewi', [1]), tono = await hand(it, 'Tono', [0])
    await inDb(({ storage }) => { storage.sql.exec('UPDATE ujian_attempts SET seconds = CASE id WHEN ? THEN 90 ELSE 60 END', budi.id) })
    ok(await db().ujianKeyCorrect(it.admin.id, it.exam, (await questionsOf(it.exam))[0]!, { key: [1], points: 1 })) // ranks again
    expect((await tono.result())!.ranking).toEqual({ place: 3, of: 3, final: false, top: [{ place: 1, name: 'Dewi' }, { place: 2, name: 'Budi' }, { place: 3, name: 'Tono' }] })
    expect((await dewi.result())!.ranking!.place).toBe(1)
    await over(it.session.id)
    expect((await budi.result())!.ranking!.final).toBe(true)
  })
})

describe('figures', () => {
  const row = (id: number, participant: number | null, score: number | null, seconds = 60) => ({ id, participant, score, seconds })
  it('picks the best try and shares places', () => {
    expect(bestOf([row(1, 1, 50), row(2, 1, 80), row(3, 1, null), row(4, null, 10), row(5, null, 10)]).map(({ id, tries }) => [id, tries])).toEqual([[2, 3], [4, 1], [5, 1]])
    expect(bestOf([row(1, 1, null), row(2, 1, null)])[0]!.id).toBe(2)
    expect(ranked([row(1, 1, 70), row(2, 2, 90), row(3, 3, 90), row(4, 4, 90, 30), row(5, 5, null)]).map(({ id, place }) => [id, place])).toEqual([[4, 1], [2, 2], [3, 2], [1, 4]])
  })
  it('adds up', () => {
    expect(figures([], null)).toBeNull()
    expect(figures([2, 4, 4, 4, 5, 5, 7, 9], 5)).toEqual({ count: 8, average: 5, highest: 9, lowest: 2, spread: 2, passed: 0.5 })
  })
  it('shows options where the participant saw them', () => {
    const question = { id: 3, passage_id: null, position: 1, type: 'single', body: 'x', explanation: '', points: 1, audio_id: null, audio_plays: 0, content: { options: ['a', 'b', 'c', 'd'].map((t, i) => ({ t, ...(i === 2 ? { ok: true } : {}) })) } } as const
    const seen = reviewQuestion(question as never, 'benih', true, 2, 1)
    expect(seen.answer).toBe(showAnswer(question as never, 'benih', true, 2))
    expect((seen.content as { options: unknown[] }).options[seen.answer as number]).toEqual({ t: 'c', ok: true })
  })
})
