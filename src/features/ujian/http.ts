// Server-only helpers for the thin routes under routes/.
import type { Context, Handler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import { getCookie, setCookie } from 'hono/cookie'
import { jsonInput } from '@/features/auth/http'
import { sessionHash } from '@/features/auth/server'
import { database } from '@/server/db'
import type { Env } from '@/server/types'
import type { Caller } from './attempts'
import { idOf, isError } from './contract'

type Db = ReturnType<typeof database>
type Call = { c: Context<Env>; db: Db; input: Record<string, unknown>; search: string; param: (name: string) => string; id: number }

/** `{ error, status }` becomes a JSON error; a response is sent as it is, anything else with status `ok`. */
export const reply = (c: Context<Env>, result: unknown, ok: 200 | 201 = 200) => result instanceof Response ? result : isError(result)
  ? c.json({ error: result.error, ...(result.code ? { code: result.code } : {}) }, result.status as ContentfulStatusCode) : c.json(result as object, ok)

async function callOf(c: Context<Env>): Promise<Call | Response> {
  const typed = c.req.param('id'), id = typed === undefined ? 0 : idOf(typed)
  if (id === null) return c.json({ error: 'ID tidak valid.' }, 400)
  let input: Record<string, unknown> = {}
  if (c.req.method !== 'GET' && c.req.method !== 'DELETE') {
    const body = await jsonInput(c)
    if (!body) return c.json({ error: 'Isi permintaan tidak valid.' }, 400)
    input = body
  }
  return { c, db: database(c.env), input, search: new URL(c.req.url).search, param: name => c.req.param(name) ?? '', id }
}

/** A staff route that calls one RPC method, which checks what this account may do. */
export const route = (run: (call: Call & { user: number }) => unknown, ok: 200 | 201 = 200): Handler<Env> => async c => {
  const call = await callOf(c)
  return call instanceof Response ? call : reply(c, await run({ ...call, user: c.get('user')?.id ?? 0 }), ok)
}

// A participant has no account: two cookies of their own, sent only to this app and unreadable for scripts. `peserta` is
// the login (12 hours); `perangkat` names the browser, so an attempt stays on the device that started it.
const LOGIN = 'peserta', DEVICE = 'perangkat'
export const newSecret = () => [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('')
const cookie = (c: Context<Env>, name: string, value: string, maxAge: number) =>
  setCookie(c, name, value, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge })
export const setLogin = (c: Context<Env>, token: string | null) => cookie(c, LOGIN, token ?? '', token ? 12 * 3600 : 0)
export async function callerOf(c: Context<Env>): Promise<Caller> {
  const [login, device] = await Promise.all([sessionHash(getCookie(c, LOGIN) ?? null), sessionHash(getCookie(c, DEVICE) ?? null)])
  return { login, device }
}
/** The caller, whose browser gets a name when it has none: only where an attempt starts. */
export async function namedCaller(c: Context<Env>): Promise<Caller> {
  const caller = await callerOf(c)
  if (caller.device) return caller
  const secret = newSecret()
  cookie(c, DEVICE, secret, 400 * 86400)
  return { ...caller, device: await sessionHash(secret) }
}

/** A participant's route: no staff session is asked for or looked at. */
export const open = (run: (call: Call & { caller: Caller }) => unknown): Handler<Env> => async c => {
  const call = await callOf(c)
  return call instanceof Response ? call : reply(c, await run({ ...call, caller: await callerOf(c) }))
}

/** A WebSocket, only from this app's own pages; the Durable Object checks who it is (plugin.ts, `fetch`). */
export const socket = (headers: (c: Context<Env>) => Promise<Record<string, string | null>>): Handler<Env> => async c => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') return c.json({ error: 'Gunakan WebSocket.' }, 426)
  if (c.req.header('Origin') !== new URL(c.req.url).origin) return c.json({ error: 'Asal koneksi tidak diizinkan.' }, 403)
  const known = Object.entries(await headers(c)).filter((entry): entry is [string, string] => entry[1] !== null)
  return database(c.env).fetch(new Request(c.req.url, { headers: { Upgrade: 'websocket', ...Object.fromEntries(known) } }))
}
