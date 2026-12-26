import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { APP_NAME } from '@/app.config'
import { FilesNote, backupNotes } from '@/features/backup/admin/notes'
import { hasBucket } from '@/features/backup/bucket'
import { ROWLESS_TABLES, backupFileName } from '@/features/backup/dump'
import { lockOf } from '@/server/db'
import wrangler from '../wrangler.jsonc?raw'
import { bucketNames } from '../scripts/lib/r2'
import { PASSWORD, accountSession, bootstrapAdmin, call } from './helpers'

const member = (admin: string) => accountSession(admin)

// Uses APP_NAME so the tests pass unchanged in a project with its own name.
const prefix = backupFileName(APP_NAME, new Date(0)).replace(/\d{8}-\d{6}\.sql$/, '')
const ticket = (cookie: string, password: unknown = PASSWORD) => call('/api/admin/backup/ticket', { method: 'POST', cookie, body: { password } })
const download = (cookie: string, value: string) => call(`/api/admin/backup/download?ticket=${encodeURIComponent(value)}`, { cookie })

describe('backup routes: access', () => {
  it('refuses anonymous callers and members on all three routes', async () => {
    const { cookie } = await bootstrapAdmin()
    const memberCookie = await member(cookie)
    for (const who of ['', memberCookie]) {
      const expected = who ? 403 : 401
      expect((await call('/api/admin/backup', { cookie: who })).status).toBe(expected)
      expect((await ticket(who)).status).toBe(expected)
      expect((await download(who, 'f'.repeat(64))).status).toBe(expected)
    }
  })
})

describe('GET /api/admin/backup', () => {
  it('returns size and row counts', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/backup', { cookie })
    expect(response.status).toBe(200)
    const info = await response.json<{ sizeBytes: number; tables: { name: string; rows: number }[]; excludedRows: string[] }>()
    expect(info.sizeBytes).toBeGreaterThan(0)
    expect(info.tables).toContainEqual({ name: 'users', rows: 1 })
    // The starter's two, plus any short-lived tables a project adds to ROWLESS_TABLES.
    expect(info.excludedRows).toEqual(ROWLESS_TABLES.filter(name => info.tables.some(table => table.name === name)))
    expect(info.excludedRows).toEqual(expect.arrayContaining(['auth_sessions', 'auth_attempts']))
  })
})

describe('the note about uploaded files', () => {
  it('knows whether the Worker binds a bucket, whichever way this project is set up', async () => {
    const { cookie } = await bootstrapAdmin()
    const { files } = await (await call('/api/admin/backup', { cookie })).json<{ files: boolean }>()
    expect(files).toBe(bucketNames(JSON.parse(wrangler.replace(/^\s*\/\/.*$/gm, ''))).length > 0)
  })

  it('finds a bucket under any name, and takes no other binding for one', () => {
    class R2Bucket {}
    expect(hasBucket({ DB: env.DB, AUTH_PEPPER: 'x', PHOTOS: new R2Bucket() })).toBe(true)
    expect(hasBucket({ DB: env.DB, AUTH_PEPPER: 'R2Bucket', LIMIT: 5, OFF: null, MISSING: undefined })).toBe(false)
  })

  it('shows the default only for an app with a bucket and no note of its own', () => {
    const [A, B] = [() => null, () => null]
    expect(backupNotes([{}], false)).toEqual([])
    expect(backupNotes([{}], true)).toEqual([FilesNote])
    expect(backupNotes([{ backupNote: A }, {}, { backupNote: B }], true)).toEqual([A, B])
    expect(backupNotes([{ backupNote: A }], false)).toEqual([A])
  })
})

describe('POST /api/admin/backup/ticket', () => {
  it('answers 400 for a wrong password and for a body without one', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await (await ticket(cookie, 'Wrong-password-123!')).json()).toEqual({ error: 'Kata sandi salah.' })
    expect((await ticket(cookie, 'Wrong-password-123!')).status).toBe(400)
    expect((await call('/api/admin/backup/ticket', { method: 'POST', cookie, body: [] })).status).toBe(400)
  })

  it('answers 429 after too many wrong passwords', async () => {
    const { cookie } = await bootstrapAdmin()
    for (let i = 0; i < 5; i++) await ticket(cookie, 'Wrong-password-123!')
    const response = await ticket(cookie)
    expect(response.status).toBe(429)
  })

  it('needs a same-origin request', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/admin/backup/ticket', { method: 'POST', cookie, body: { password: PASSWORD }, headers: { Origin: 'https://evil.example' } })
    expect(response.status).toBe(403)
  })
})

describe('GET /api/admin/backup/download', () => {
  it('streams the dump as an attachment after a ticket', async () => {
    const { cookie } = await bootstrapAdmin()
    const issued = await ticket(cookie)
    expect(issued.status).toBe(200)
    const { ticket: value } = await issued.json<{ ticket: string }>()
    const response = await download(cookie, value)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/sql; charset=utf-8')
    expect(response.headers.get('Content-Disposition')).toMatch(new RegExp(`^attachment; filename="${prefix}\\d{8}-\\d{6}\\.sql"$`))
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    const text = await response.text()
    expect(text.startsWith(`-- ${APP_NAME} database backup`)).toBe(true)
    expect(text.endsWith('COMMIT;\n')).toBe(true)
  })

  it('downloads the schema only with mode=schema', async () => {
    const { cookie } = await bootstrapAdmin()
    const { ticket: value } = await (await ticket(cookie)).json<{ ticket: string }>()
    const response = await call(`/api/admin/backup/download?ticket=${value}&mode=schema`, { cookie })
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Disposition')).toMatch(new RegExp(`^attachment; filename="${prefix}schema-\\d{8}-\\d{6}\\.sql"$`))
    const text = await response.text()
    expect(text).toContain('-- Schema only:')
    expect(text).toContain('CREATE TABLE users')
    expect(text).not.toContain('INSERT INTO "users"')
  })

  it('answers 400 for an unknown mode without using the ticket', async () => {
    const { cookie } = await bootstrapAdmin()
    const { ticket: value } = await (await ticket(cookie)).json<{ ticket: string }>()
    const bad = await call(`/api/admin/backup/download?ticket=${value}&mode=everything`, { cookie })
    expect(bad.status).toBe(400)
    expect(await bad.json()).toEqual({ error: 'Mode backup tidak dikenal.' })
    expect((await download(cookie, value)).status).toBe(200)
  })

  it('answers JSON 403 for a used, unknown, or missing ticket', async () => {
    const { cookie } = await bootstrapAdmin()
    const { ticket: value } = await (await ticket(cookie)).json<{ ticket: string }>()
    await (await download(cookie, value)).text()
    const again = await download(cookie, value)
    expect(again.status).toBe(403)
    expect(await again.json()).toEqual({ error: 'Tiket tidak valid atau kedaluwarsa. Ulangi.' })
    expect((await download(cookie, 'nope')).status).toBe(403)
    expect((await call('/api/admin/backup/download', { cookie })).status).toBe(403)
  })

  it('answers JSON 409 while another backup runs', async () => {
    const { cookie } = await bootstrapAdmin()
    const first = (await (await ticket(cookie)).json<{ ticket: string }>()).ticket
    const second = (await (await ticket(cookie)).json<{ ticket: string }>()).ticket
    // With no buffer the first backup holds the lock until its response is read.
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), instance => { lockOf(instance).limits.bufferBytes = 1 })
    const running = await download(cookie, first)
    expect(running.status).toBe(200)
    const blocked = await download(cookie, second)
    expect(blocked.status).toBe(409)
    expect(await blocked.json()).toEqual({ error: 'Backup lain sedang berjalan.' })
    await running.body!.cancel()
  })
})
