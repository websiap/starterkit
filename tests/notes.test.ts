import { describe, expect, it } from 'vitest'
import type { Note } from '@/features/notes/contract'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from './helpers'

/** Admin creates a member who has already replaced the temporary password. */
async function member(admin: string, username: string) {
  await call('/api/admin/users', { method: 'POST', cookie: admin, body: { username, password: PASSWORD, role: 'member' } })
  const first = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } }))
  await call('/api/auth/password', { method: 'POST', cookie: first, body: { currentPassword: PASSWORD, newPassword: 'Permanent-member-123!' } })
  return cookieOf(await call('/api/auth/login', { method: 'POST', body: { username, password: 'Permanent-member-123!' } }))
}

async function create(cookie: string, body: Record<string, unknown>) {
  const response = await call('/api/notes', { method: 'POST', cookie, body })
  expect(response.status).toBe(201)
  return response.json<Note>()
}

const draft = { title: 'Rencana', content: 'Baris satu\nBaris dua', status: 'draft' }

describe('notes API', () => {
  it('creates, lists, updates, and deletes own notes', async () => {
    const { cookie } = await bootstrapAdmin()
    const note = await create(cookie, { ...draft, title: '  Rencana  ' })
    expect(note).toMatchObject({ title: 'Rencana', status: 'draft' })
    expect((await (await call('/api/notes', { cookie })).json<Note[]>()).map(n => n.id)).toEqual([note.id])
    const updated = await call(`/api/notes/${note.id}`, { method: 'PUT', cookie, body: { ...draft, title: 'Baru' } })
    expect(updated.status).toBe(200)
    expect((await updated.json<Note>()).title).toBe('Baru')
    expect((await call(`/api/notes/${note.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/notes/${note.id}`, { cookie })).status).toBe(404)
  })

  it('hides other users’ notes as if they did not exist', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const alice = await member(admin, 'alice')
    const bob = await member(admin, 'bob')
    const note = await create(alice, draft)
    expect(await (await call('/api/notes', { cookie: bob })).json()).toEqual([])
    expect((await call(`/api/notes/${note.id}`, { cookie: bob })).status).toBe(404)
    expect((await call(`/api/notes/${note.id}`, { method: 'PUT', cookie: bob, body: draft })).status).toBe(404)
    expect((await call(`/api/notes/${note.id}`, { method: 'DELETE', cookie: bob })).status).toBe(404)
    // Admins get no special access to notes either: ownership is per account.
    expect((await call(`/api/notes/${note.id}`, { cookie: admin })).status).toBe(404)
    expect((await call(`/api/notes/${note.id}`, { cookie: alice })).status).toBe(200)
  })

  it('validates input and ids', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const body of [
      { ...draft, title: '   ' },
      { ...draft, title: 'x'.repeat(201) },
      { ...draft, content: '' },
      { ...draft, content: 'x'.repeat(100_001) },
      { ...draft, status: 'archived' },
      { title: 'Tanpa isi', status: 'draft' },
    ]) expect((await call('/api/notes', { method: 'POST', cookie, body })).status).toBe(400)
    expect((await call('/api/notes', { method: 'POST', cookie, body: { ...draft, content: 'x'.repeat(100_000) } })).status).toBe(201)
    expect((await call('/api/notes/abc', { cookie })).status).toBe(400)
    expect((await call('/api/notes/0', { cookie })).status).toBe(400)
  })

  it('requires login', async () => {
    await bootstrapAdmin()
    expect((await call('/api/notes')).status).toBe(401)
  })
})

describe('public note page', () => {
  it('shows published notes with escaped text and hides drafts', async () => {
    const { cookie } = await bootstrapAdmin()
    const note = await create(cookie, { title: '<script>alert(1)</script>', content: 'Halo <b>dunia</b>\nbaris dua', status: 'draft' })
    expect((await call(`/notes/${note.id}`)).status).toBe(404)
    await call(`/api/notes/${note.id}`, { method: 'PUT', cookie, body: { title: note.title, content: note.content, status: 'published' } })
    const page = await call(`/notes/${note.id}`)
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('Halo &lt;b&gt;dunia&lt;/b&gt;\nbaris dua')
    expect(html).toContain('oleh owner')
  })

  it('returns 404 for missing, invalid, and deactivated authors’ notes', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const alice = await member(admin, 'alice')
    const note = await create(alice, { ...draft, status: 'published' })
    expect((await call(`/notes/${note.id}`)).status).toBe(200)
    const users = (await (await call('/api/admin/users', { cookie: admin })).json<{ users: { id: number; username: string }[] }>()).users
    const aliceId = users.find(u => u.username === 'alice')!.id
    await call(`/api/admin/users/${aliceId}`, { method: 'PUT', cookie: admin, body: { active: false } })
    expect((await call(`/notes/${note.id}`)).status).toBe(404)
    expect((await call('/notes/999999')).status).toBe(404)
    expect((await call('/notes/abc')).status).toBe(404)
  })
})
