// For the plugin's tests: the tRPC client the Karakeep app uses (batches, superjson, Bearer), sent to the Worker under
// test without an Origin or a cookie, as a phone does.
import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client'
import superjson from 'superjson'
import { afterEach, beforeEach, vi } from 'vitest'
import { database } from '@/server/db'
import { ORIGIN, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { UploadedFile } from './contract'
import type { AppRouter } from './router'

/** What the internet answers in this test: a response, or an error to throw. Anything not listed is a 404. */
export type Web = Record<string, () => Response | Promise<Response>>
let web: Web = {}
/** The addresses this server asked for, in order. */
export const requested: string[] = []
export const serve = (pages: Web) => { web = pages }

// Every test that imports this file: no request leaves the machine, and background work runs only when a test says so
// (`runJobs`), not whenever the alarm rings.
let ring: () => void = () => {}
/** Lets the alarm ring by itself in this test. */
export const letAlarmRing = () => ring()
beforeEach(async () => {
  await runInDurableObject(main(), (_, { storage }) => {
    const spy = vi.spyOn(Object.getPrototypeOf(storage) as DurableObjectStorage, 'setAlarm').mockResolvedValue(undefined)
    ring = () => spy.mockRestore()
  })
  web = {}
  requested.length = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const url = input instanceof Request ? input.url : String(input)
    requested.push(url)
    return web[url]?.() ?? new Response('Not found', { status: 404 })
  })
})
afterEach(async () => {
  vi.restoreAllMocks()
  const { objects } = await env.FILES.list()
  if (objects.length) await env.FILES.delete(objects.map(object => object.key))
})

export const main = () => env.DB.get(env.DB.idFromName('main'))
export const inDb = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(main(), (_, { storage }) => run(storage.sql))
export const jobList = () => inDb(sql => sql.exec<{ kind: string; ref: string; run_at: number; attempts: number }>('SELECT * FROM kp_jobs ORDER BY kind, ref').toArray())
/** Runs the alarm once, with every job due unless `onlyDue`. */
export const runJobs = ({ onlyDue = false } = {}) => runInDurableObject(main(), async (instance, { storage }) => {
  if (!onlyDue) storage.sql.exec('UPDATE kp_jobs SET run_at = 0')
  await (instance as unknown as { alarm: () => Promise<void> }).alarm()
})
export const fileKeys = async () => (await env.FILES.list()).objects.map(object => object.key).sort()

// A model and an index in memory. The meaning of a text is its words, with a few that mean the same.
const SAME: Record<string, string> = { coffee: 'kopi', printer: 'pencetak', cetak: 'pencetak' }
const wordsOf = (text: string) => text.toLowerCase().replace(/^title: |^task: [^|]*\| query: |\| text: /g, '').match(/[a-z0-9]+/g) ?? []
function meaning(text: string) {
  const values = Array.from({ length: 256 }, () => 0)
  for (const word of wordsOf(text)) values[[...(SAME[word] ?? word)].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 251, 7)]! += 1
  const norm = Math.hypot(...values) || 1
  return values.map(value => value / norm)
}
type Vector = { id: string; namespace?: string; values: number[] }

/** Puts doubles of Workers AI and Vectorize in place, in the Worker and in the Durable Object. */
export async function fakeAi(chat: (name: string, input: never) => Promise<unknown>) {
  const vectors = new Map<string, Vector>()
  const embedded: string[] = []
  const pdf = vi.fn<(file: { name: string; blob: Blob }) => Promise<unknown>>(async () => ({ format: 'markdown', data: '' }))
  const embedding = vi.fn(async ({ input }: { input: string[] }): Promise<unknown> => {
    embedded.push(...input)
    return { data: input.map(text => ({ embedding: meaning(text) })) }
  })
  const query = vi.fn(async (values: number[], { topK, namespace }: { topK: number; namespace: string }) => ({
    matches: [...vectors.values()].filter(vector => vector.namespace === namespace)
      .map(({ id, values: other }) => ({ id, score: other.reduce((sum, value, index) => sum + value * values[index]!, 0) }))
      .sort((a, b) => b.score - a.score).slice(0, topK),
  }))
  const upsert = vi.fn(async (list: Vector[]) => { for (const vector of list) vectors.set(vector.id, vector) })
  const bindings = {
    AI: { run: (name: string, input: never) => (name.includes('embedding') ? embedding(input) : chat(name, input)), toMarkdown: pdf },
    VECTORS: { upsert, query, deleteByIds: async (ids: string[]) => { for (const id of ids) vectors.delete(id) } },
  }
  const place = (target: object) => { for (const [name, value] of Object.entries(bindings)) Object.defineProperty(target, name, { value, configurable: true }) }
  place(env)
  await runInDurableObject(main(), instance => place((instance as unknown as { env: object }).env))
  return { vectors, embedded, embedding, query, upsert, pdf }
}

/** Inputs as the app sends them: the router's types describe what the parsers make of them. */
type Loose<T> = T extends { query: (...args: never[]) => infer R } ? { query: (input?: unknown) => R }
  : T extends { mutate: (...args: never[]) => infer R } ? { mutate: (input?: unknown) => R }
  : { [K in keyof T]: Loose<T[K]> }

/** `requests` collects what was sent, to check batching. */
export function appClient(key?: string, requests: Request[] = [], ip?: string) {
  const client = createTRPCClient<AppRouter>({
    links: [httpBatchLink({
      url: `${ORIGIN}/api/trpc`,
      maxURLLength: 4000,
      transformer: superjson,
      headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(ip ? { 'CF-Connecting-IP': ip } : {}) },
      fetch: (url, options) => {
        const request = new Request(url as string, options as RequestInit)
        requests.push(request)
        return exports.default.fetch(request)
      },
    })],
  })
  return client as unknown as Loose<typeof client>
}

/** What a failed call answered: `{ code, message }`. */
export async function failure(call: Promise<unknown>): Promise<{ code: unknown; message: string }> {
  const error = await call.then(() => null, (error: unknown) => error)
  if (!(error instanceof TRPCClientError)) throw new Error(`Expected a tRPC error, got ${String(error)}`)
  return { code: (error.data as { code?: string } | undefined)?.code, message: error.message }
}

/** An API key of an account. */
export const keyOf = async (userId: number, name = 'Phone') => (await database(env).keepitCreateApiKey(userId, name)).key

/** Two accounts, each with the app signed in: the owner of what a test makes, and somebody else. */
export async function twoUsers() {
  const admin = await bootstrapAdmin()
  const cookie = await accountSession(admin.cookie, 'alice')
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()
  const [key, otherKey] = [await keyOf(admin.user.id), await keyOf(user.id)]
  return {
    app: appClient(key), other: appClient(otherKey), key, otherKey, otherPassword: 'Permanent-member-123!',
    adminCookie: admin.cookie, userId: admin.user.id, otherId: user.id,
  }
}

const bytes = (text: string) => Uint8Array.from(text, char => char.charCodeAt(0))
export const PNG = bytes('\x89PNG\r\n\x1a\n' + 'picture '.repeat(20))
export const PDF = bytes('%PDF-1.7\n' + '0123456789'.repeat(20))

/** POST /api/assets as the app sends it. */
export function postFile(key: string | null, content: Uint8Array<ArrayBuffer>, { name = 'photo.png', type = 'application/octet-stream', field = 'file' } = {}) {
  const form = new FormData()
  form.set(field, new File([content], name, { type }))
  return exports.default.fetch(new Request(`${ORIGIN}/api/assets`, { method: 'POST', headers: key ? { Authorization: `Bearer ${key}` } : {}, body: form }))
}
export async function uploadFile(key: string, content: Uint8Array<ArrayBuffer>, name?: string) {
  const response = await postFile(key, content, name ? { name } : {})
  if (!response.ok) throw new Error(`upload failed: ${response.status} ${await response.text()}`)
  return response.json<UploadedFile>()
}
export const getFile = (key: string | null, id: string, range?: string) =>
  exports.default.fetch(new Request(`${ORIGIN}/api/assets/${id}`, { headers: { ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(range ? { Range: range } : {}) } }))
