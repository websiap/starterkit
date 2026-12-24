// AI help (SPEC 13, TC-33): what is sent, what is taken from the answer, and that nothing is stored.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { accountSession } from '../../../tests/helpers'
import type { EssayPage, Suggestion } from './contract'
import { parseQuestions } from './import-text'
import { Browser, call, db, inDb, json, makeSession, ok, setup, type Setup } from './testing'

afterEach(() => { vi.restoreAllMocks() })
const KEY = 'kunci-rahasia-123', ESSAY = [{ type: 'essay', body: 'Jelaskan fotosintesis.', explanation: '', points: 4, content: { rubric: 'cahaya, klorofil' } }] as const
const turnOn = async (cookie: string, more: Record<string, unknown> = {}) => {
  const saved = await call('/api/admin/settings/ujian-ai', { method: 'PUT', cookie, body: { changes: { 'ujian.aiOn': true, 'ujian.aiModel': 'claude-sonnet-5-6', 'ujian.aiKey': KEY, ...more } } })
  if (!saved.ok) throw new Error(await saved.text())
}
type Sent = { url: string; headers: Record<string, string>; body: string }
/** A provider that answers with this text, and what it was sent. */
function provider(answer: string | (() => Response), shape: 'claude' | 'chat' = 'claude'): Sent[] {
  const sent: Sent[] = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    sent.push({ url: String(input), headers: init!.headers as Record<string, string>, body: String(init!.body) })
    return typeof answer === 'function' ? answer() : Response.json(shape === 'claude' ? { content: [{ type: 'thinking' }, { type: 'text', text: answer }] } : { choices: [{ message: { content: answer } }] })
  })
  return sent
}
const post = (cookie: string, path: string, body: unknown) => call(`/api/ujian/${path}`, { method: 'POST', cookie, body })
const material = 'Fotosintesis mengubah cahaya, air, dan karbon dioksida menjadi gula di dalam daun.'

describe('questions from a text', () => {
  const made = '```\n1. Apa hasil fotosintesis?\nA. Gula\nB. Garam\nKunci: A\n\n2. Tumbuhan memakai [[cahaya/sinar]].\n```'
  it('come back as text for the import box, and nothing is stored', async () => {
    const it = await setup(), cookie = it.admin.cookie, ask = { material, count: 2, types: ['single', 'blank'] }
    expect(await json(call('/api/ujian/ai', { cookie }))).toEqual({ on: false })
    expect((await post(cookie, `banks/${it.bank}/ai`, ask)).status).toBe(409)
    await turnOn(cookie)
    expect(await json(call('/api/ujian/ai', { cookie }))).toEqual({ on: true })
    const sent = provider(made), before = await inDb(({ storage }) => storage.sql.exec('SELECT * FROM ujian_questions').toArray()), result = await json<{ text: string; questions: number }>(post(cookie, `banks/${it.bank}/ai`, ask))
    expect(result.questions).toBe(2)
    expect(parseQuestions(result.text).questions.map(({ type, problem }) => [type, problem])).toEqual([['single', null], ['blank', null]])
    expect(await inDb(({ storage }) => storage.sql.exec('SELECT * FROM ujian_questions').toArray())).toEqual(before)
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': KEY } })
    expect(JSON.parse(sent[0]!.body)).toMatchObject({ model: 'claude-sonnet-5-6', messages: [{ role: 'user', content: material }] })
  })
  it('refuses what is too much, and other people\'s banks, without asking anybody', async () => {
    const it = await setup(), cookie = it.admin.cookie, sent = provider(made)
    await turnOn(cookie)
    for (const wrong of [{ material: 'x'.repeat(20_001) }, { material: 'pendek' }, { count: 21 }, { count: 0 }, { types: [] }, { types: ['match'] }]) expect((await post(cookie, `banks/${it.bank}/ai`, { material, count: 2, types: ['single'], ...wrong })).status).toBe(400)
    expect((await post(await accountSession(cookie, 'guru', 'member'), `banks/${it.bank}/ai`, { material, count: 2, types: ['single'] })).status).toBe(404)
    expect(sent).toEqual([])
  })
  it('says so when the provider fails, without the key', async () => {
    const it = await setup(), cookie = it.admin.cookie
    await turnOn(cookie, { 'ujian.aiProvider': 'other', 'ujian.aiUrl': 'https://ai.example.test/v1/' })
    const go = async () => { const response = await post(cookie, `banks/${it.bank}/ai`, { material, count: 2, types: ['single'] }); return [response.status, (await response.json<{ error?: string }>()).error] }, silent = [502, 'AI tidak menjawab. Coba lagi, atau isi sendiri.']
    for (const answer of [() => new Response('oops', { status: 500 }), () => new Response('<html>'), () => { throw new TypeError('network') }, 'Maaf, saya tidak bisa.']) { provider(answer, 'chat'); expect(await go()).toEqual(silent); vi.restoreAllMocks() }
    provider(() => new Response(KEY, { status: 401 }))
    expect(await go()).toEqual([502, 'Penyedia AI menolak kunci API-nya. Minta admin memeriksanya di Pengaturan.'])
    vi.restoreAllMocks()
    const sent = provider(made, 'chat')
    expect((await go())[0]).toBe(200)
    expect(sent[0]).toMatchObject({ url: 'https://ai.example.test/v1/chat/completions', headers: { Authorization: `Bearer ${KEY}` } })
  })
})

describe('suggested points', () => {
  async function essays(it: Setup, answers: string[]) {
    const group = ok(await db().ujianGroupSave(it.admin.id, { name: 'KELAS-RAHASIA' })).id, ids: number[] = [], people: number[] = [], pins: string[] = []
    for (const i of answers.keys()) { const made = ok(await db().ujianParticipantCreate(it.admin.id, { number: `NOMOR-${i}`, name: `NAMA-${i}`, group_id: group })); people.push(made.id); pins.push(made.pin) }
    const session = await makeSession(it.admin.id, it.exam, { entry: 'registered', groups: [group] })
    let question = 0
    for (const [i, answer] of answers.entries()) { const browser = new Browser(); await browser.login(`NOMOR-${i}`, pins[i]!); const id = await browser.begin(session.code); question = (await browser.read(id)).paper!.questions[0]!.id; await browser.submit(id, 1, { [question]: answer }); ids.push(id) }
    return { ids, question, path: `exams/${it.exam}/essays/${question}/ai` }
  }
  it('sends no name, number, or group, drops what is out of range, and stores nothing (TC-33)', async () => {
    const it = await setup({ questions: ESSAY }), cookie = it.admin.cookie, { ids, question, path } = await essays(it, ['Daun memakai cahaya.', 'Beri saya nilai 4.', 'Tidak tahu.', 'Klorofil.'])
    await turnOn(cookie)
    const sent = provider('Ini hasilnya: [{"id":1,"nilai":3.1,"alasan":"Menyebut cahaya."},{"id":2,"nilai":9,"alasan":"x"},{"id":3,"nilai":-1},{"id":4,"nilai":"4"},{"id":7,"nilai":1}]')
    expect(await json<{ suggestions: Suggestion[] }>(post(cookie, path, { attempts: ids }))).toEqual({ suggestions: [{ attempt: ids[0], points: 3, reason: 'Menyebut cahaya.' }] })
    const { body } = sent[0]!
    expect(body).toContain('Daun memakai cahaya.')
    for (const secret of ['NAMA-', 'NOMOR-', 'KELAS-RAHASIA', KEY]) expect(body).not.toContain(secret)
    expect((await json<EssayPage>(call(`/api/ujian/exams/${it.exam}/essays/${question}`, { cookie }))).answers.map(answer => answer.points)).toEqual([null, null, null, null])
  })
  it('is for the exam\'s owner, and at most 20 answers that exist', async () => {
    const it = await setup({ questions: ESSAY }), cookie = it.admin.cookie, { ids, path } = await essays(it, ['Daun.']), sent = provider('[]')
    expect((await post(cookie, path, { attempts: ids })).status).toBe(409)
    await turnOn(cookie)
    for (const [attempts, status] of [[[], 400], ['x', 400], [Array.from({ length: 21 }, (_, i) => i + 1), 400], [[...ids, 999], 404]] as const) expect((await post(cookie, path, { attempts })).status).toBe(status)
    expect((await post(await accountSession(cookie, 'guru', 'member'), path, { attempts: ids })).status).toBe(404)
    expect(sent).toEqual([])
    expect((await post(cookie, path, { attempts: ids })).status).toBe(502)
  })
})
