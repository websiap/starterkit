import { describe, expect, it } from 'vitest'
import { accountSession } from '../../../tests/helpers'
import { Offline, Refused, outcome } from './app/exam/api'
import { merge, nextSave, retryIn, type Kept } from './app/exam/kept'
import type { Keyed } from './contract'
import { essayLimit } from './paper'
import { KINDS, defaultEntry, newExamSettings, wordsOf } from './kinds'
import { Browser, bootstrapAdmin, call, db, inDb, json, ok } from './testing'

const settingsOf = (id: number) => inDb(({ storage }) => JSON.parse(storage.sql.exec<{ settings: string }>('SELECT settings FROM ujian_exams WHERE id = ?', id).one().settings))

describe('first run (TC-01)', () => {
  it('saves the kind, and new exams and words follow it', async () => {
    const { cookie, user } = await bootstrapAdmin(), send = (body: unknown) => call('/api/ujian/setup', { method: 'POST', cookie, body })
    expect(await json(send({ kind: 'pabrik' }))).toEqual({ error: 'Pilih jenis lembaga.' })
    expect(await json(send({ kind: 'school', name: ' ' }))).toEqual({ error: 'Nama lembaga wajib diisi.' })
    expect(await json(send({ kind: 'school', name: 'SMA Harapan', city: 'Malang', timezone: 'WIB' }))).toEqual({ settings: { 'ujian.kind': 'school', 'site.title': 'SMA Harapan', 'ujian.city': 'Malang', 'ujian.timezone': 'WIB' } })
    expect(await json(call('/api/ujian/home', { cookie }))).toMatchObject({ ready: false })
    await send({ ready: true })
    expect(await json(call('/api/ujian/home', { cookie }))).toMatchObject({ ready: true, sessions: [] })
    expect(await (await call('/')).text()).toContain('SMA Harapan')

    const school = ok(await db().ujianExamCreate(user.id, { title: 'A' })).id
    await send({ kind: 'course' })
    const course = ok(await db().ujianExamCreate(user.id, { title: 'B' })).id
    expect(await settingsOf(school)).toEqual(newExamSettings('school')) // switching changes no stored exam
    expect(await settingsOf(course)).toMatchObject({ tries: 3, release: 'submit', shows: 'answers', ranking: true, lock: 0 })
    expect(await settingsOf(school)).toMatchObject({ tries: 1, release: 'hand', lock: 3, ranking: false })
    expect(wordsOf('course').group).toBe('Kelompok'); expect(wordsOf('general')).toEqual(KINDS.general.words); expect(wordsOf(undefined).participant).toBe('Siswa')
    expect([defaultEntry('school'), defaultEntry('course'), defaultEntry('general')]).toEqual(['registered', 'registered', 'open'])
  })
  it('is for admins only', async () => {
    const { cookie } = await bootstrapAdmin(), member = await accountSession(cookie)
    expect((await call('/api/ujian/setup', { method: 'POST', cookie: member, body: { kind: 'course' } })).status).toBe(403)
    expect((await call('/api/ujian/sample', { method: 'POST', cookie: member, body: {} })).status).toBe(403)
    expect((await call('/api/ujian/setup', { method: 'POST', body: { kind: 'course' } })).status).toBe(401)
  })
  it('makes a sample with every type that can be taken, and removes all of it', async () => {
    const { cookie } = await bootstrapAdmin()
    const made = await json<{ exam: number; code: string }>(call('/api/ujian/sample', { method: 'POST', cookie, body: {} }))
    expect((await call('/api/ujian/sample', { method: 'POST', cookie, body: {} })).status).toBe(409)
    const browser = new Browser(), id = await browser.begin(made.code), { paper } = await browser.read(id)
    expect(new Set(paper!.questions.map(question => question.type)).size).toBe(9)
    expect(paper!.passages).toHaveLength(1)
    expect(await json(call('/api/ujian/home', { cookie }))).toMatchObject({ sample: true, sessions: [{ code: made.code, phase: 'open', working: 1, submitted: 0 }] })
    expect((await call('/api/ujian/sample', { method: 'DELETE', cookie })).status).toBe(200)
    expect(await json(call('/api/ujian/home', { cookie }))).toMatchObject({ sample: false, sessions: [] })
    expect((await browser.call(`attempts/${id}`)).status).toBe(404)
    expect(await inDb(({ storage }) => ['banks', 'questions', 'passages', 'exams', 'exam_questions', 'exam_passages', 'exam_picks', 'sessions', 'attempts'].map(name => storage.sql.exec<{ n: number }>(`SELECT count(*) AS n FROM ujian_${name}`).one().n))).toEqual(Array(9).fill(0))
  })
})

describe('a participant is not staff (TC-05)', () => {
  it('opens no staff API and no staff page', async () => {
    const { user } = await bootstrapAdmin(), { pin } = ok(await db().ujianParticipantCreate(user.id, { number: '7', name: 'Ani' })), browser = new Browser()
    expect((await browser.login('7', pin)).status).toBe(200)
    for (const path of ['/api/ujian/home', '/api/admin/settings', '/api/admin/users']) expect((await call(path, { cookie: browser.cookie })).status).toBe(401)
    expect((await call('/api/ujian/banks', { method: 'POST', cookie: browser.cookie, body: { name: 'x' } })).status).toBe(401)
    for (const path of ['/app', '/admin', '/app/profile']) { const response = await call(path, { cookie: browser.cookie }); expect(response.status).toBe(302); expect(response.headers.get('location')).toMatch(/^\/login/) }
    for (const path of ['/', '/u/ABCDEFGHJK', '/kerjakan?id=1']) expect((await call(path)).status).toBe(200)
  })
})

describe('the copy on the device', () => {
  const kept = (revision: number, dirty: boolean, answer: string): Kept => ({ answers: { 1: answer }, flags: {}, plays: { a: 1 }, revision, dirty, at: 0 })
  const server = { answers: { 1: 'server' }, flags: {}, plays: { a: 2 }, revision: 5 }
  it('wins unless the server has a later revision', () => {
    expect(merge(server, null)).toMatchObject({ answers: { 1: 'server' }, revision: 5, dirty: false })
    expect(merge(server, kept(4, true, 'lama'))).toMatchObject({ answers: { 1: 'server' }, revision: 5, dirty: false })
    expect(merge(server, kept(5, true, 'baru'))).toMatchObject({ answers: { 1: 'baru' }, revision: 5, dirty: true, plays: { a: 2 } })
    expect(merge(server, kept(6, false, 'hilang di jalan'))).toMatchObject({ answers: { 1: 'hilang di jalan' }, dirty: true })
  })
  it('is sent at most once a minute', () => {
    expect(nextSave(100_000, 99_000)).toBe(159_000)
    expect(nextSave(200_000, 99_000)).toBe(203_000)
  })
})

describe('answers that are not ours', () => {
  it('leave the exam open; only our own JSON refuses', () => {
    expect(outcome('attempts/1', 200, { id: 1 })).toBe('ok')
    expect(outcome('attempts/1', 409, { error: 'Dikunci', code: 'locked' })).toMatchObject({ message: 'Dikunci', status: 409, code: 'locked' })
    expect(outcome('attempts/1', 409, { error: 'x' })).toBeInstanceOf(Refused)
    // A quota page (HTML, so no JSON), a login page of the school's network, Cloudflare's own JSON, a server error.
    for (const [status, answer] of [[429, null], [403, null], [200, null], [404, null], [403, { success: false, errors: [{ code: 1027 }] }], [503, { error: 'x' }], [429, { error: 'Too many' }]] as const) expect(outcome('attempts/1', status, answer), String(status)).toBeInstanceOf(Offline)
    expect(outcome('login', 429, { error: 'Terlalu banyak percobaan.' })).toBeInstanceOf(Refused)
  })
  it('are tried again ever more slowly', () => {
    expect([1, 2, 3, 4, 9].map(n => retryIn(n, 0))).toEqual([8000, 16000, 32000, 48000, 48000])
    expect(retryIn(1, 1)).toBe(12000)
  })
})

describe('the largest save', () => {
  const essay: Keyed = { type: 'essay', content: { rubric: '' } }, blank: Keyed = { type: 'blank', content: { blanks: Array(10).fill(['a']) } }
  const size = (questions: Keyed[]) => { const max = essayLimit(questions)!; return new TextEncoder().encode(JSON.stringify({ revision: 1, answers: Object.fromEntries(questions.map((question, i) => [100000 + i, question.type === 'essay' ? '世'.repeat(max) : Object.fromEntries(question.type === 'blank' ? question.content.blanks.map((_, n) => [n + 1, '世'.repeat(200)]) : [])])), flags: {}, plays: {} })).length }
  it('fits what the API takes', () => {
    expect(essayLimit([essay])).toBe(20_000)
    for (const questions of [Array(8).fill(essay), Array(60).fill(essay), [...Array(40).fill(blank), ...Array(20).fill(essay)]] as Keyed[][]) expect(size(questions)).toBeLessThan(512 * 1024 - 5000)
    expect(essayLimit(Array(100).fill(blank))).toBeNull()
  })
})
