import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LOGIN, PROJECT, roleLabel } from '@/app.config'
import { definePlugin } from '@/server/plugin'
import { plugins } from '@/server/plugins'
import type { AuthUser } from './contract'
import { NO_PASSWORD, addSession, insertAccount, loginValue, sessionHash } from './server'
import { MULTIPLE_ADMINS, PASSWORD, accountSession, bootstrapAdmin, call, loginName, secretOf } from '../../../tests/helpers'

// ProjectConfig `deleteOwnAccount`, whatever this project sets.
const own = PROJECT.deleteOwnAccount
beforeEach(() => { PROJECT.deleteOwnAccount = true })
afterEach(() => { if (own === undefined) delete PROJECT.deleteOwnAccount; else PROJECT.deleteOwnAccount = own })

const MEMBER_PASSWORD = secretOf('member', 'Permanent-member-123!') // what accountSession leaves an account with
const sql = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
const me = async (cookie: string) => (await (await call('/api/auth/me', { cookie })).json<{ user: AuthUser | null }>()).user
const exists = (id: number) => sql(sql => sql.exec('SELECT 1 FROM users WHERE id = ?', id).toArray().length === 1)
const remove = (cookie: string, body: object, headers = {}) => call('/api/auth/account', { method: 'DELETE', cookie, body, headers })
const errorOf = async (response: Response) => (await response.json<{ error: string }>()).error

/** A member without a password, as Google or a plugin's own login makes it, signed in on `devices` devices. */
async function passwordless(admin: string, name = 'ani', devices = 1, role: 'member' | 'admin' = 'member') {
  const tokens = Array.from({ length: devices }, () => [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join(''))
  const hashes = await Promise.all(tokens.map(token => sessionHash(token)))
  const id = await sql(sql => {
    const created = insertAccount(sql, loginValue(loginName(name))!, NO_PASSWORD, role, false)
    if ('error' in created) throw new Error(created.error)
    for (const hash of hashes) addSession(sql, created.user.id, hash!)
    return created.user.id
  })
  return { id, cookies: tokens.map(token => `${admin.split('=')[0]}=${token}`) }
}

describe('without ProjectConfig deleteOwnAccount', () => {
  it('refuses on the server, whatever is sent', async () => {
    delete PROJECT.deleteOwnAccount
    const { cookie } = await bootstrapAdmin()
    const { id, cookies } = await passwordless(cookie)
    expect((await remove(cookies[0]!, { id, confirm: 'HAPUS' })).status).toBe(404)
    expect(await exists(id)).toBe(true)
    expect(await me(cookies[0]!)).toMatchObject({ id })
  })
})

describe('ProjectConfig deleteOwnAccount', () => {
  it('deletes an account without a password by the word alone, on every device, and signs out', async () => {
    const { cookie: admin, user: owner } = await bootstrapAdmin()
    const { id, cookies } = await passwordless(admin, 'ani', 2)
    const other = await passwordless(admin, 'budi')
    const response = await remove(cookies[0]!, { id, confirm: 'HAPUS' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })
    expect(response.headers.get('set-cookie')).toMatch(/_session=;.*Max-Age=0/)
    expect(await exists(id)).toBe(false)
    for (const cookie of cookies) expect(await me(cookie)).toBeNull()
    expect(await sql(sql => sql.exec('SELECT 1 FROM auth_sessions WHERE user_id = ?', id).toArray())).toEqual([])
    // Nobody else's.
    expect(await me(other.cookies[0]!)).toMatchObject({ id: other.id })
    expect(await exists(owner.id)).toBe(true)
  })

  it('asks for the password of an account that has one, with a limit', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const cookie = await accountSession(admin, 'citra')
    const { id } = (await me(cookie))!
    for (const password of [undefined, '', 'Salah-sekali-123!', 12]) {
      const response = await remove(cookie, { id, confirm: 'HAPUS', password })
      expect(response.status, String(password)).toBe(400)
      expect(await errorOf(response)).toMatch(/salah/)
    }
    expect(await exists(id)).toBe(true)
    expect((await remove(cookie, { id, confirm: 'HAPUS', password: MEMBER_PASSWORD })).status).toBe(200)
    expect(await exists(id)).toBe(false)

    const guessed = await accountSession(admin, 'dodi')
    const dodi = (await me(guessed))!.id
    for (let n = 0; n < 5; n++) expect((await remove(guessed, { id: dodi, confirm: 'HAPUS', password: 'Salah-sekali-123!' })).status).toBe(400)
    expect((await remove(guessed, { id: dodi, confirm: 'HAPUS', password: MEMBER_PASSWORD })).status).toBe(429)
    expect(await exists(dodi)).toBe(true)
  })

  it('does not ask for a password that no longer signs in (Google-only members)', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const cookie = await accountSession(admin, 'citra')
    const { id } = (await me(cookie))!
    await sql(sql => { sql.exec("INSERT INTO settings (key, value, updated_at) VALUES ('auth.loginMode', '\"google-only\"', '')") })
    expect((await remove(cookie, { id, confirm: 'HAPUS' })).status).toBe(200)
    expect(await exists(id)).toBe(false)
  })

  it('needs a session, this site, the word, and the account the page showed', async () => {
    const { cookie: admin, user: owner } = await bootstrapAdmin()
    const { id, cookies: [cookie] } = await passwordless(admin)
    expect((await remove('', { id, confirm: 'HAPUS' })).status).toBe(401)
    expect((await remove(cookie!, { id, confirm: 'HAPUS' }, { Origin: 'http://evil.example' })).status).toBe(403)
    for (const confirm of [undefined, '', 'hapus', true]) expect((await remove(cookie!, { id, confirm })).status, String(confirm)).toBe(400)
    for (const wrong of [undefined, owner.id, String(id)]) expect((await remove(cookie!, { id: wrong, confirm: 'HAPUS' })).status, String(wrong)).toBe(409)
    expect((await call('/api/auth/account', { method: 'DELETE', cookie })).status).toBe(400)
    expect(await exists(id)).toBe(true)
    expect(await exists(owner.id)).toBe(true)
  })

  it('refuses an account that must still change its temporary password', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const { id, cookies: [cookie] } = await passwordless(admin)
    await sql(sql => { sql.exec('UPDATE users SET must_change_password = 1 WHERE id = ?', id) })
    expect((await remove(cookie!, { id, confirm: 'HAPUS' })).status).toBe(403)
    expect(await exists(id)).toBe(true)
  })

  it('keeps the last active admin', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const body = { id: user.id, confirm: 'HAPUS', password: PASSWORD }
    expect((await remove(cookie, body)).status).toBe(409)
    if (!MULTIPLE_ADMINS) return
    const second = await passwordless(cookie, 'kedua', 1, 'admin')
    await sql(sql => { sql.exec('UPDATE users SET active = 0 WHERE id = ?', second.id) })
    expect((await remove(cookie, body)).status).toBe(409)
    expect(await exists(user.id)).toBe(true)
    await sql(sql => { sql.exec('UPDATE users SET active = 1 WHERE id = ?', second.id) })
    expect((await remove(cookie, { ...body, password: 'Salah-sekali-123!' })).status).toBe(400)
    expect((await remove(cookie, body)).status).toBe(200)
    expect(await exists(user.id)).toBe(false)
    expect((await remove(second.cookies[0]!, { id: second.id, confirm: 'HAPUS' })).status).toBe(409)
  })

  it('calls every plugin\'s userDeleted, also after one that fails, and not when it is refused', async () => {
    const deleted: string[] = []
    const probes = [
      definePlugin({ name: 'probe-a', userDeleted: async (_, id) => { deleted.push(`a${id}`); throw new Error('R2 is away') } }),
      definePlugin({ name: 'probe-b', userDeleted: async (_, id) => { deleted.push(`b${id}`) } }),
    ]
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    plugins.active.push(...probes)
    try {
      const { cookie: admin } = await bootstrapAdmin()
      const { id, cookies: [cookie] } = await passwordless(admin)
      expect((await remove(cookie!, { id, confirm: 'salah' })).status).toBe(400)
      expect(deleted).toEqual([])
      expect((await remove(cookie!, { id, confirm: 'HAPUS' })).status).toBe(200)
      expect(deleted).toEqual([`a${id}`, `b${id}`])
      expect(log).toHaveBeenCalledOnce()
    } finally {
      for (const probe of probes) plugins.active.splice(plugins.active.indexOf(probe), 1)
      log.mockRestore()
    }
  })

  it('leaves an account that data a feature must keep points at', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const { id, cookies: [cookie] } = await passwordless(admin)
    await sql(sql => { sql.exec('CREATE TABLE kept (user_id INTEGER NOT NULL REFERENCES users(id))'); sql.exec('INSERT INTO kept VALUES (?)', id) })
    const response = await remove(cookie!, { id, confirm: 'HAPUS' })
    expect(response.status).toBe(409)
    expect(await errorOf(response)).toContain(`Hubungi ${roleLabel('admin')}`)
    expect(await me(cookie!)).toMatchObject({ id, username: LOGIN === 'email' ? 'ani@example.test' : 'ani' })
  })
})
