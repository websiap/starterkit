// Helpers for this plugin's tests: every question type once, an exam, a session, and somebody who takes it.
import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { database } from '@/server/db'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import type { AttemptPage } from './contract'
import type { ExamSettings } from './kinds'

export const db = () => database(env)
export const inDb = <T>(run: (state: DurableObjectState) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state))
export const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString()
/** Fails loudly when a method answered with an error. */
export function ok<T>(value: T): Exclude<T, { error: string }> {
  if (value && typeof value === 'object' && 'error' in value) throw new Error(String(value.error))
  return value as Exclude<T, { error: string }>
}
export async function json<T = Record<string, unknown>>(response: Response | Promise<Response>): Promise<T> { return (await response).json<T>() }

/** One question of every type. Every key and explanation holds KUNCI, so a leak is easy to find. */
export const SAMPLE = [
  { type: 'single', body: 'Ibu kota Jepang?', explanation: 'KUNCI: Tokyo', points: 1, content: { options: [{ t: 'Kyoto' }, { t: 'Tokyo', ok: true }, { t: 'Osaka' }, { t: 'Nara' }] } },
  { type: 'multiple', body: 'Bilangan prima?', explanation: 'KUNCI', points: 2, content: { options: [{ t: '2', ok: true }, { t: '4' }, { t: '5', ok: true }, { t: '9' }] } },
  { type: 'truefalse', body: 'Tandai.', explanation: 'KUNCI', points: 2, content: { rows: [{ t: 'Air mendidih pada 100 °C', ok: true }, { t: 'Es lebih berat dari air', ok: false }] } },
  { type: 'match', body: 'Pasangkan.', explanation: 'KUNCI', points: 3, content: { pairs: [{ l: 'Bali', r: 'Denpasar' }, { l: 'Aceh', r: 'Banda Aceh' }, { l: 'Riau', r: 'Pekanbaru' }], extra: ['Medan'] } },
  { type: 'order', body: 'Urutkan.', explanation: 'KUNCI', points: 4, content: { items: ['Telur', 'Larva', 'Pupa', 'Imago'] } },
  { type: 'category', body: 'Kelompokkan.', explanation: 'KUNCI', points: 4, content: { groups: ['Mamalia', 'Burung'], items: [{ t: 'Paus', g: 0 }, { t: 'Elang', g: 1 }, { t: 'Kucing', g: 0 }, { t: 'Pinguin', g: 1 }] } },
  { type: 'short', body: '7 : 2 = …', explanation: 'KUNCI', points: 1, content: { answers: ['KUNCI', '3,5'] } },
  { type: 'blank', body: '[[1]] ditemukan oleh [[2]].', explanation: 'KUNCI', points: 2, content: { blanks: [['KUNCI', 'Telepon'], ['KUNCI', 'Bell']] } },
  { type: 'essay', body: 'Jelaskan fotosintesis.', explanation: 'KUNCI', points: 5, content: { rubric: 'KUNCI: cahaya, klorofil' } },
] as const

export type Setup = { admin: { cookie: string; id: number }; bank: number; questions: number[]; exam: number; session: { id: number; code: string; token: string | null } }
type Options = { settings?: Partial<ExamSettings>; session?: Record<string, unknown>; questions?: readonly Record<string, unknown>[] }
export async function setup({ settings = {}, session = {}, questions = SAMPLE }: Options = {}): Promise<Setup> {
  const { cookie, user } = await bootstrapAdmin(), id = user.id
  const bank = ok(await db().ujianBankCreate(id, { name: 'Bank', subject: 'IPA' })).id, made: number[] = []
  for (const question of questions) made.push(ok(await db().ujianQuestionSave(id, bank, question as Record<string, unknown>)).id)
  const exam = await makeExam(id, made, settings)
  return { admin: { cookie, id }, bank, questions: made, exam, session: await makeSession(id, exam, session) }
}
export async function makeExam(userId: number, questions: number[], settings: Partial<ExamSettings> = {}): Promise<number> {
  const { id } = ok(await db().ujianExamCreate(userId, { title: 'Ujian IPA', subject: 'IPA' }))
  ok(await db().ujianExamUpdate(userId, id, { settings }))
  ok(await db().ujianExamAdd(userId, id, questions))
  ok(await db().ujianExamPublish(userId, id))
  return id
}
export const makeSession = async (userId: number, exam: number, input: Record<string, unknown> = {}) =>
  ok(await db().ujianSessionCreate(userId, exam, { name: 'Sesi 1', entry: 'open', ask_group: false, starts_at: at(-5), ends_at: at(180), ...input }))

/** A participant's browser: keeps its cookies. */
export class Browser {
  cookies = new Map<string, string>()
  get cookie() { return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
  async call(path: string, method = 'GET', body?: unknown): Promise<Response> {
    const response = await call(`/api/ujian/p/${path}`, { method, body, cookie: this.cookie })
    for (const line of response.headers.getSetCookie()) { const [name, value] = line.split(';')[0]!.split('=') as [string, string]; if (value) this.cookies.set(name, value); else this.cookies.delete(name) }
    return response
  }
  login(number: string, pin: string) { return this.call('login', 'POST', { number, pin }) }
  start(code: string, body: Record<string, unknown> = { name: 'Budi' }) { return this.call(`link/${code}/start`, 'POST', body) }
  async begin(code: string, body?: Record<string, unknown>): Promise<number> {
    const response = await this.start(code, body), result = await response.json<{ id: number; error?: string }>()
    if (!response.ok) throw new Error(result.error)
    return result.id
  }
  async read(id: number) { return json<AttemptPage>(this.call(`attempts/${id}`)) }
  save(id: number, revision: number, answers: Record<string, unknown>, more: Record<string, unknown> = {}) { return this.call(`attempts/${id}`, 'PUT', { revision, answers, flags: {}, plays: {}, ...more }) }
  submit(id: number, revision: number, answers: Record<string, unknown>) { return this.call(`attempts/${id}/submit`, 'POST', { revision, answers, flags: {}, plays: {} }) }
}
export { bootstrapAdmin, call, cookieOf }
