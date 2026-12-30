import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOGIN, PROJECT } from '@/app.config'
import type { AuthUser } from '@/features/auth/contract'
import { SIGNUP_EDITABLE, PASSWORD, STARTER_ACCOUNTS, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'

// ProjectConfig `memberPin: 6`, whatever this project sets: members sign in with six digits, admins with a password.
const own = PROJECT.memberPin
beforeAll(() => { PROJECT.memberPin = 6 })
afterAll(() => { PROJECT.memberPin = own })

const TEMPORARY = '480152'
const PIN = '739164'
const NEW_PASSWORD = 'Permanent-admin-123!'

const create = (cookie: string, username: string, password: string, role = 'member') =>
  call('/api/admin/users', { method: 'POST', cookie, body: { username, password, role, current_password: PASSWORD } })
const login = (username: string, password: string, ip?: string) => call('/api/auth/login', { method: 'POST', ip, body: { username, password } })
const update = (cookie: string, id: number, body: object) => call(`/api/admin/users/${id}`, { method: 'PUT', cookie, body: { ...body, current_password: PASSWORD } })
const change = (cookie: string, currentPassword: string, newPassword: string) =>
  call('/api/auth/password', { method: 'POST', cookie, body: { currentPassword, newPassword } })
const errorOf = async (response: Response) => (await response.json<{ error: string }>()).error

async function officer(admin: string, username = 'budi') {
  const response = await create(admin, username, TEMPORARY)
  expect(response.status).toBe(201)
  return (await response.json<{ user: AuthUser }>()).user
}

describe.skipIf(!STARTER_ACCOUNTS || LOGIN === 'email')('ProjectConfig memberPin', () => {
  it('gives the first admin a password, never a PIN', async () => {
    const refused = await call('/api/auth/register', { method: 'POST', body: { username: 'owner', password: PIN } })
    expect(refused.status).toBe(400)
    expect(await errorOf(refused)).toContain('kata sandi')
    await bootstrapAdmin()
    expect((await login('owner', PASSWORD)).status).toBe(200)
  })

  it('takes exactly that many digits for a member and a password for an admin', async () => {
    const { cookie } = await bootstrapAdmin()
    for (const wrong of ['48015', '4801523', '48015a', ' 48015', '４８０１５２', PASSWORD]) {
      const response = await create(cookie, 'budi', wrong)
      expect(response.status, wrong).toBe(400)
      expect(await errorOf(response)).toContain('PIN 6 angka')
    }
    expect((await create(cookie, 'kepala', PIN, 'admin')).status).toBe(400)
    expect((await create(cookie, 'kepala', PASSWORD, 'admin')).status).toBe(201)
    await officer(cookie)
  })

  it('signs a member in and replaces the temporary PIN with another PIN only', async () => {
    const { cookie } = await bootstrapAdmin()
    await officer(cookie)
    const first = await login('budi', TEMPORARY)
    expect(await first.clone().json()).toMatchObject({ user: { must_change_password: true } })
    const member = cookieOf(first)
    const refused = await change(member, TEMPORARY, NEW_PASSWORD)
    expect(refused.status).toBe(400)
    expect(await errorOf(refused)).toContain('PIN')
    expect((await change(member, TEMPORARY, TEMPORARY)).status).toBe(400)
    expect((await change(member, TEMPORARY, PIN)).status).toBe(200)
    expect((await login('budi', TEMPORARY)).status).toBe(401)
    expect((await login('budi', PIN)).status).toBe(200)
  })

  it('does not let an admin change to a PIN', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await change(cookie, PASSWORD, PIN)).status).toBe(400)
    expect((await change(cookie, PASSWORD, NEW_PASSWORD)).status).toBe(200)
  })

  it('resets by the role of the account', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await officer(cookie)
    expect((await update(cookie, member.id, { password: PASSWORD })).status).toBe(400)
    expect((await update(cookie, member.id, { password: PIN })).status).toBe(200)
    expect((await login('budi', PIN)).status).toBe(200)
  })

  it('asks for a new password or PIN with a role change, and changes nothing without it', async () => {
    const { cookie } = await bootstrapAdmin()
    const member = await officer(cookie)
    for (const body of [{ role: 'admin' }, { role: 'admin', password: PIN }]) {
      const response = await update(cookie, member.id, body)
      expect(response.status).toBe(400)
      expect(await errorOf(response)).toContain('kata sandi')
    }
    expect((await (await login('budi', TEMPORARY)).json<{ user: AuthUser }>()).user.role).toBe('member')
    expect((await update(cookie, member.id, { role: 'admin', password: PASSWORD })).status).toBe(200)
    expect((await login('budi', TEMPORARY)).status).toBe(401)
    expect((await (await login('budi', PASSWORD)).json<{ user: AuthUser }>()).user.role).toBe('admin')
    // Back to a member: a password no longer fits. Sending the role it already has asks for nothing.
    expect((await update(cookie, member.id, { role: 'member' })).status).toBe(400)
    expect((await update(cookie, member.id, { role: 'member', password: PIN })).status).toBe(200)
    expect((await update(cookie, member.id, { role: 'member', active: false })).status).toBe(200)
  })

  it.skipIf(!SIGNUP_EDITABLE)('opens signup with a PIN', async () => {
    await bootstrapAdmin()
    await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => {
      state.storage.sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', '')")
    })
    const signup = (password: string) => call('/api/auth/register', { method: 'POST', body: { username: 'sari', password } })
    expect((await signup(PASSWORD)).status).toBe(400)
    const created = await signup(PIN)
    expect(created.status).toBe(200)
    expect(await created.json()).toMatchObject({ user: { role: 'member' } })
  })

  it('allows fewer wrong guesses per name than a password, from all clients together', async () => {
    const { cookie } = await bootstrapAdmin()
    await officer(cookie)
    for (let i = 0; i < 10; i++) expect((await login('budi', '000000', `10.0.0.${i}`)).status).toBe(401)
    expect((await login('budi', TEMPORARY, '10.0.1.1')).status).toBe(429)
    expect((await login('owner', PASSWORD, '10.0.1.2')).status).toBe(200)
  })
})
