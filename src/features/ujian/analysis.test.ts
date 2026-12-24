// Item analysis (SPEC 12).
import { describe, expect, it } from 'vitest'
import { accountSession } from '../../../tests/helpers'
import { analyse, easeLabel, gapLabel } from './analysis'
import type { Analysis, ExamQuestion } from './contract'
import { Browser, call, db, json, makeSession, ok, setup } from './testing'

const single = (id: number, points = 1) => ({ id, type: 'single', body: `Soal ${id}`, points, content: { options: [{ t: 'a', ok: true }, { t: 'b' }, { t: 'c' }] } }) as unknown as ExamQuestion
const essay = (id: number, points = 5) => ({ id, type: 'essay', body: `Soal ${id}`, points, content: { rubric: '' } }) as unknown as ExamQuestion
/** Somebody per place, best first: `right(place)` gives the points per question. */
const tries = (n: number, right: (place: number) => (number | null)[], chosen: (place: number) => number = () => 0) => Array.from({ length: n }, (_, place) => {
  const got = right(place)
  return { id: place + 1, score: got.includes(null) ? null : 100 - place, scores: Object.fromEntries(got.map((points, i) => [i + 1, points])), answers: { 1: chosen(place) } }
})

describe('figures (TC-32)', () => {
  // 30 tries, so the best and the worst 27% are 8 each. 1: the best 18 are right. 2: only the worst 6. 3: two people. 4: half of 2 points for all.
  const questions = [single(1), single(2), single(3), single(4, 2)], got = (place: number) => [Number(place < 18), Number(place >= 24), Number(place < 2), 1]
  it('gives known values for 30 tries', () => {
    const { count, items } = analyse(questions, tries(30, got, place => place < 18 ? 0 : place === 18 ? 2 : 1))
    expect(count).toBe(30)
    expect(items.map(({ ease, gap, check }) => [ease, gap, check])).toEqual([[0.6, 1, null], [0.2, -0.75, 'gap'], [0.07, 0.25, 'hard'], [0.5, 0, 'hard']])
    expect(items[0]!.options).toEqual([{ t: 'a', ok: true, chosen: 18, idle: false }, { t: 'b', ok: false, chosen: 11, idle: false }, { t: 'c', ok: false, chosen: 1, idle: true }])
    expect(items.map(item => item.empty)).toEqual([0, 30, 30, 30])
  })
  it('says nothing about gaps and options for 29', () => {
    const { items } = analyse(questions, tries(29, got))
    expect(items.map(item => item.gap)).toEqual([null, null, null, null])
    expect(items.flatMap(item => item.options!.filter(option => option.idle))).toEqual([])
    expect(items[0]!.ease).toBe(0.62)
  })
  it('leaves out ungraded essays, and does not call an essay hard because nobody has full points', () => {
    const items = analyse([single(1), essay(2)], tries(40, place => [1, place < 20 ? null : 3])).items
    expect(items.map(({ count, scored, ease, gap, check }) => [count, scored, ease, gap, check])).toEqual([[40, 20, 1, null, null], [20, 20, 0.6, null, null]])
    expect(analyse([essay(1)], tries(3, () => [null])).items[0]).toMatchObject({ count: 0, ease: null, gap: null, check: null })
  })
  it('names the borders as the SPEC does', () => {
    expect([0.29, 0.3, 0.7, 0.71].map(easeLabel)).toEqual(['Sulit', 'Sedang', 'Sedang', 'Mudah'])
    expect([0.4, 0.39, 0.3, 0.2, 0.19, 0, -0.01].map(gapLabel)).toEqual(['Sangat baik', 'Baik', 'Baik', 'Cukup', 'Kurang', 'Kurang', 'Periksa kunci jawaban'])
  })
})

it('counts first tries only, for those who may see the exam', async () => {
  const it = await setup({ settings: { mixQuestions: false, mixOptions: false, tries: 2 }, questions: [{ type: 'single', body: 'x', explanation: '', points: 1, content: { options: [{ t: 'a', ok: true }, { t: 'b' }] } }] })
  const made = ok(await db().ujianParticipantCreate(it.admin.id, { number: '1', name: 'Budi' })), session = await makeSession(it.admin.id, it.exam, { entry: 'registered', participants: [made.id] }), browser = new Browser()
  await browser.login('1', made.pin)
  for (const answer of [1, 0]) { const id = await browser.begin(session.code), { paper } = await browser.read(id); await browser.submit(id, 1, { [paper!.questions[0]!.id]: answer }) }
  const get = (cookie: string) => call(`/api/ujian/exams/${it.exam}/analysis`, { cookie }), found = await json<Analysis>(get(it.admin.cookie))
  expect(found).toMatchObject({ count: 1, items: [{ n: 1, ease: 0, gap: null, options: [{ chosen: 0 }, { chosen: 1 }] }] })
  expect((await get(await accountSession(it.admin.cookie, 'guru', 'member'))).status).toBe(404)
})
