import { describe, expect, it } from 'vitest'
import { deadlineOf, isFinal, phaseOf } from './clock'
import type { ExamQuestion, Keyed } from './contract'
import { pointsOf, same, totalScore } from './grade'
import { orderQuestions, readAnswer, showAnswer, showQuestion } from './paper'
import { checkQuestion, checkTags } from './question'
import { SAMPLE } from './testing'

const T0 = Date.parse('2026-01-05T01:00:00Z'), MIN = 60_000
const session = (more = {}) => ({ starts_at: new Date(T0).toISOString(), ends_at: new Date(T0 + 120 * MIN).toISOString(), paused_at: null as string | null, paused_seconds: 0, closed_at: null as string | null, ...more })
const attempt = (more = {}) => ({ started_at: new Date(T0).toISOString(), paused_before: 0, extra_seconds: 0, ...more })
const question = (index: number, more = {}) => ({ id: index + 1, passage_id: null, position: index + 1, audio_id: null, audio_plays: 0, ...structuredClone(SAMPLE[index]), ...more }) as unknown as ExamQuestion

describe('question content (TC-08)', () => {
  const check = (type: string, content: unknown, body = 'Soal') => { const result = checkQuestion({ type, body, content }); return 'error' in result ? result.error : 'ok' }
  it('refuses each type with its message', () => {
    expect(check('single', { options: [{ t: 'A', ok: true }] })).toBe('Isi paling sedikit dua pilihan.')
    expect(check('single', { options: [{ t: 'A' }, { t: 'B' }] })).toBe('Pilih satu jawaban benar.')
    expect(check('single', { options: [{ t: 'A', ok: true }, { t: 'B', ok: true }] })).toBe('Pilih satu jawaban benar.')
    expect(check('multiple', { options: [{ t: 'A' }, { t: 'B' }] })).toBe('Pilih paling sedikit satu jawaban benar.')
    expect(check('truefalse', { rows: [] })).toBe('Isi paling sedikit satu pernyataan.')
    expect(check('match', { pairs: [{ l: 'A', r: '1' }] })).toBe('Isi paling sedikit dua pasangan.')
    expect(check('match', { pairs: [{ l: 'A', r: '1' }, { l: 'B', r: '' }] })).toBe('Setiap pasangan harus diisi kiri dan kanan.')
    expect(check('order', { items: ['A'] })).toBe('Isi paling sedikit dua item.')
    expect(check('category', { groups: ['X', 'Y'], items: [{ t: 'A', g: 0 }, { t: 'B' }] })).toBe('Setiap item harus masuk satu kelompok.')
    expect(check('short', { answers: [' '] })).toBe('Isi paling sedikit satu jawaban yang diterima.')
    expect(check('blank', { blanks: [] })).toBe('Isi paling sedikit satu bagian kosong.')
    expect(check('blank', { blanks: [['a'], ['b']] }, '[[1]] dan [[3]]')).toBe('Nomor bagian kosong harus urut dan tidak berulang.')
    expect(check('blank', { blanks: [['a']] }, '[[1]] dan [[2]]')).toBe('Isi jawaban untuk setiap bagian kosong.')
    expect(check('essay', { rubric: 'x'.repeat(5001) })).toBe('Teks terlalu panjang (maksimal 5.000 karakter).')
    expect(check('single', {}, '')).toBe('Pertanyaan wajib diisi.')
    expect(check('matrix', {})).toBe('Pilih tipe soal.')
  })
  it('accepts every type of the sample', () => { for (const sample of SAMPLE) expect(checkQuestion(sample)).toMatchObject({ type: sample.type, content: sample.content }) })
  it('cleans tags and refuses too many or too long ones', () => {
    expect(checkTags([' #Aljabar ', 'aljabar', 'Kelas  9'])).toEqual(['aljabar', 'kelas 9'])
    expect(checkTags(['a', 'b', 'c', 'd', 'e', 'f'])).toMatchObject({ error: 'Paling banyak 5 tag untuk satu soal.' })
    expect(checkTags(['x'.repeat(31)])).toMatchObject({ error: 'Tag paling panjang 30 karakter.' })
  })
})

describe('points (TC-29)', () => {
  const points = (index: number, answer: unknown, partial = true) => pointsOf(question(index) as Keyed & { points: number }, answer as never, partial)
  it.each([
    ['single right', 0, 1, 1, 1], ['single wrong', 0, 0, 0, 0],
    ['multiple exact', 1, [0, 2], 2, 2], ['multiple one of two', 1, [0], 1, 0], ['multiple one right one wrong', 1, [0, 1], 0, 0], ['multiple all ticked', 1, [0, 1, 2, 3], 0, 0],
    ['truefalse half', 2, { 0: true, 1: true }, 1, 0], ['truefalse all', 2, { 0: true, 1: false }, 2, 2],
    ['match two of three', 3, { 0: 'Denpasar', 1: 'Banda Aceh', 2: 'Medan' }, 2, 0],
    ['order two in place', 4, [0, 1, 3, 2], 2, 0], ['order exact', 4, [0, 1, 2, 3], 4, 4],
    ['category three of four', 5, { 0: 0, 1: 1, 2: 0, 3: 0 }, 3, 0],
    ['short with a dot', 6, '3.5', 1, 1], ['short with spaces', 6, '  3,50 ', 1, 1], ['short wrong', 6, '35', 0, 0],
    ['blank one of two', 7, { 1: ' telepon ', 2: 'Edison' }, 1, 0],
    ['essay waits', 8, 'Tumbuhan…', null, null], ['empty essay', 8, undefined, 0, 0], ['nothing', 1, undefined, 0, 0],
  ])('%s', (_, index, answer, partial, whole) => {
    expect(points(index as number, answer)).toBe(partial)
    expect(points(index as number, answer, false)).toBe(whole)
  })
  it('rounds to two decimals and compares numbers as numbers', () => {
    expect(pointsOf(question(3, { points: 1 }) as Keyed & { points: number }, { 0: 'Denpasar' }, true)).toBe(0.33)
    expect(same('3,5', '3.5')).toBe(true); expect(same('1.000', '1000')).toBe(false); expect(same('Tokyo  Jepang', 'tokyo jepang')).toBe(true)
  })
  it('gives no total while an essay waits', () => {
    const list = [{ id: 1, points: 1 }, { id: 2, points: 3 }]
    expect(totalScore(list, { 1: 1, 2: null })).toBeNull()
    expect(totalScore(list, { 1: 1, 2: 1.5 })).toBe(62.5)
  })
  it('keeps the meaning of answers when the right order was corrected', () => {
    const corrected = question(4, { content: { items: ['Telur', 'Larva', 'Pupa', 'Imago'], right: [1, 0, 2, 3] } }) as Keyed & { points: number }
    expect(pointsOf(corrected, [1, 0, 2, 3], false)).toBe(4)
    expect(pointsOf(corrected, [0, 1, 2, 3], true)).toBe(2)
  })
})

describe('one paper (TC-18, TC-19, TC-41)', () => {
  const list = Array.from({ length: 20 }, (_, i) => question(0, { id: i + 1, passage_id: [4, 9, 13].includes(i) ? 7 : null, audio_id: [6, 13, 17].includes(i) ? 'clip' : null }))
  it('is stable for a seed and differs between seeds', () => {
    const ids = (seed: string) => orderQuestions(list, seed, true).map(item => item.id).join()
    expect(ids('a')).toBe(ids('a'))
    expect(new Set(['a', 'b', 'c', 'd'].map(ids)).size).toBe(4)
    expect(orderQuestions(list, 'a', false).map(item => item.id)).toEqual(list.map(item => item.id))
    expect(ids('a').split(',').map(Number).sort((a, b) => a - b)).toEqual(list.map(item => item.id))
  })
  it('keeps questions with the same passage or clip together, in their own order', () => {
    for (let n = 0; n < 40; n++) { // passage 7 and the clip meet in question 14, so all five are one block
      const ids = orderQuestions(list, `seed${n}`, true).map(item => item.id), from = ids.indexOf(5)
      expect(ids.slice(from, from + 5)).toEqual([5, 7, 10, 14, 18])
    }
  })
  it('sends no key, and does not always send an ordering question in its right order', () => {
    for (const [index, sample] of SAMPLE.entries()) {
      const shown = showQuestion(question(index), 'seed', false)
      expect(JSON.stringify(shown)).not.toMatch(/KUNCI|"ok"|"g"|"pairs"|"answers"|"rubric"|explanation|content/)
      expect(shown.body).toBe(sample.body)
    }
    const orders = new Set(Array.from({ length: 30 }, (_, n) => (showQuestion(question(4), `s${n}`, false) as { items: string[] }).items.join()))
    expect(orders.size).toBeGreaterThan(10)
  })
  it('turns an answer into the question\'s own places and back', () => {
    const answers = [2, [0, 3], { 0: true, 1: false }, { 0: 'Medan', 2: 'Denpasar' }, [3, 1, 0, 2], { 0: 1, 3: 0 }, 'x', { 1: 'a', 2: 'b' }, 'teks']
    for (const [index, shown] of answers.entries()) for (const seed of ['a', 'b', 'c']) {
      const stored = readAnswer(question(index), seed, true, shown)
      expect(showAnswer(question(index), seed, true, stored!)).toEqual(shown)
    }
    const items = (showQuestion(question(4), 'a', true) as { items: string[] }).items
    const right = ['Telur', 'Larva', 'Pupa', 'Imago'].map(item => items.indexOf(item))
    expect(readAnswer(question(4), 'a', true, right)).toEqual([0, 1, 2, 3])
  })
  it('drops what is not an answer', () => {
    expect(readAnswer(question(0), 'a', true, 9)).toBeUndefined()
    expect(readAnswer(question(0), 'a', true, '1')).toBeUndefined()
    expect(readAnswer(question(1), 'a', true, [])).toBeUndefined()
    expect(readAnswer(question(4), 'a', true, [0, 0, 1, 2])).toBeUndefined()
    expect(readAnswer(question(3), 'a', true, { 0: 'Jakarta', __proto__: 'x' })).toBeUndefined()
    expect(readAnswer(question(8), 'a', true, '   ')).toBeUndefined()
  })
})

describe('the clock (TC-20)', () => {
  const left = (s: ReturnType<typeof session>, a: ReturnType<typeof attempt>, now: number) => (deadlineOf(s, a, 90, now) - now) / MIN
  it('gives the duration, and less to somebody who starts late', () => {
    expect(left(session(), attempt(), T0)).toBe(90)
    expect(left(session(), attempt({ started_at: new Date(T0 + 60 * MIN).toISOString() }), T0 + 60 * MIN)).toBe(60)
  })
  it('adds extra time, also past the end of the session', () => {
    expect(left(session(), attempt({ started_at: new Date(T0 + 60 * MIN).toISOString(), extra_seconds: 600 }), T0 + 60 * MIN)).toBe(70)
  })
  it('stands still during a pause and gives the time back after it', () => {
    const paused = session({ paused_at: new Date(T0 + 10 * MIN).toISOString() })
    expect(left(paused, attempt(), T0 + 10 * MIN)).toBe(80)
    expect(left(paused, attempt(), T0 + 45 * MIN)).toBe(80)
    expect(left(session({ paused_seconds: 35 * 60 }), attempt(), T0 + 45 * MIN)).toBe(80)
  })
  it('does not give back a pause from before the start, but moves the session\'s end', () => {
    const late = attempt({ started_at: new Date(T0 + 60 * MIN).toISOString(), paused_before: 20 * 60 })
    expect(left(session({ paused_seconds: 20 * 60 }), late, T0 + 60 * MIN)).toBe(80) // the end moved from 120 to 140
    const early = attempt({ started_at: new Date(T0 + 30 * MIN).toISOString(), paused_before: 20 * 60 })
    expect(left(session({ paused_seconds: 20 * 60 }), early, T0 + 30 * MIN)).toBe(90)
  })
  it('knows the phase and the 30 seconds of grace', () => {
    expect(phaseOf(session(), T0 - 1)).toBe('coming'); expect(phaseOf(session(), T0)).toBe('open'); expect(phaseOf(session(), T0 + 120 * MIN)).toBe('done')
    expect(phaseOf(session({ paused_seconds: 60 }), T0 + 120 * MIN)).toBe('open')
    expect(isFinal(T0, T0 + 30_000)).toBe(false); expect(isFinal(T0, T0 + 30_001)).toBe(true)
  })
})
