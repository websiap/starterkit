import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf, PASSWORD as OWNER_PASSWORD } from '../../../tests/helpers'
import { LIMITS, type CreateInvitationsResult, type InvitationPreview, type Me, type Member } from './contract'

// Phase 0: the Super User from setup, invitations and joining, Anggota, and each person's settings.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))
const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })
const PASSWORD = 'Rahasia-123'
/** The owner's own password, for what opens an admin account (confirm-admin.test.ts). */
const own = { current_password: OWNER_PASSWORD }

const tokenOf = (link: string) => new URL(link).pathname.split('/').pop()!

async function invite(cookie: string, text: string, role = 'member', roomIds: number[] = []) {
  const response = await call('/api/ruangtim/invitations', { method: 'POST', cookie, body: { text, role, roomIds, ...own } })
  return { status: response.status, body: await response.json<CreateInvitationsResult & { error?: string }>() }
}

/** Invites `email` with `role`, joins, and signs in. */
async function join(ownerCookie: string, email: string, role = 'member', fullName = 'Orang Baru') {
  const { body } = await invite(ownerCookie, email, role)
  const token = tokenOf(body.created[0]!.link)
  const joined = await call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName, password: PASSWORD } })
  expect(joined.status).toBe(201)
  const login = await call('/api/auth/login', { method: 'POST', body: { username: email, password: PASSWORD } })
  expect(login.status).toBe(200)
  const cookie = cookieOf(login)
  const me = await (await call('/api/ruangtim/me', { cookie })).json<Me>()
  return { cookie, id: me.id, me }
}

const me = async (cookie: string) => (await call('/api/ruangtim/me', { cookie })).json<Me>()

describe('setup', () => {
  it('makes the first account the Super User, in HQ', async () => {
    const { cookie } = await bootstrapAdmin('rina.sari')
    const mine = await me(cookie)
    expect(mine).toMatchObject({ role: 'owner', fullName: 'Rina Sari', email: 'rina.sari@example.test', company: { name: 'Ruang Tim', configured: false, people: 1 } })
    expect(mine.rooms).toEqual([expect.objectContaining({ kind: 'hq', member: true })])
  })

  it('names the company and HQ, and sets the time zone; only Pengelolaan may', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/ruangtim/company', { method: 'POST', cookie, body: { name: 'CV Maju Jaya', timeZone: 'Asia/Makassar' } })).status).toBe(200)
    const mine = await me(cookie)
    expect(mine.company).toEqual({ name: 'CV Maju Jaya', timeZone: 'Asia/Makassar', configured: true, people: 1, mail: false, sample: false })
    expect(mine.rooms[0]!.name).toBe('CV Maju Jaya')
    expect((await call('/api/admin/ruangtim/company', { method: 'POST', cookie, body: { name: 'X', timeZone: 'Europe/Paris' } })).status).toBe(400)
    const manager = await join(cookie, 'mira@example.test', 'manager')
    expect((await call('/api/admin/ruangtim/company', { method: 'POST', cookie: manager.cookie, body: { name: 'Y', timeZone: 'Asia/Jakarta' } })).status).toBe(403)
  })

  it('serves / as a redirect to /app and replaces the starter users API', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await html('/')).headers.get('location')).toBe('/app')
    expect(await (await call('/api/admin/users', { cookie })).json()).toMatchObject({ total: 1, items: [expect.objectContaining({ role: 'owner' })] })
    expect((await call('/api/admin/users/1', { method: 'PUT', cookie, body: { role: 'member' } })).status).toBe(404)
    for (const path of ['/app', '/admin', '/admin/anggota']) expect((await html(path, cookie)).status).toBe(200)
  })
})

describe('invitations', () => {
  it('makes one link per line and reports the lines it skipped', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    const { status, body } = await invite(cookie, [
      'Budi Santoso <budi@example.test>',
      'sari@example.test, Sari',
      'BUDI@example.test',
      'bukan email',
      'owner@example.test',
    ].join('\n'), 'manager')
    expect(status).toBe(201)
    expect(body.created.map(i => [i.email, i.fullName, i.role, i.invitedBy])).toEqual([
      ['budi@example.test', 'Budi Santoso', 'manager', 'Owner'],
      ['sari@example.test', 'Sari', 'manager', 'Owner'],
    ])
    expect(body.created[0]!.link).toMatch(/^http:\/\/example\.com\/gabung\/[a-f0-9]{64}$/)
    expect(body.skipped.map(s => s.reason)).toEqual(['Email ini sudah ada di daftar.', 'Tidak ada email yang valid.', 'Email ini sudah punya akun.'])
    const list = await (await call('/api/ruangtim/invitations', { cookie })).json<{ email: string; status: string }[]>()
    expect(list.map(i => [i.email, i.status])).toEqual([['sari@example.test', 'pending'], ['budi@example.test', 'pending']])
  })

  it('refuses more than 15 people, the owner role, and unknown rooms', async () => {
    const { cookie } = await bootstrapAdmin()
    const many = Array.from({ length: 16 }, (_, i) => `p${i}@example.test`).join('\n')
    expect((await invite(cookie, many)).status).toBe(400)
    expect((await invite(cookie, 'a@example.test', 'owner')).status).toBe(400)
    expect((await invite(cookie, 'a@example.test', 'member', [999])).status).toBe(403)
  })

  it('lets a manager invite Kontributor and Anggota only, and members not at all', async () => {
    const { cookie } = await bootstrapAdmin()
    const manager = await join(cookie, 'mira@example.test', 'manager')
    expect((await invite(manager.cookie, 'a@example.test', 'admin')).status).toBe(403)
    expect((await invite(manager.cookie, 'a@example.test', 'manager')).status).toBe(403)
    expect((await invite(manager.cookie, 'a@example.test', 'contributor')).status).toBe(201)
    const member = await join(cookie, 'budi@example.test')
    expect((await invite(member.cookie, 'b@example.test')).status).toBe(403)
    expect((await call('/api/ruangtim/invitations', { cookie: member.cookie })).status).toBe(403)
    // A manager sees and revokes only the invitations they sent.
    await invite(cookie, 'dari-owner@example.test')
    const theirs = await (await call('/api/ruangtim/invitations', { cookie: manager.cookie })).json<{ id: number; email: string }[]>()
    expect(theirs.map(i => i.email)).toEqual(['a@example.test'])
    const all = await (await call('/api/ruangtim/invitations', { cookie })).json<{ id: number; email: string }[]>()
    const ownerInvitation = all.find(i => i.email === 'dari-owner@example.test')!
    expect((await call(`/api/ruangtim/invitations/${ownerInvitation.id}`, { method: 'DELETE', cookie: manager.cookie })).status).toBe(404)
  })

  it('previews the invitation to anyone with the link, and joins once', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    const { body } = await invite(cookie, 'Citra <citra@example.test>', 'contributor')
    const token = tokenOf(body.created[0]!.link)
    const preview = await (await call(`/api/ruangtim/gabung/${token}`)).json<InvitationPreview>()
    expect(preview).toEqual({ company: 'Ruang Tim', invitedBy: 'Owner', email: 'citra@example.test', fullName: 'Citra', role: 'contributor', rooms: [], status: 'pending', hasAccount: false })
    expect((await html(`/gabung/${token}`)).status).toBe(200)

    expect((await call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName: 'Citra Lestari', password: 'pendek' } })).status).toBe(400)
    expect((await call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName: '', password: PASSWORD } })).status).toBe(400)
    const joined = await call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName: 'Citra Lestari', password: PASSWORD } })
    expect(joined.status).toBe(201)
    const hq = (await me(cookie)).rooms[0]!.id
    expect(await joined.json()).toEqual({ email: 'citra@example.test', roomId: hq })
    expect((await call(`/api/ruangtim/gabung/${token}`, { method: 'POST', body: { fullName: 'Lagi', password: PASSWORD } })).status).toBe(410)
    expect((await (await call(`/api/ruangtim/gabung/${token}`)).json<InvitationPreview>()).status).toBe('accepted')

    const login = await call('/api/auth/login', { method: 'POST', body: { username: 'citra@example.test', password: PASSWORD } })
    const citra = await me(cookieOf(login))
    expect(citra).toMatchObject({ role: 'contributor', fullName: 'Citra Lestari', rooms: [expect.objectContaining({ id: hq, member: true })] })
  })

  it('answers 404 for an unknown token, and 410 once revoked or expired', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call(`/api/ruangtim/gabung/${'0'.repeat(64)}`)).status).toBe(404)
    expect((await call('/api/ruangtim/gabung/bukan-token')).status).toBe(404)

    const revoked = (await invite(cookie, 'a@example.test')).body.created[0]!
    expect((await call(`/api/ruangtim/invitations/${revoked.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call(`/api/ruangtim/gabung/${tokenOf(revoked.link)}`, { method: 'POST', body: { fullName: 'A', password: PASSWORD } })).status).toBe(410)

    const expired = (await invite(cookie, 'b@example.test')).body.created[0]!
    await inMain(sql => sql.exec('UPDATE rt_invitations SET expires_at = ? WHERE id = ?', Date.now() - 1, expired.id))
    expect((await (await call(`/api/ruangtim/gabung/${tokenOf(expired.link)}`)).json<InvitationPreview>()).status).toBe('expired')
    const refused = await call(`/api/ruangtim/gabung/${tokenOf(expired.link)}`, { method: 'POST', body: { fullName: 'B', password: PASSWORD } })
    expect(refused.status).toBe(410)
    expect((await refused.json<{ error: string }>()).error).toContain('kedaluwarsa')

    // Resending gives a new link and a new expiry; the old link stops working.
    const resent = await (await call(`/api/ruangtim/invitations/${expired.id}/resend`, { method: 'POST', cookie })).json<{ link: string; status: string }>()
    expect(resent.status).toBe('pending')
    expect((await call(`/api/ruangtim/gabung/${tokenOf(expired.link)}`)).status).toBe(404)
    expect((await call(`/api/ruangtim/gabung/${tokenOf(resent.link)}`, { method: 'POST', body: { fullName: 'B', password: PASSWORD } })).status).toBe(201)
  })

  it('revokes an earlier open invitation when the same email is invited again', async () => {
    const { cookie } = await bootstrapAdmin()
    const first = (await invite(cookie, 'a@example.test')).body.created[0]!
    const second = (await invite(cookie, 'a@example.test', 'manager')).body.created[0]!
    expect((await call(`/api/ruangtim/gabung/${tokenOf(first.link)}`)).status).toBe(200)
    expect((await call(`/api/ruangtim/gabung/${tokenOf(first.link)}`, { method: 'POST', body: { fullName: 'A', password: PASSWORD } })).status).toBe(410)
    expect((await call(`/api/ruangtim/gabung/${tokenOf(second.link)}`, { method: 'POST', body: { fullName: 'A', password: PASSWORD } })).status).toBe(201)
  })
})

describe('roles and Pengelolaan', () => {
  it('derives the starter role: Administrator opens /admin, a Manager does not', async () => {
    const { cookie } = await bootstrapAdmin()
    const admin = await join(cookie, 'adi@example.test', 'admin')
    const manager = await join(cookie, 'mira@example.test', 'manager')
    expect((await html('/admin/anggota', admin.cookie)).status).toBe(200)
    expect((await call('/api/admin/ruangtim/members', { cookie: admin.cookie })).status).toBe(200)
    expect((await html('/admin/anggota', manager.cookie)).headers.get('location')).toBe('/app')
    expect((await call('/api/admin/ruangtim/members', { cookie: manager.cookie })).status).toBe(403)
    const roles = await inMain(sql => sql.exec<{ email: string; role: string }>('SELECT email, role FROM users ORDER BY id').toArray())
    expect(roles.map(r => r.role)).toEqual(['admin', 'admin', 'member'])
  })

  it('lists people with search, role filter, and room counts', async () => {
    const { cookie } = await bootstrapAdmin('owner')
    await join(cookie, 'budi@example.test', 'member', 'Budi')
    await join(cookie, 'mira@example.test', 'manager', 'Mira')
    const all = await (await call('/api/admin/ruangtim/members', { cookie })).json<{ items: Member[]; total: number }>()
    expect(all.items.map(m => [m.fullName, m.role, m.active, m.rooms])).toEqual([['Budi', 'member', true, 0], ['Mira', 'manager', true, 0], ['Owner', 'owner', true, 0]])
    const managers = await (await call('/api/admin/ruangtim/members?role=manager', { cookie })).json<{ items: Member[] }>()
    expect(managers.items.map(m => m.fullName)).toEqual(['Mira'])
    const search = await (await call('/api/admin/ruangtim/members?q=budi%40', { cookie })).json<{ items: Member[] }>()
    expect(search.items.map(m => m.fullName)).toEqual(['Budi'])
  })

  it('changes a role together with the starter role, never the Super User\'s or one\'s own', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const budi = await join(cookie, 'budi@example.test')
    const admin = await join(cookie, 'adi@example.test', 'admin')
    const patch = (who: string, id: number, body: object) => call(`/api/admin/ruangtim/members/${id}`, { method: 'PATCH', cookie: who, body })
    expect((await patch(cookie, budi.id, { role: 'admin', ...own })).status).toBe(200)
    expect(await inMain(sql => sql.exec<{ role: string }>('SELECT role FROM users WHERE id = ?', budi.id).one().role)).toBe('admin')
    expect((await me(budi.cookie)).role).toBe('admin')
    expect((await patch(cookie, budi.id, { role: 'contributor' })).status).toBe(200)
    expect(await inMain(sql => sql.exec<{ role: string }>('SELECT role FROM users WHERE id = ?', budi.id).one().role)).toBe('member')
    expect((await patch(admin.cookie, user.id, { role: 'member' })).status).toBe(403)
    expect((await patch(admin.cookie, admin.id, { role: 'member' })).status).toBe(403)
    expect((await patch(cookie, budi.id, { role: 'owner' })).status).toBe(400)
    expect((await patch(cookie, 999, { role: 'member' })).status).toBe(404)
  })

  it('deactivates (ending sessions), reactivates, and removes people', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const budi = await join(cookie, 'budi@example.test')
    const patch = (body: object) => call(`/api/admin/ruangtim/members/${budi.id}`, { method: 'PATCH', cookie, body })
    expect((await patch({ active: false })).status).toBe(200)
    expect((await call('/api/ruangtim/me', { cookie: budi.cookie })).status).toBe(401)
    expect((await call('/api/auth/login', { method: 'POST', body: { username: 'budi@example.test', password: PASSWORD } })).status).toBe(401)
    expect((await patch({ active: true })).status).toBe(200)
    expect((await call('/api/auth/login', { method: 'POST', body: { username: 'budi@example.test', password: PASSWORD } })).status).toBe(200)
    expect((await call(`/api/admin/ruangtim/members/${user.id}`, { method: 'PATCH', cookie, body: { active: false } })).status).toBe(403)

    expect((await call(`/api/admin/ruangtim/members/${budi.id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM rt_members WHERE user_id = ?', budi.id).toArray().length)).toBe(0)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM rt_room_members WHERE user_id = ?', budi.id).toArray().length)).toBe(0)
    expect((await call(`/api/admin/ruangtim/members/${user.id}`, { method: 'DELETE', cookie })).status).toBe(403)
  })

  it('resets a password to a temporary one that must be changed', async () => {
    const { cookie } = await bootstrapAdmin()
    const budi = await join(cookie, 'budi@example.test')
    const reset = await call(`/api/admin/ruangtim/members/${budi.id}/password`, { method: 'POST', cookie })
    const { password } = await reset.json<{ password: string }>()
    expect(password).toMatch(/^[A-Za-z0-9]{12}$/)
    expect((await call('/api/ruangtim/me', { cookie: budi.cookie })).status).toBe(401)
    const login = await call('/api/auth/login', { method: 'POST', body: { username: 'budi@example.test', password } })
    expect((await login.json<{ user: { must_change_password: boolean } }>()).user.must_change_password).toBe(true)
  })

  it('hands Super User to someone else, who becomes the only owner', async () => {
    const { cookie, user } = await bootstrapAdmin()
    const budi = await join(cookie, 'budi@example.test')
    const admin = await join(cookie, 'adi@example.test', 'admin')
    expect((await call('/api/admin/ruangtim/transfer', { method: 'POST', cookie: admin.cookie, body: { userId: budi.id } })).status).toBe(403)
    expect((await call('/api/admin/ruangtim/transfer', { method: 'POST', cookie, body: { userId: budi.id, ...own } })).status).toBe(200)
    expect((await me(budi.cookie)).role).toBe('owner')
    expect((await me(cookie)).role).toBe('admin')
    const roles = await inMain(sql => sql.exec<{ id: number; role: string }>("SELECT users.id, users.role FROM users WHERE id IN (?, ?)", user.id, budi.id).toArray())
    expect(roles.every(r => r.role === 'admin')).toBe(true)
  })
})

describe('my settings', () => {
  it('updates my name and status', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/ruangtim/me', { method: 'PATCH', cookie, body: { fullName: '  Rina   Sari ', status: 'Cuti sampai Senin' } })).status).toBe(200)
    expect(await me(cookie)).toMatchObject({ fullName: 'Rina Sari', status: 'Cuti sampai Senin' })
    expect((await call('/api/ruangtim/me', { method: 'PATCH', cookie, body: { fullName: '' } })).status).toBe(400)
  })

  it('keeps tips seen, favorites, recent rooms, and the setup checklist', async () => {
    const { cookie } = await bootstrapAdmin()
    const hq = (await me(cookie)).rooms[0]!.id
    const prefs = (body: object) => call('/api/ruangtim/me/prefs', { method: 'PATCH', cookie, body })
    expect((await prefs({ tipSeen: 'welcome' })).status).toBe(200)
    await prefs({ tipSeen: 'welcome' })
    await prefs({ favorite: { roomId: hq, on: true } })
    await prefs({ opened: hq })
    await prefs({ setupDismissed: true })
    expect((await me(cookie)).prefs).toEqual({ tipsSeen: ['welcome'], favorites: [hq], recent: [hq], setupDismissed: true, lastCreate: null, muted: [], textSize: 'normal' })
    expect((await prefs({ favorite: { roomId: 999, on: true } })).status).toBe(404)
    expect((await prefs({ tipSeen: 'BUKAN TIP' })).status).toBe(400)
  })

  it('remembers more recent rooms than the sidebar shows, most recent first', async () => {
    const { cookie } = await bootstrapAdmin()
    const ids: number[] = []
    for (let n = 0; n <= LIMITS.recentRooms; n++) {
      ids.push(await inMain(sql => sql.exec<{ id: number }>(`INSERT INTO rt_rooms (kind, name, features, created_at, updated_at)
        VALUES ('team', ?, '["tasks"]', 0, 0) RETURNING id`, `Ruang ${n}`).one().id))
    }
    for (const id of ids) expect((await call('/api/ruangtim/me/prefs', { method: 'PATCH', cookie, body: { opened: id } })).status).toBe(200)
    expect((await me(cookie)).prefs.recent).toEqual(ids.slice(1).reverse())
  })

  it('shows a room to its members and answers 404 otherwise', async () => {
    const { cookie } = await bootstrapAdmin()
    const budi = await join(cookie, 'budi@example.test')
    const roomId = await inMain(sql => sql.exec<{ id: number }>(`INSERT INTO rt_rooms (kind, name, features, created_at, updated_at)
      VALUES ('team', 'Desain', '["tasks"]', 0, 0) RETURNING id`).one().id)
    expect((await call(`/api/ruangtim/rooms/${roomId}`, { cookie })).status).toBe(200)
    expect((await call(`/api/ruangtim/rooms/${roomId}`, { cookie: budi.cookie })).status).toBe(404)
    expect((await me(budi.cookie)).rooms.map(r => r.name)).toEqual(['HQ'])
    const room = await (await call(`/api/ruangtim/rooms/${(await me(budi.cookie)).rooms[0]!.id}`, { cookie: budi.cookie })).json<{ myRole: string; members: unknown[] }>()
    expect(room.myRole).toBe('member')
    expect(room.members).toHaveLength(2)
  })
})
