import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { you } from '@/app.config'
import { registry } from '@/features/settings/registry'
import { NO_PASSWORD } from '@/features/auth/server'
import { MULTIPLE_ADMINS, PASSWORD, STARTER_ACCOUNTS, bootstrapAdmin, call, roleChange, secretOf } from '../../../tests/helpers'

// The setting `auth.confirmAdminChanges`: an open admin session alone must not open an admin account of its holder's choice.
const KEY = 'auth.confirmAdminChanges'
const ANOTHER = 'Another-password-123!'
const offered = !registry.fixed.has(KEY) && registry.settings[KEY].default === true

const add = (cookie: string, username: string, role: 'admin' | 'member', more: object = {}) =>
  call('/api/admin/users', { method: 'POST', cookie, body: { username, password: secretOf(role), role, ...more } })
const update = (cookie: string, id: number, body: object) => call(`/api/admin/users/${id}`, { method: 'PUT', cookie, body })
const save = (cookie: string, value: boolean | null, more: object = {}) =>
  call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { [KEY]: value }, ...more } })
const login = (username: string, password: string) => call('/api/auth/login', { method: 'POST', body: { username, password } })
const own = { current_password: PASSWORD }
const sql = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
const users = () => sql(sql => sql.exec('SELECT id, role, active, password_hash FROM users ORDER BY id').toArray())

async function world() {
  const { cookie, user } = await bootstrapAdmin()
  const idOf = async (response: Response) => (await response.json<{ user: { id: number } }>()).user.id
  const member = await idOf(await add(cookie, 'budi', 'member'))
  const admin = await idOf(await add(cookie, 'kedua', 'admin', own))
  return { cookie, me: user.id, member, admin }
}

describe.skipIf(!STARTER_ACCOUNTS || !MULTIPLE_ADMINS || !offered)('auth.confirmAdminChanges', () => {
  it('on: refuses each way to an admin account without the right password of the acting admin, and changes nothing', async () => {
    const { cookie, me, member, admin } = await world()
    const before = await users()
    const { current_password: _, ...promotion } = roleChange('admin')
    const actions: [string, (more: object) => Promise<Response>][] = [
      ['own password', more => update(cookie, me, { password: ANOTHER, ...more })],
      ['another admin\'s password', more => update(cookie, admin, { password: ANOTHER, ...more })],
      ['another admin\'s password while demoting', more => update(cookie, admin, { role: 'member', password: secretOf('member', ANOTHER), ...more })],
      ['admin role', more => update(cookie, member, { ...promotion, ...more })],
      ['admin role with a password', more => update(cookie, member, { role: 'admin', password: ANOTHER, ...more })],
      ['new admin', more => add(cookie, 'ketiga', 'admin', more)],
    ]
    for (const [name, act] of actions) {
      expect((await act({})).status, name).toBe(400)
      await sql(sql => sql.exec("DELETE FROM auth_attempts WHERE key LIKE 'confirm:%'"))
      const wrong = await act({ current_password: ANOTHER })
      expect([wrong.status, (await wrong.json<{ error: string }>()).error], name).toEqual([400, you('Kata sandi Anda salah.', 'Kata sandimu salah.')])
      expect(await users(), name).toEqual(before)
    }
  })

  it('on: does each of them with the password', async () => {
    const { cookie, me, member, admin } = await world()
    expect((await update(cookie, admin, { password: ANOTHER, ...own })).status).toBe(200)
    expect((await login('kedua', ANOTHER)).status).toBe(200)
    expect((await update(cookie, member, roleChange('admin'))).status).toBe(200)
    expect((await add(cookie, 'ketiga', 'admin', own)).status).toBe(201)
    expect((await update(cookie, me, { password: ANOTHER, ...own })).status).toBe(200)
    expect((await login('owner', ANOTHER)).status).toBe(200)
  })

  it('on: asks nothing for a member, a name, or access', async () => {
    const { cookie, member, admin } = await world()
    for (const body of [{ password: secretOf('member', ANOTHER) }, { display_name: 'Budi' }, { active: false }, { active: true }, { role: 'member' }]) {
      expect((await update(cookie, member, body)).status, JSON.stringify(body)).toBe(200)
    }
    for (const body of [{ display_name: 'Kedua' }, { active: false }, { active: true }, { role: 'admin' }]) {
      expect((await update(cookie, admin, body)).status, JSON.stringify(body)).toBe(200)
    }
    expect((await update(cookie, member, own)).status).toBe(400) // nothing to change
  })

  it('off: asks for nothing, as before the setting existed', async () => {
    const { cookie, me, member, admin } = await world()
    expect((await save(cookie, false, own)).status).toBe(200)
    expect((await update(cookie, admin, { password: ANOTHER })).status).toBe(200)
    const { current_password: _, ...promotion } = roleChange('admin')
    expect((await update(cookie, member, promotion)).status).toBe(200)
    expect((await add(cookie, 'ketiga', 'admin')).status).toBe(201)
    expect((await update(cookie, me, { password: ANOTHER })).status).toBe(200)
  })

  it('asks for the password to turn it off, not to turn it on or to save other settings', async () => {
    const { cookie } = await bootstrapAdmin()
    const value = async () => (await (await call('/api/auth/settings')).json<Record<string, unknown>>())[KEY]
    expect((await save(cookie, false)).status).toBe(400)
    expect((await save(cookie, false, { current_password: ANOTHER })).status).toBe(400)
    expect(await value()).toBe(true)
    expect((await save(cookie, true)).status).toBe(200)
    expect((await call('/api/admin/settings/site', { method: 'PUT', cookie, body: { changes: { 'site.title': 'Uji' } } })).status).toBe(200)
    expect((await save(cookie, false, own)).status).toBe(200)
    expect(await value()).toBe(false)
    expect((await save(cookie, false)).status).toBe(200) // already off
    expect((await save(cookie, null)).status).toBe(200) // back to the default: on
    expect(await value()).toBe(true)
  })

  it('limits wrong passwords per session, so the owner signs in again and goes on', async () => {
    const { cookie, admin } = await world()
    for (let i = 0; i < 5; i++) expect((await update(cookie, admin, { password: ANOTHER, current_password: 'Wrong-password-123!' })).status).toBe(400)
    expect((await update(cookie, admin, { password: ANOTHER, ...own })).status).toBe(429)
    expect((await save(cookie, false, own)).status).toBe(429)
    const again = (await login('owner', PASSWORD)).headers.get('set-cookie')!.split(';')[0]!
    expect((await update(again, admin, { password: ANOTHER, ...own })).status).toBe(200)
  })

  it('tells an admin without a password how to get one, and lets another admin set it', async () => {
    const { cookie, me, admin } = await world()
    const other = (await login('kedua', PASSWORD)).headers.get('set-cookie')!.split(';')[0]!
    await sql(sql => { sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', NO_PASSWORD, me); sql.exec('UPDATE users SET must_change_password = 0 WHERE id = ?', admin) })
    for (const current_password of [undefined, PASSWORD, NO_PASSWORD]) {
      const refused = await update(cookie, me, { password: ANOTHER, current_password })
      expect([refused.status, (await refused.json<{ error: string }>()).error]).toEqual([403, expect.stringContaining('belum punya kata sandi')])
    }
    expect((await update(other, me, { password: ANOTHER, ...own })).status).toBe(200)
    expect((await login('owner', ANOTHER)).status).toBe(200)
  })
})
