import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import { STARTER_ACCOUNTS, bootstrapAdmin, call, cookieOf, secretOf } from '../../../tests/helpers'

const create = (cookie: string, body: object) => call('/api/admin/users', { method: 'POST', cookie, body: { password: secretOf('member'), role: 'member', ...body } })
const update = (cookie: string, id: number, body: object) => call(`/api/admin/users/${id}`, { method: 'PUT', cookie, body })
const userOf = async (response: Response) => (await response.json<{ user: AuthUser }>()).user
const listed = async (cookie: string, q: string) => (await (await call(`/api/admin/users?q=${q}`, { cookie })).json<{ items: AuthUser[] }>()).items[0]

describe.skipIf(!STARTER_ACCOUNTS)('display names set by an admin', () => {
  it('stores a trimmed name with a new account, and none when it is left out or empty', async () => {
    const { cookie } = await bootstrapAdmin()
    const created = await create(cookie, { username: 'budi', display_name: '  Budi Santoso ' })
    expect(created.status).toBe(201)
    expect((await userOf(created)).display_name).toBe('Budi Santoso')
    expect((await listed(cookie, 'santoso'))?.username).toBe('budi')
    expect((await userOf(await create(cookie, { username: 'sari' }))).display_name).toBeUndefined()
    expect((await userOf(await create(cookie, { username: 'tono', display_name: ' ' }))).display_name).toBeUndefined()
  })

  it('changes and clears a name without ending sessions', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await userOf(await create(cookie, { username: 'budi' }))
    const member = cookieOf(await call('/api/auth/login', { method: 'POST', body: { username: 'budi', password: secretOf('member') } }))
    expect((await update(cookie, id, { display_name: 'Budi S.' })).status).toBe(200)
    expect(await userOf(await call('/api/auth/me', { cookie: member }))).toMatchObject({ id, display_name: 'Budi S.', must_change_password: true })
    expect((await update(cookie, id, { display_name: '' })).status).toBe(200)
    expect((await listed(cookie, 'budi'))?.display_name ?? '').toBe('')
  })

  it('refuses invalid names and changes nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await userOf(await create(cookie, { username: 'budi', display_name: 'Budi' }))
    for (const display_name of ['x'.repeat(201), 'a\nb', 5, null]) {
      expect((await update(cookie, id, { display_name, active: false })).status).toBe(400)
      expect((await create(cookie, { username: 'lain', display_name })).status).toBe(400)
    }
    expect(await listed(cookie, 'budi')).toMatchObject({ display_name: 'Budi', active: true })
  })

  it('is for admins only', async () => {
    const { cookie } = await bootstrapAdmin()
    const { id } = await userOf(await create(cookie, { username: 'budi' }))
    expect((await update('', id, { display_name: 'X' })).status).toBe(401)
  })
})
