import { exports } from 'cloudflare:workers'
import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import type { PersonWrite } from './contract'
import { sniffPhoto } from './photo-file'
import { dumpChunks } from '../backup/dump'
import { ORIGIN, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const PNG_OTHER = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46])
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), [1, 2]))

let admin: string
let viewer: string
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  viewer = await accountSession(admin, 'viewer')
})

const send = (cookie: string, method: string, path: string, body?: unknown) => call(`/api/silsilah${path}`, { method, cookie, body })
const person = async (name: string) => (await (await send(admin, 'POST', '/people', { displayName: name })).json<PersonWrite>()).person

function upload(cookie: string, id: string, bytes: Uint8Array<ArrayBuffer>, fileName = 'foto.bin') {
  const form = new FormData()
  form.set('file', new File([bytes], fileName))
  return exports.default.fetch(new Request(`${ORIGIN}/api/silsilah/people/${id}/photo`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: cookie }, body: form }))
}
const rows = () => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ key: string }>('SELECT key FROM silsilah_photos').toArray().map((row) => row.key))
const stored = async (key: string) => (await rows()).includes(key)
const undo = () => send(admin, 'POST', '/undo')
const remove = async (id: string) => {
  const { version } = (await (await send(admin, 'GET', `/people/${id}`)).json<{ person: { version: number } }>()).person
  return send(admin, 'DELETE', `/people/${id}?version=${version}`)
}
const served = async (key: string) => new Uint8Array(await (await call(`/api/silsilah/photos/${key.slice('photos/'.length)}`, { cookie: admin })).arrayBuffer())
const keyOf = async (id: string) => (await (await send(admin, 'GET', `/people/${id}`)).json<{ person: { photoKey?: string } }>()).person.photoKey

describe('sniffPhoto', () => {
  it('reads the type from the first bytes, whatever the file is called', () => {
    expect(sniffPhoto(PNG)).toBe('png')
    expect(sniffPhoto(JPEG)).toBe('jpg')
    expect(sniffPhoto(WEBP)).toBe('webp')
    expect(sniffPhoto(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull()
    expect(sniffPhoto(new Uint8Array([]))).toBeNull()
  })
})

describe('photos', () => {
  it('stores a photo under its content name and serves it with strict headers', async () => {
    const a = await person('A')
    const response = await upload(admin, a.id, new Uint8Array(PNG), 'ktp.jpg')
    expect(response.status).toBe(200)
    const key = await keyOf(a.id)
    expect(key).toMatch(/^photos\/[0-9a-f]{64}\.png$/)
    expect(await stored(key!)).toBe(true)
    const served = await call(`/api/silsilah/photos/${key!.slice('photos/'.length)}`, { cookie: viewer })
    expect(served.status).toBe(200)
    expect(served.headers.get('Content-Type')).toBe('image/png')
    expect(served.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable')
    expect(served.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG)
    expect((await call(`/api/silsilah/photos/${key!.slice('photos/'.length)}`)).status).toBe(401)
  })

  it('judges the type by the bytes: a script named .png is refused', async () => {
    const a = await person('A')
    const response = await upload(admin, a.id, new TextEncoder().encode('<script>alert(1)</script>') as Uint8Array<ArrayBuffer>, 'foto.png')
    expect(response.status).toBe(415)
    expect(await keyOf(a.id)).toBeUndefined()
    expect(await rows()).toHaveLength(0)
  })

  it('refuses a photo over 64 KB, and one over the body limit', async () => {
    const a = await person('A')
    const sized = (length: number) => { const bytes = new Uint8Array(length); bytes.set(PNG); return bytes }
    expect((await upload(admin, a.id, sized(64 * 1024 + 1))).status).toBe(413)
    expect((await upload(admin, a.id, sized(120_000))).status).toBe(413)
    expect(await rows()).toHaveLength(0)
    expect((await upload(admin, a.id, sized(64 * 1024))).status).toBe(200)
  })

  it('answers 403 to a viewer and stores nothing', async () => {
    const a = await person('A')
    expect((await upload(viewer, a.id, new Uint8Array(PNG))).status).toBe(403)
    expect((await call(`/api/silsilah/people/${a.id}/no-photo`, { method: 'DELETE', cookie: viewer })).status).toBe(403)
    expect(await rows()).toHaveLength(0)
  })

  it('answers 404 for a missing person without leaving an object behind', async () => {
    expect((await upload(admin, 'tidak-ada', new Uint8Array(PNG))).status).toBe(404)
    expect(await rows()).toHaveLength(0)
  })

  it('needs multipart for an upload, and refuses a bad name when serving', async () => {
    const a = await person('A')
    expect((await call(`/api/silsilah/people/${a.id}/photo`, { method: 'POST', cookie: admin, body: { file: 'x' } })).status).toBe(415)
    expect((await call('/api/silsilah/photos/..%2Fsecret', { cookie: admin })).status).toBe(404)
    expect((await call(`/api/silsilah/photos/${'0'.repeat(64)}.png`, { cookie: admin })).status).toBe(404)
  })

  // A removed or replaced photo stays stored while the history can give it back.
  it('gives a photo back when a photo change is undone', async () => {
    const a = await person('A')
    await upload(admin, a.id, new Uint8Array(PNG))
    const first = (await keyOf(a.id))!
    await upload(admin, a.id, new Uint8Array(PNG_OTHER))
    const second = (await keyOf(a.id))!
    expect(await rows()).toHaveLength(2)
    expect((await undo()).status).toBe(200)
    expect(await keyOf(a.id)).toBe(first)
    expect(await served(first)).toEqual(PNG)
    expect(await stored(second)).toBe(false)
    await call(`/api/silsilah/people/${a.id}/no-photo`, { method: 'DELETE', cookie: admin })
    expect(await keyOf(a.id)).toBeUndefined()
    expect((await undo()).status).toBe(200)
    expect(await keyOf(a.id)).toBe(first)
    expect(await served(first)).toEqual(PNG)
  })

  it('gives a photo back when a deletion is undone', async () => {
    const a = await person('A')
    await upload(admin, a.id, new Uint8Array(JPEG))
    const key = (await keyOf(a.id))!
    expect((await remove(a.id)).status).toBe(200)
    expect((await undo()).status).toBe(200)
    expect(await keyOf(a.id)).toBe(key)
    expect(await served(key)).toEqual(JPEG)
  })

  it('keeps one row for the same picture, also when one of the two people lets go', async () => {
    const a = await person('A')
    const b = await person('B')
    await upload(admin, a.id, new Uint8Array(PNG))
    await upload(admin, b.id, new Uint8Array(PNG))
    const key = (await keyOf(a.id))!
    expect(await keyOf(b.id)).toBe(key)
    expect(await rows()).toHaveLength(1)
    await remove(b.id)
    expect((await call(`/api/silsilah/people/${a.id}/no-photo`, { method: 'DELETE', cookie: admin })).status).toBe(200)
    expect(await stored(key)).toBe(true)
  })

  it('is part of the database backup', async () => {
    const a = await person('A')
    await upload(admin, a.id, new Uint8Array(PNG))
    const dump = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => [...dumpChunks(state.storage.sql, { appName: 'x', username: 'x', now: new Date() })].join(''))
    expect(dump).toContain(`X'${Array.from(PNG, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()}'`)
  })
})

describe('live updates', () => {
  async function open(cookie: string) {
    const response = await exports.default.fetch(new Request(`${ORIGIN}/api/silsilah/live`, { headers: { Upgrade: 'websocket', Cookie: cookie } }))
    expect(response.status).toBe(101)
    const socket = response.webSocket!
    socket.accept()
    const messages: { type: string; revision: number }[] = []
    socket.addEventListener('message', (event) => { if (event.data !== 'pong') messages.push(JSON.parse(event.data as string)) })
    return { socket, messages }
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 100))

  it('needs a session and a WebSocket upgrade', async () => {
    expect((await exports.default.fetch(new Request(`${ORIGIN}/api/silsilah/live`, { headers: { Upgrade: 'websocket' } }))).status).toBe(401)
    expect((await call('/api/silsilah/live', { cookie: admin })).status).toBe(426)
  })

  it('sends changed after a write, to every open socket, and nothing after a read or a refused write', async () => {
    const first = await open(viewer)
    const second = await open(admin)
    await send(admin, 'GET', '/tree')
    await send(viewer, 'POST', '/people', { displayName: 'Ditolak' })
    await settle()
    expect(first.messages).toEqual([])
    const a = await person('A')
    await settle()
    expect(first.messages).toEqual([{ type: 'changed', revision: 1 }])
    expect(second.messages).toEqual([{ type: 'changed', revision: 1 }])
    await send(admin, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Solo' })
    await settle()
    expect(first.messages.map((message) => message.revision)).toEqual([1, 2])
    first.socket.close()
    second.socket.close()
  })

  it('answers a ping without waking the object', async () => {
    const { socket } = await open(admin)
    const answers: string[] = []
    socket.addEventListener('message', (event) => answers.push(String(event.data)))
    socket.send('ping')
    await settle()
    expect(answers).toEqual(['pong'])
    socket.close()
  })
})
