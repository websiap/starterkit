import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { NO_PASSWORD } from '@/features/auth/server'
import { accountSession, bootstrapAdmin, call, cookieOf, PASSWORD } from '../../../tests/helpers'
import type { AuthUser } from '@/features/auth/contract'
import client, { getSessionMembership, setSessionMembership } from './client'
import type { OrgGroup, OrgMember, OrgMembership } from './contract'
import { setMemberRole } from './server'

async function loginAs(username: string, password: string) {
  const res = await call('/api/auth/login', { method: 'POST', body: { username, password } })
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`)
  return cookieOf(res)
}

async function createMember(adminCookie: string, username: string) {
  const cookie = await accountSession(adminCookie, username, 'member')
  const me = await (await call('/api/alurkerja/me', { cookie })).json<OrgMembership>()
  return { id: me.userId, cookie }
}

describe('AlurKerja Phase 0 — org roles & groups (TC-01)', () => {
  it('renders AlurKerja public landing page', async () => {
    const res = await call('/', { headers: { 'Content-Type': 'text/html' } })
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('AlurKerja')
    expect(html).toContain('SOP &amp; ALUR KERJA TIM')
  })

  it('assigns builder/user/guest roles, blocks demoting last active admin, and protects admin APIs', async () => {
    const { cookie: adminCookie, user: admin } = await bootstrapAdmin('boss')
    const member = await createMember(adminCookie, 'rina')

    // Non-admin cannot access org admin endpoints
    expect((await call('/api/admin/alurkerja/members', { cookie: member.cookie })).status).toBe(403)
    expect((await call(`/api/admin/alurkerja/members/${member.id}`, {
      method: 'PATCH',
      cookie: member.cookie,
      body: { orgRole: 'builder' },
    })).status).toBe(403)

    // Default membership for member is 'user'
    const meBefore = await call('/api/alurkerja/me', { cookie: member.cookie })
    expect(meBefore.status).toBe(200)
    expect(await meBefore.json<OrgMembership>()).toMatchObject({ userId: member.id, orgRole: 'user', groupIds: [] })

    // Admin assigns builder and guest roles
    const toBuilder = await call(`/api/admin/alurkerja/members/${member.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { orgRole: 'builder' },
    })
    expect(toBuilder.status).toBe(200)
    expect((await toBuilder.json<OrgMember>()).orgRole).toBe('builder')

    const toGuest = await call(`/api/admin/alurkerja/members/${member.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { orgRole: 'guest' },
    })
    expect(toGuest.status).toBe(200)
    expect((await toGuest.json<OrgMember>()).orgRole).toBe('guest')

    // Last active admin cannot be demoted
    const demoteLast = await call(`/api/admin/alurkerja/members/${admin.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { orgRole: 'user' },
    })
    expect(demoteLast.status).toBe(400)
    expect((await demoteLast.json<{ error: string }>()).error).toBe('Admin aktif terakhir tidak dapat diturunkan perannya.')

    // Promote second user to admin (revokes its member session) -> log back in -> first admin can now be demoted (and loses its session)
    const promote = await call(`/api/admin/alurkerja/members/${member.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { orgRole: 'admin', current_password: PASSWORD },
    })
    expect(promote.status).toBe(200)
    expect((await promote.json<OrgMember>()).starterRole).toBe('admin')
    expect((await call('/api/alurkerja/me', { cookie: member.cookie })).status).toBe(401)

    const secondAdminCookie = await loginAs('rina', 'Permanent-member-123!')
    const demoteFirst = await call(`/api/admin/alurkerja/members/${admin.id}`, {
      method: 'PATCH',
      cookie: secondAdminCookie,
      body: { orgRole: 'user' },
    })
    expect(demoteFirst.status).toBe(200)
    expect((await call('/api/admin/alurkerja/members', { cookie: adminCookie })).status).toBe(401)

    // Re-login as demoted user works as 'user'
    const demotedCookie = await loginAs('boss', PASSWORD)
    expect((await (await call('/api/alurkerja/me', { cookie: demotedCookie })).json<OrgMembership>()).orgRole).toBe('user')
  })

  describe('making somebody an admin (auth.confirmAdminChanges, TC-21)', () => {
    const setRole = (cookie: string, id: number, orgRole: string, more: object = {}) =>
      call(`/api/admin/alurkerja/members/${id}`, { method: 'PATCH', cookie, body: { orgRole, ...more } })
    const own = { current_password: PASSWORD }
    const errorOf = async (res: Response) => [res.status, (await res.json<{ error: string }>()).error]
    const sql = <R>(run: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => run(state.storage.sql))
    const rows = () => sql((db) => [db.exec('SELECT id, role FROM users ORDER BY id').toArray(), db.exec('SELECT user_id, org_role FROM ak_memberships ORDER BY user_id').toArray()])

    it('refuses without the right password and changes nothing, the session of the member included', async () => {
      const { cookie } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      await setRole(cookie, member.id, 'builder')
      const before = await rows()
      expect(await errorOf(await setRole(cookie, member.id, 'admin'))).toEqual([400, 'Isi kata sandi Anda untuk melanjutkan.'])
      expect(await errorOf(await setRole(cookie, member.id, 'admin', { current_password: 'Wrong-password-123!' }))).toEqual([400, 'Kata sandi Anda salah.'])
      expect((await setRole(cookie, member.id, 'admin', { current_password: 7 })).status).toBe(400)
      expect(await rows()).toEqual(before)
      expect((await call('/api/alurkerja/me', { cookie: member.cookie })).status).toBe(200)
    })

    it('does it with the password, for an inactive account too', async () => {
      const { cookie } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      expect((await call(`/api/admin/users/${member.id}`, { method: 'PUT', cookie, body: { active: false } })).status).toBe(200)
      expect((await setRole(cookie, member.id, 'admin')).status).toBe(400)
      const done = await setRole(cookie, member.id, 'admin', own)
      expect(done.status).toBe(200)
      expect(await done.json<OrgMember>()).toMatchObject({ orgRole: 'admin', starterRole: 'admin' })
    })

    it('asks nothing for other roles, for an admin who stays one, or for an admin who stops being one', async () => {
      const { cookie } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      for (const role of ['builder', 'guest', 'user']) expect((await setRole(cookie, member.id, role)).status, role).toBe(200)
      expect((await setRole(cookie, member.id, 'admin', own)).status).toBe(200)
      expect((await setRole(cookie, member.id, 'admin')).status).toBe(200)
      expect((await setRole(cookie, member.id, 'builder')).status).toBe(200)
      expect((await setRole(cookie, 9999, 'admin')).status).toBe(404)
    })

    it('asks nothing while the setting is off', async () => {
      const { cookie } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      expect((await call('/api/admin/settings/auth', { method: 'PUT', cookie, body: { changes: { 'auth.confirmAdminChanges': false }, ...own } })).status).toBe(200)
      expect((await setRole(cookie, member.id, 'admin')).status).toBe(200)
    })

    it('stops after five wrong passwords in a session, and refuses an admin without a password', async () => {
      const { cookie, user } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      for (let i = 0; i < 5; i++) expect((await setRole(cookie, member.id, 'admin', { current_password: 'Wrong-password-123!' })).status).toBe(400)
      expect((await setRole(cookie, member.id, 'admin', own)).status).toBe(429)
      expect((await setRole(cookie, member.id, 'builder')).status).toBe(200)
      await sql((db) => { db.exec('UPDATE users SET password_hash = ? WHERE id = ?', NO_PASSWORD, user.id) })
      expect((await setRole(cookie, member.id, 'admin', own)).status).toBe(403)
    })

    it('refuses an account that waits for its first Google login, and allows it other roles', async () => {
      const { cookie } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      await sql((db) => { db.exec("INSERT INTO auth_google_waiting (user_id, email) VALUES (?, 'rina@example.test')", member.id) })
      expect(await errorOf(await setRole(cookie, member.id, 'admin', own))).toEqual([409, 'Akun ini masih menunggu login Google pertama. Ubah perannya setelah orangnya masuk.'])
      expect((await rows())[0]).toContainEqual({ id: member.id, role: 'member' })
      expect((await setRole(cookie, member.id, 'builder')).status).toBe(200)
      await sql((db) => { db.exec('DELETE FROM auth_google_waiting') })
      expect((await setRole(cookie, member.id, 'admin', own)).status).toBe(200)
    })

    it('checks the session again in the write: one that ended during the password check changes nothing', async () => {
      const { cookie } = await bootstrapAdmin('boss')
      const member = await createMember(cookie, 'rina')
      const token = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1))
      const result = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), async (_, state) => {
        const db = state.storage.sql
        // The password check reserves its attempt just before it waits for the hash: end the session from there.
        db.exec("CREATE TRIGGER end_session AFTER INSERT ON auth_attempts WHEN NEW.key LIKE 'confirm:%' BEGIN DELETE FROM auth_sessions; END")
        return setMemberRole(state.storage, env.AUTH_PEPPER, token, member.id, 'admin', PASSWORD)
      })
      expect(result).toMatchObject({ ok: false, status: 401 })
      expect((await rows())[0]).toContainEqual({ id: member.id, role: 'member' })
    })
  })

  it('supports group CRUD, unique name check, and reflects groupIds in /api/alurkerja/me', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('lead')
    const staff = await createMember(adminCookie, 'dimas')

    const created = await call('/api/admin/alurkerja/groups', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'IT Support', description: 'Tim perangkat dan akses', memberIds: [staff.id] },
    })
    expect(created.status).toBe(201)
    const group = await created.json<OrgGroup>()
    expect(group.memberIds).toEqual([staff.id])

    // Duplicate group name rejected (case-insensitive)
    const dup = await call('/api/admin/alurkerja/groups', {
      method: 'POST',
      cookie: adminCookie,
      body: { name: 'it support', description: '', memberIds: [] },
    })
    expect(dup.status).toBe(400)
    expect((await dup.json<{ error: string }>()).error).toBe('Nama grup sudah digunakan.')

    // Member sees group membership
    const me = await (await call('/api/alurkerja/me', { cookie: staff.cookie })).json<OrgMembership>()
    expect(me.groupIds).toEqual([group.id])

    // Update group
    const updated = await call(`/api/admin/alurkerja/groups/${group.id}`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { name: 'IT & Keamanan', description: 'Operasional IT', memberIds: [] },
    })
    expect(updated.status).toBe(200)
    expect((await updated.json<OrgGroup>())).toMatchObject({ name: 'IT & Keamanan', memberIds: [] })

    // Delete group
    expect((await call(`/api/admin/alurkerja/groups/${group.id}`, { method: 'DELETE', cookie: adminCookie })).status).toBe(200)
    expect((await call(`/api/admin/alurkerja/groups/${group.id}`, { method: 'DELETE', cookie: adminCookie })).status).toBe(404)

    // Cache reflects deleted group immediately
    const meAfterDelete = await (await call('/api/alurkerja/me', { cookie: staff.cookie })).json<OrgMembership>()
    expect(meAfterDelete.groupIds).toEqual([])
  })

  it('syncs ak_memberships and invalidates cache when starter /api/admin/users updates role', async () => {
    const { cookie: adminCookie } = await bootstrapAdmin('owner')
    const staff = await createMember(adminCookie, 'nadia')

    // Set staff to builder and warm the DO membership cache
    expect((await call(`/api/admin/alurkerja/members/${staff.id}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { orgRole: 'builder' },
    })).status).toBe(200)
    expect((await (await call('/api/alurkerja/me', { cookie: staff.cookie })).json<OrgMembership>()).orgRole).toBe('builder')

    // Promote to admin through starter /api/admin/users/:id -> afterWrite syncs ak_memberships to 'admin'
    expect((await call(`/api/admin/users/${staff.id}`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { role: 'admin', current_password: PASSWORD },
    })).status).toBe(200)
    const promotedCookie = await loginAs('nadia', 'Permanent-member-123!')
    expect((await (await call('/api/alurkerja/me', { cookie: promotedCookie })).json<OrgMembership>()).orgRole).toBe('admin')

    // Demote back to member through starter /api/admin/users/:id -> becomes 'user', not stale 'builder'
    expect((await call(`/api/admin/users/${staff.id}`, {
      method: 'PUT',
      cookie: adminCookie,
      body: { role: 'member' },
    })).status).toBe(200)
    const demotedCookie = await loginAs('nadia', 'Permanent-member-123!')
    expect((await (await call('/api/alurkerja/me', { cookie: demotedCookie })).json<OrgMembership>()).orgRole).toBe('user')
  })

  it('resolves org role labels, hides /app/mcp from guest, and clears membership on logout', async () => {
    const fakeUser = (id: number, role: 'admin' | 'member'): AuthUser => ({
      id,
      username: `u${id}`,
      role,
      must_change_password: false,
      active: true,
      created_at: '2026-12-20T00:00:00.000Z',
    })

    const guest = fakeUser(10, 'member')
    setSessionMembership({ userId: 10, orgRole: 'guest', groupIds: [] })
    expect(client.roleLabel?.(guest)).toBe('Tamu')
    expect(client.navVisible?.(guest, '/app/mcp')).toBe(false)
    expect(client.navVisible?.(guest, '/app/library')).toBe(false)
    expect(client.navVisible?.(guest, '/app/pages')).toBe(false)
    expect(client.navVisible?.(guest, '/app/automations')).toBe(false)
    expect(client.navVisible?.(guest, '/app')).toBe(true)
    expect(client.navVisible?.(guest, '/app/runs')).toBe(true)

    const builder = fakeUser(11, 'member')
    setSessionMembership({ userId: 11, orgRole: 'builder', groupIds: [1] })
    expect(client.roleLabel?.(builder)).toBe('Penyusun')
    expect(client.navVisible?.(builder, '/app/mcp')).toBe(true)
    expect(client.navVisible?.(builder, '/app/automations')).toBe(true)

    const admin = fakeUser(1, 'admin')
    expect(client.roleLabel?.(admin)).toBe('Admin')
    expect(client.navVisible?.(admin, '/app/mcp')).toBe(true)

    expect(await client.logout?.(builder, async () => false)).toBe(false)
    expect(getSessionMembership()?.userId).toBe(11)
    expect(await client.logout?.(builder, async () => true)).toBe(true)
    expect(getSessionMembership()).toBeNull()
  })
})
