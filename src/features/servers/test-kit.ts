// Helpers for the servers plugin's tests: servers, enrollment, and a fake agent speaking the frame protocol.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect } from 'vitest'
import { call } from '../../../tests/helpers'
import type { EnrollTicket, Server } from './contract'
import { decodeFrame, encodeFrame, FRAME, type Frame } from './frames'

export const HELLO = { version: '0.1.0', os: 'Ubuntu 24.04', arch: 'amd64', hostname: 'web-1' }

export async function addServer(cookie: string, name = 'Web 1') {
  const response = await call('/api/admin/servers', { method: 'POST', cookie, body: { name } })
  expect(response.status).toBe(201)
  return response.json<EnrollTicket>()
}

export const tokenOf = (ticket: EnrollTicket) => ticket.command.split(' ').at(-1)!

export async function enroll(token: string) {
  const response = await call('/api/agent/enroll', { method: 'POST', body: { token }, headers: { Origin: 'https://server.example' } })
  return { status: response.status, credential: response.ok ? (await response.json<{ credential: string }>()).credential : null }
}

export const connect = (credential: string) => call('/api/agent/connect', { headers: { Upgrade: 'websocket', Authorization: `Bearer ${credential}` } })

/** A connected fake agent: remembers the frames it received, its pongs, and how its socket was closed. */
export async function agent(credential: string, hello: object | null = HELLO) {
  const response = await connect(credential)
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  ws.accept()
  let closed: number | null = null
  const pongs: string[] = []
  const frames: Frame[] = []
  ws.addEventListener('close', event => { closed = event.code })
  ws.addEventListener('message', event => {
    if (typeof event.data === 'string') pongs.push(event.data)
    else { const frame = decodeFrame(event.data as ArrayBuffer); if (frame) frames.push({ ...frame, payload: frame.payload.slice() }) }
  })
  if (hello) ws.send(encodeFrame(FRAME.hello, 0, JSON.stringify(hello)))
  const text = (frame: Frame) => new TextDecoder().decode(frame.payload)
  return {
    ws, pongs, frames, closed: () => closed,
    /** Frames of `type` for `session`, payloads as text. */
    received: (type: Frame['type'], session: number) => frames.filter(f => f.type === type && f.session === session).map(text),
    send: (type: Frame['type'], session: number, payload: string = '') => ws.send(encodeFrame(type, session, payload)),
  }
}

/** Waits until `check` holds (socket events and relay writes arrive asynchronously). */
export async function until(check: () => boolean | Promise<boolean>, timeout = 2000) {
  const end = Date.now() + timeout
  while (!await check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

export const list = async (cookie: string) => (await call('/api/servers', { cookie })).json<Server[]>()
export const serverOf = async (cookie: string, id: number) => (await list(cookie)).find(server => server.id === id)

/** Runs SQL in the app's database (for state no API exposes yet, such as grants before phase 4). */
export const dbSql = <T>(run: (sql: SqlStorage) => T) =>
  runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))

/** An enrolled server with its fake agent online. */
export async function onlineServer(adminCookie: string, name = 'Web 1', hello: object = HELLO) {
  const ticket = await addServer(adminCookie, name)
  const { credential } = await enroll(tokenOf(ticket))
  const fake = await agent(credential!, hello)
  await until(async () => (await serverOf(adminCookie, ticket.server.id))?.online === true)
  return { server: ticket.server, credential: credential!, agent: fake }
}
