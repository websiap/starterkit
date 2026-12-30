import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, PASSWORD as OWNER_PASSWORD } from '../../../tests/helpers'
import { NO_PASSWORD } from '@/features/auth/server'
import type { CreateInvitationsResult, IssuedInvitation } from './contract'
import { api, joinAs, PASSWORD, type Session } from './test-kit'

// The starter's setting `auth.confirmAdminChanges` in Ruang Tim's own account code: an open admin session alone must not
// open an admin account (a role, a password, or an invitation link for an Administrator).

const own = { current_password: OWNER_PASSWORD }
const WRONG = 'Wrong-password-123!'
const sql = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
const accounts = () => sql(sql => [
  sql.exec('SELECT id, role, active, password_hash, must_change_password FROM users ORDER BY id').toArray(),
  sql.exec('SELECT user_id, role FROM rt_members ORDER BY user_id').toArray(),
  sql.exec('SELECT id, token_hash, role, revoked_at FROM rt_invitations ORDER BY id').toArray(),
])
const login = (username: string, password: string) => call('/api/auth/login', { method: 'POST', body: { username, password } })
const turnOff = (who: Session) => api(who, '/api/admin/settings/auth', 'PUT', { changes: { 'auth.confirmAdminChanges': false }, ...own })

const invite = (who: Session, email: string, role: string, more: object = {}) => api<CreateInvitationsResult & { error?: string }>(who, '/api/ruangtim/invitations', 'POST', { text: email, role, ...more })
const resend = (who: Session, id: number, more: object = {}) => api<IssuedInvitation & { error?: string }>(who, `/api/ruangtim/invitations/${id}/resend`, 'POST', more)
const change = (who: Session, id: number, body: object) => api(who, `/api/admin/ruangtim/members/${id}`, 'PATCH', body)
const reset = (who: Session, id: number, more: object = {}) => api<{ password: string; error?: string }>(who, `/api/admin/ruangtim/members/${id}/password`, 'POST', more)
const transfer = (who: Session, userId: number, more: object = {}) => api(who, '/api/admin/ruangtim/transfer', 'POST', { userId, ...more })

let owner: Session, admin: Session, manager: Session, member: Session
let adminInvitation: number

beforeEach(async () => {
  const { cookie, user } = await bootstrapAdmin('rina')
  owner = { cookie, id: user.id, name: 'Rina' }
  admin = await joinAs(cookie, 'ade@example.test', 'admin', 'Ade')
  manager = await joinAs(cookie, 'mira@example.test', 'manager', 'Mira')
  member = await joinAs(cookie, 'budi@example.test', 'member', 'Budi')
  adminInvitation = (await invite(owner, 'calon@example.test', 'admin', own)).body.created[0]!.id
})

/** Every way to an admin account, as the owner. The transfer comes last: afterwards the owner is Administrator. */
const actions: [string, (more: object) => Promise<{ status: number; body: { error?: string } }>, number][] = [
  ['another admin\'s password', more => reset(owner, admin.id, more), 200],
  ['Administrator for a member', more => change(owner, member.id, { role: 'admin', ...more }), 200],
  ['an invitation as Administrator', more => invite(owner, 'baru@example.test', 'admin', more), 201],
  ['a new link for an Administrator\'s invitation', more => resend(owner, adminInvitation, more), 200],
  ['Super User for somebody who is no Administrator', more => transfer(owner, manager.id, more), 200],
]

describe('auth.confirmAdminChanges in Ruang Tim', () => {
  it.each(actions)('on: %s needs the acting admin\'s own password, and changes nothing without it', async (_, act, done) => {
    const before = await accounts()
    expect(await act({})).toEqual({ status: 400, body: { error: 'Isi kata sandimu untuk melanjutkan.' } })
    expect(await act({ current_password: WRONG })).toEqual({ status: 400, body: { error: 'Kata sandimu salah.' } })
    expect(await accounts()).toEqual(before)
    expect((await act(own)).status).toBe(done)
    expect(await accounts()).not.toEqual(before)
  })

  it.each(actions)('off: %s asks for nothing', async (_, act, done) => {
    expect((await turnOff(owner)).status).toBe(200)
    expect((await act({})).status).toBe(done)
  })

  it('on: asks nothing for what opens no admin account', async () => {
    expect((await reset(owner, member.id)).status).toBe(200)
    expect((await reset(owner, manager.id)).status).toBe(200)
    for (const body of [{ role: 'manager' }, { role: 'contributor' }, { active: false }, { active: true }]) {
      expect((await change(owner, member.id, body)).status, JSON.stringify(body)).toBe(200)
    }
    const invited = await invite(owner, 'baru@example.test', 'manager')
    expect(invited.status).toBe(201)
    expect((await resend(owner, invited.body.created[0]!.id)).status).toBe(200)
    for (const body of [{ active: false }, { active: true }, { role: 'admin' }]) {
      expect((await change(owner, admin.id, body)).status, JSON.stringify(body)).toBe(200)
    }
    // Both already have an admin account.
    admin = { ...admin, cookie: cookieOf(await login('ade@example.test', PASSWORD)) }
    expect((await transfer(owner, admin.id)).status).toBe(200)
    expect((await change(admin, owner.id, { role: 'member' })).status).toBe(200)
  })

  it('checks the password of the admin who acts, not the Super User\'s', async () => {
    expect((await change(admin, member.id, { role: 'admin', ...own })).status).toBe(400)
    expect((await change(admin, member.id, { role: 'admin', current_password: PASSWORD })).status).toBe(200)
  })

  it('refuses what a person may not do before it asks for a password', async () => {
    for (const who of [manager, member]) {
      const before = await accounts()
      const mine = { current_password: PASSWORD }
      for (const [name, answer] of [
        ['password', await reset(who, admin.id, mine)], ['role', await change(who, member.id, { role: 'admin', ...mine })],
        ['transfer', await transfer(who, member.id, mine)], ['invitation', await invite(who, 'baru@example.test', 'admin', mine)],
      ] as const) expect(answer.status, name).toBe(403)
      expect(await accounts()).toEqual(before)
    }
    expect((await transfer(admin, member.id)).status).toBe(403)
    expect((await reset(admin, owner.id)).status).toBe(403)
    expect(await sql(sql => sql.exec("SELECT 1 FROM auth_attempts WHERE key LIKE 'confirm:%'").toArray().length)).toBe(0)
  })

  it('gives a demoted admin no new link for an Administrator they invited before, whatever the setting', async () => {
    const sent = (await invite(admin, 'teman@example.test', 'admin', { current_password: PASSWORD })).body.created[0]!
    expect((await change(owner, admin.id, { role: 'manager' })).status).toBe(200)
    expect((await resend(admin, sent.id, { current_password: PASSWORD })).status).toBe(403)
    expect((await turnOff(owner)).status).toBe(200)
    expect((await resend(admin, sent.id)).status).toBe(403)
    expect((await api(admin, `/api/ruangtim/invitations/${sent.id}`, 'DELETE')).status).toBe(200)
  })

  it('counts wrong passwords per session together with the starter\'s, until the owner signs in again', async () => {
    const wrong = { current_password: WRONG }
    expect((await change(owner, member.id, { role: 'admin', ...wrong })).status).toBe(400)
    expect((await reset(owner, admin.id, wrong)).status).toBe(400)
    expect((await invite(owner, 'baru@example.test', 'admin', wrong)).status).toBe(400)
    for (let i = 0; i < 2; i++) expect((await api(owner, '/api/auth/password', 'POST', { currentPassword: WRONG, newPassword: 'Another-password-123!' })).status).toBe(400)
    for (const [name, act] of actions) expect((await act(own)).status, name).toBe(429)
    expect((await reset(owner, member.id)).status).toBe(200)
    owner = { ...owner, cookie: cookieOf(await login('rina@example.test', OWNER_PASSWORD)) }
    expect((await reset(owner, admin.id, own)).status).toBe(200)
  })

  it('tells an admin without a password how to get one', async () => {
    await sql(sql => { sql.exec('UPDATE users SET password_hash = ? WHERE id = ?', NO_PASSWORD, owner.id) })
    for (const [name, act] of actions) {
      expect(await act(own), name).toMatchObject({ status: 403, body: { error: expect.stringContaining('belum punya kata sandi') } })
    }
  })
})
