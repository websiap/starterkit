import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import type { ListPage } from '@/features/list/contract'
import type { McpScope } from '@/features/mcp/contract'
import type { Note, NoteSummary } from '@/features/notes/contract'
import { BUSY_MESSAGE } from '@/server/lock'
import { database, lockOf } from '@/server/db'
import { callTool, tools, type ToolCaller, type ToolOutcome } from '@/server/tools'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// The notes tools run through the real registry, Worker helper and Durable Object, as an MCP call will. Callers are
// built from real sessions (`/api/auth/me`), so these tests do not depend on how a token was issued (see mcp/tools.test.ts).

const BOTH: McpScope[] = ['mcp:read', 'mcp:write']
const draft = { title: 'Rencana', content: 'Baris satu\nBaris dua', status: 'draft' }

async function callerOf(cookie: string, scopes: McpScope[] = BOTH): Promise<ToolCaller> {
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser }>()
  return { user, grantId: 1, scopes }
}
const run = (who: ToolCaller, name: string, args?: unknown) => callTool(tools, database(env), who, name, args)
/** The data of a call that must have succeeded. */
async function data<T>(who: ToolCaller, name: string, args?: unknown) {
  const outcome = await run(who, name, args)
  if (!outcome.ok) throw new Error(`${name} failed: ${outcome.code} ${outcome.message}`)
  return outcome.data as T
}
const failure = (outcome: ToolOutcome) => (outcome.ok ? null : outcome.code)
const notesOf = async (cookie: string) => (await (await call('/api/notes?size=100', { cookie })).json<ListPage<NoteSummary>>()).items.map(note => note.title)

/** An admin, and two members with their own sessions. */
async function world() {
  const admin = await bootstrapAdmin()
  const alice = await accountSession(admin.cookie, 'alice')
  const bob = await accountSession(admin.cookie, 'bob')
  return { admin: admin.cookie, alice, bob, aliceCaller: await callerOf(alice), bobCaller: await callerOf(bob) }
}

describe('notes tools', () => {
  it('create, read, list, update and delete the caller’s notes, the same notes the browser sees', async () => {
    const { alice, aliceCaller: me } = await world()
    const created = await data<Note>(me, 'notes.create', draft)
    expect(created).toMatchObject({ title: 'Rencana', status: 'draft' })
    expect(await data<Note>(me, 'notes.get', { id: created.id })).toEqual(created)
    expect(await data<ListPage<NoteSummary>>(me, 'notes.list')).toMatchObject({ total: 1, items: [{ id: created.id, title: 'Rencana' }] })
    expect((await data<ListPage<NoteSummary>>(me, 'notes.list')).items[0]).not.toHaveProperty('content')

    const updated = await data<Note>(me, 'notes.update', { id: created.id, title: '  Rencana baru  ', content: 'Isi baru', status: 'published' })
    expect(updated).toMatchObject({ id: created.id, title: 'Rencana baru', content: 'Isi baru', status: 'published' })
    expect(await notesOf(alice)).toEqual(['Rencana baru'])
    expect((await call(`/api/notes/${created.id}`, { cookie: alice })).status).toBe(200)

    // A note made in the browser is visible to the tool.
    const browser = await (await call('/api/notes', { method: 'POST', cookie: alice, body: { ...draft, title: 'Dari browser' } })).json<Note>()
    expect(await data<Note>(me, 'notes.get', { id: browser.id })).toMatchObject({ title: 'Dari browser' })

    expect(await data(me, 'notes.delete', { id: created.id })).toEqual({ deleted: true })
    expect(await notesOf(alice)).toEqual(['Dari browser'])
    expect(await run(me, 'notes.get', { id: created.id })).toMatchObject({ ok: false, code: 'not_found', message: 'Catatan tidak ditemukan.' })
  })

  it('treats another user’s note like a missing one, for read, update and delete', async () => {
    const { alice, bob, bobCaller } = await world()
    const secret = await (await call('/api/notes', { method: 'POST', cookie: alice, body: { ...draft, title: 'Rahasia alice' } })).json<Note>()
    const missing = await run(bobCaller, 'notes.get', { id: 99_999 })

    expect(await run(bobCaller, 'notes.get', { id: secret.id })).toEqual(missing)
    expect(await run(bobCaller, 'notes.update', { id: secret.id, ...draft, title: 'Dibajak' })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await run(bobCaller, 'notes.delete', { id: secret.id })).toMatchObject({ ok: false, code: 'not_found' })
    expect(await data<ListPage<NoteSummary>>(bobCaller, 'notes.list')).toEqual({ items: [], total: 0 })
    expect(await notesOf(bob)).toEqual([])
    expect(await notesOf(alice)).toEqual(['Rahasia alice'])
  })

  it('refuses owner and actor fields in every tool, and stores nothing', async () => {
    const { alice, aliceCaller, bobCaller } = await world()
    const own = await data<Note>(aliceCaller, 'notes.create', draft)
    const forged = { user_id: bobCaller.user.id, userId: bobCaller.user.id, owner: 'bob' }
    for (const extra of Object.entries(forged)) {
      const field = Object.fromEntries([extra])
      expect(failure(await run(aliceCaller, 'notes.create', { ...draft, ...field }))).toBe('invalid_input')
      expect(failure(await run(aliceCaller, 'notes.update', { id: own.id, ...draft, ...field }))).toBe('invalid_input')
      expect(failure(await run(aliceCaller, 'notes.get', { id: own.id, ...field }))).toBe('invalid_input')
      expect(failure(await run(aliceCaller, 'notes.delete', { id: own.id, ...field }))).toBe('invalid_input')
      expect(failure(await run(aliceCaller, 'notes.list', field))).toBe('invalid_input')
    }
    expect(await notesOf(alice)).toEqual(['Rencana'])
    expect(await data(bobCaller, 'notes.list')).toEqual({ items: [], total: 0 })
  })

  it('applies the browser’s note rules, and is strict about list arguments the browser would quietly fix', async () => {
    const { aliceCaller: me, alice } = await world()
    const note = await data<Note>(me, 'notes.create', draft)
    const bad = [
      ['notes.create', { ...draft, title: '   ' }],
      ['notes.create', { ...draft, title: 'x'.repeat(201) }],
      ['notes.create', { ...draft, content: 'x'.repeat(100_001) }],
      ['notes.create', { ...draft, status: 'archived' }],
      ['notes.create', { title: 'Tanpa isi', status: 'draft' }],
      ['notes.update', { ...draft }],
      ['notes.update', { id: note.id, title: 'Tanpa isi', status: 'draft' }],
      ['notes.update', { id: '1', ...draft }],
      ['notes.get', {}],
      ['notes.get', { id: 0 }],
      ['notes.get', { id: -1 }],
      ['notes.get', { id: 1.5 }],
      ['notes.get', { id: '1' }],
      ['notes.get', { id: Number.MAX_SAFE_INTEGER + 1 }],
      ['notes.delete', { id: null }],
      ['notes.list', { size: 101 }],
      ['notes.list', { size: 0 }],
      ['notes.list', { page: 0 }],
      ['notes.list', { page: 1_000_001 }],
      ['notes.list', { page: '2' }],
      ['notes.list', { status: 'archived' }],
      ['notes.list', { q: 'x'.repeat(101) }],
    ] as const
    for (const [name, args] of bad) expect(failure(await run(me, name, args)), `${name} ${JSON.stringify(args)}`).toBe('invalid_input')
    expect(await notesOf(alice)).toEqual(['Rencana'])
    expect(await data<Note>(me, 'notes.get', { id: note.id })).toEqual(note)
  })

  it('lists by search text, status and page, only the caller’s notes', async () => {
    const { aliceCaller: me, bobCaller } = await world()
    for (const [title, status] of [['Rencana rilis', 'published'], ['Rapat mingguan', 'draft'], ['Anggaran', 'draft']] as const) await data(me, 'notes.create', { ...draft, title, status })
    await data(bobCaller, 'notes.create', { ...draft, title: 'Rencana bob' })
    const titles = async (args?: unknown) => (await data<ListPage<NoteSummary>>(me, 'notes.list', args)).items.map(note => note.title)

    expect(await titles()).toEqual(['Anggaran', 'Rapat mingguan', 'Rencana rilis'])
    expect(await titles({ q: 'rencana' })).toEqual(['Rencana rilis'])
    expect(await titles({ status: 'draft' })).toEqual(['Anggaran', 'Rapat mingguan'])
    expect(await titles({ size: 2, page: 2 })).toEqual(['Rencana rilis'])
    expect(await data<ListPage<NoteSummary>>(me, 'notes.list', { size: 2 })).toMatchObject({ total: 3 })
  })

  it('rejects writes for a read-only grant, whatever the arguments, and still reads', async () => {
    const { alice, aliceCaller } = await world()
    const readOnly = { ...aliceCaller, scopes: ['mcp:read'] satisfies McpScope[] }
    const note = await data<Note>(aliceCaller, 'notes.create', draft)
    for (const [name, args] of [['notes.create', draft], ['notes.update', { id: note.id, ...draft, title: 'Ubah' }], ['notes.delete', { id: note.id }], ['notes.create', {}]] as const) {
      expect(failure(await run(readOnly, name, args)), name).toBe('insufficient_scope')
    }
    expect(await notesOf(alice)).toEqual(['Rencana'])
    expect(await data<Note>(readOnly, 'notes.get', { id: note.id })).toEqual(note)
    expect(await data<ListPage<NoteSummary>>(readOnly, 'notes.list')).toMatchObject({ total: 1 })
    const writeOnly = { ...aliceCaller, scopes: ['mcp:write'] satisfies McpScope[] }
    expect(failure(await run(writeOnly, 'notes.list'))).toBe('insufficient_scope')
  })
})

describe('notes tools and the backup lock', () => {
  const main = () => env.DB.get(env.DB.idFromName('main'))
  async function holdLock() {
    const held = await runInDurableObject(main(), instance => lockOf(instance).acquire())
    if ('error' in held) throw new Error(held.error)
    return { release: () => runInDurableObject(main(), () => held.release()) }
  }
  const settlesWithin = (promise: Promise<unknown>, ms: number) => Promise.race([promise.then(() => true, () => true), new Promise<boolean>(resolve => setTimeout(() => resolve(false), ms))])

  it('lets read tools answer while a backup holds the lock, and makes write tools wait for it', async () => {
    const { aliceCaller: me } = await world()
    const note = await data<Note>(me, 'notes.create', draft)
    const held = await holdLock()
    let writes: Promise<ToolOutcome[]>
    try {
      const reads = [run(me, 'notes.list'), run(me, 'notes.get', { id: note.id }), run(me, 'auth.me')]
      expect(await settlesWithin(Promise.all(reads), 500)).toBe(true)
      expect((await Promise.all(reads)).map(outcome => outcome.ok)).toEqual([true, true, true])

      writes = Promise.all([run(me, 'notes.create', draft), run(me, 'notes.update', { id: note.id, ...draft, title: 'Ubah' })])
      expect(await settlesWithin(writes, 150)).toBe(false)
    } finally {
      await held.release()
    }
    expect((await writes).map(outcome => outcome.ok)).toEqual([true, true])
  })

  it('answers a retryable busy failure when a write waits longer than the lock allows', async () => {
    const { aliceCaller: me } = await world()
    const lock = await runInDurableObject(main(), instance => lockOf(instance))
    lock.limits.writeWaitMs = 30
    const held = await holdLock()
    try {
      expect(await run(me, 'notes.create', draft)).toEqual({ ok: false, code: 'busy', message: BUSY_MESSAGE })
    } finally {
      await held.release()
    }
    expect(failure(await run(me, 'notes.create', draft))).toBeNull()
  })
})
