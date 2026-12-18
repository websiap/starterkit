// Pengguna (SPEC section 10), the dashboard's side, against the fake site of test-helpers.ts: a site's WordPress users are listed
// from the site when asked, and added, given another role, and deleted (their posts go to another user) through signed commands
// the person waits for. TC-29, that the last administrator can be neither deleted nor demoted, is the site's rule, tried on a real
// WordPress in wordpress/jagawp-connector/tests/care.ts; here the site's refusal reaches the person in words and is logged.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { SITE_MESSAGES, type ActivityEntry, type Snapshot, type UserChange, type WpUsers } from './contract'
import { addSite, connect, fakeSite, member, retry } from './test-helpers'

afterEach(() => { vi.restoreAllMocks() })

async function ready() {
  const { cookie } = await bootstrapAdmin()
  const site = fakeSite()
  const ticket = await addSite(cookie)
  await connect(site, ticket)
  site.state = { ...site.state, connector: '0.3.0' }
  await retry(cookie, ticket.site.id)
  site.commands.length = 0
  return { cookie, site, id: ticket.site.id }
}
const activity = async (cookie: string, id: number) => (await call(`/api/sites/${id}/activity`, { cookie })).json<ActivityEntry[]>()
const adminsOf = async (cookie: string, id: number) => (await (await call(`/api/sites/${id}/snapshot`, { cookie })).json<{ snapshot: Snapshot }>()).snapshot.admins
const failure = (code: string, message = '') => Response.json({ ok: false, error: 'failed', code, message }, { status: 422 })
const timeout = () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError') }

const USERS: WpUsers = {
  users: [
    { id: 1, login: 'admin', name: 'Admin', email: 'admin@example.org', roles: ['administrator'], registered: '2026-01-02T03:04:05Z', posts: 4 },
    { id: 7, login: 'budi', name: 'Budi Santoso', email: 'budi@example.org', roles: ['editor'], registered: null, posts: 0 },
  ],
  total: 2,
  roles: [{ key: 'administrator', name: 'Administrator' }, { key: 'editor', name: 'Editor' }],
}
const list = (cookie: string, id: number, query = '') => call(`/api/sites/${id}/users${query}`, { cookie })
const add = (cookie: string, id: number, body: unknown) => call(`/api/sites/${id}/users`, { method: 'POST', cookie, body })
const setRole = (cookie: string, id: number, user: number | string, body: unknown) => call(`/api/sites/${id}/users/${user}`, { method: 'PUT', cookie, body })
const remove = (cookie: string, id: number, user: number | string, query = '?reassign=1') => call(`/api/sites/${id}/users/${user}${query}`, { method: 'DELETE', cookie })
const NEW_USER = { login: 'sari', email: 'sari@example.org', role: 'editor' }

describe('Pengguna: the list', () => {
  it('asks the site for a page and answers what it lists, without keeping it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.users = () => Response.json({ ok: true, ...USERS })
    const logged = (await activity(cookie, id)).length
    const response = await list(cookie, id)
    expect([response.status, await response.json()]).toEqual([200, USERS])
    expect(site.commands).toEqual([{ action: 'users', args: { search: '', role: '', page: 1, per_page: 20 } }])
    await list(cookie, id, '?search=%20bud%20&role=editor&page=2&per_page=50')
    expect(site.commands[1].args).toEqual({ search: 'bud', role: 'editor', page: 2, per_page: 50 })
    // Not logged, not stored.
    expect((await activity(cookie, id)).length).toBe(logged)
  })

  it('refuses a page, a size, a search, or a role out of range without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const query of ['?page=0', '?page=abc', '?page=100000', '?per_page=0', '?per_page=101', `?search=${'x'.repeat(61)}`, '?role=a%20b', '?role=a/b']) {
      const response = await list(cookie, id, query)
      expect([query, response.status, await response.json()]).toEqual([query, 400, { error: SITE_MESSAGES.badUsersQuery }])
    }
    expect(site.commands).toEqual([])
  })

  it('says so when the site answers something that is not a list of users', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const body of [{ users: [{ id: 1 }], total: 1, roles: [] }, { users: [], total: -1, roles: [] }, { users: [], total: 0 }, { users: 'x', total: 0, roles: [] }]) {
      site.handle.users = () => Response.json({ ok: true, ...body })
      const response = await list(cookie, id)
      expect([response.status, await response.json()]).toEqual([409, { error: SITE_MESSAGES.badState }])
    }
    site.mode = 'unreachable'
    expect((await (await list(cookie, id)).json())).toEqual({ error: 'Situs tidak bisa dihubungi. Periksa alamat dan DNS-nya.' })
  })
})

describe('Pengguna: add, change the role, delete', () => {
  it('adds a user, tells whether WordPress emailed them, keeps the administrators in the snapshot, and logs it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.user_add = () => Response.json({ ok: true, id: 9, login: 'sari', mailed: true, admins: ['admin', 'sari'] })
    const response = await add(cookie, id, { login: ' sari ', email: ' sari@example.org ', role: 'administrator' })
    expect([response.status, await response.json()]).toEqual([201, { id: 9, login: 'sari', mailed: true, reassigned_to: null } satisfies UserChange])
    expect(site.commands).toEqual([{ action: 'user_add', args: { login: 'sari', email: 'sari@example.org', role: 'administrator' } }])
    expect(await adminsOf(cookie, id)).toEqual(['admin', 'sari'])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Tambah pengguna WP', target: 'sari', result: 'berhasil', detail: 'Peran: administrator.' })

    site.handle.user_add = () => Response.json({ ok: true, id: 10, login: 'ani', mailed: false, admins: ['admin', 'sari'] })
    const unmailed = await add(cookie, id, { ...NEW_USER, login: 'ani', email: 'ani@example.org' })
    expect(await unmailed.json()).toMatchObject({ id: 10, mailed: false })
    expect((await activity(cookie, id))[0]).toMatchObject({ target: 'ani', result: 'berhasil', detail: 'Peran: editor. Email untuk memilih kata sandi tidak terkirim.' })
  })

  it('refuses what is not a login, an email, and a role, without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const body of [
      {}, { ...NEW_USER, login: '' }, { ...NEW_USER, login: '   ' }, { ...NEW_USER, login: 'x'.repeat(61) }, { ...NEW_USER, email: '' }, { ...NEW_USER, email: 'x'.repeat(101) },
      { ...NEW_USER, role: '' }, { ...NEW_USER, role: 'a b' }, { ...NEW_USER, role: 5 }, { ...NEW_USER, login: 5 }, null,
    ]) {
      const response = await add(cookie, id, body)
      expect([response.status, await response.json()]).toEqual([400, { error: SITE_MESSAGES.badNewUser }])
    }
    expect(site.commands).toEqual([])
  })

  it('gives the site’s own refusals as sentences, and logs them against the login', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const refusals: Record<string, string> = {
      user_exists: SITE_MESSAGES.userExists, email_exists: SITE_MESSAGES.emailExists, bad_login: SITE_MESSAGES.badLogin, bad_email: SITE_MESSAGES.badEmail,
      bad_role: SITE_MESSAGES.badRole, bad_command: 'Situs menolak perintah yang tidak lengkap.',
    }
    for (const [code, message] of Object.entries(refusals)) {
      site.handle.user_add = () => failure(code)
      const response = await add(cookie, id, NEW_USER)
      expect([code, response.status, await response.json()]).toEqual([code, 409, { error: message }])
      expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Tambah pengguna WP', target: 'sari', result: 'gagal', detail: message })
    }
    site.handle.user_add = () => failure('manage_failed', 'Gagal menyimpan pengguna.')
    expect(await (await add(cookie, id, NEW_USER)).json()).toEqual({ error: 'Tindakan gagal di situs: Gagal menyimpan pengguna.' })
  })

  it('gives a user another role, and keeps the administrators the site lists after it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.user_role = () => Response.json({ ok: true, id: 7, login: 'budi', admins: ['admin', 'budi'] })
    const response = await setRole(cookie, id, 7, { role: 'administrator' })
    expect([response.status, await response.json()]).toEqual([200, { id: 7, login: 'budi', mailed: false, reassigned_to: null }])
    expect(site.commands).toEqual([{ action: 'user_role', args: { id: 7, role: 'administrator' } }])
    expect(await adminsOf(cookie, id)).toEqual(['admin', 'budi'])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Ubah peran pengguna WP', target: 'budi', result: 'berhasil', detail: 'Peran: administrator.' })
    // An answer without the list, or with a malformed one, leaves the stored list as it is.
    site.handle.user_role = () => Response.json({ ok: true, id: 7, login: 'budi', admins: [5] })
    await setRole(cookie, id, 7, { role: 'editor' })
    site.handle.user_role = () => Response.json({ ok: true, id: 7, login: 'budi' })
    await setRole(cookie, id, 7, { role: 'editor' })
    expect(await adminsOf(cookie, id)).toEqual(['admin', 'budi'])
  })

  it('does not demote or delete the last administrator, the site says so, and it is logged (TC-29)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.user_role = () => failure('last_admin', 'Minimal harus ada satu administrator.')
    site.handle.user_delete = () => failure('last_admin', 'Minimal harus ada satu administrator.')
    const demoted = await setRole(cookie, id, 1, { role: 'editor' })
    expect([demoted.status, await demoted.json()]).toEqual([409, { error: 'Minimal harus ada satu administrator.' }])
    const deleted = await remove(cookie, id, 1, '?reassign=7')
    expect([deleted.status, await deleted.json()]).toEqual([409, { error: 'Minimal harus ada satu administrator.' }])
    expect((await activity(cookie, id)).slice(0, 2)).toMatchObject([
      { action: 'Hapus pengguna WP', target: '#1', result: 'gagal', detail: SITE_MESSAGES.lastAdmin },
      { action: 'Ubah peran pengguna WP', target: '#1', result: 'gagal', detail: SITE_MESSAGES.lastAdmin },
    ])
    expect(await adminsOf(cookie, id)).toEqual(['admin', 'editor'])
  })

  it('deletes a user with the posts going to another, and logs who took them', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.user_delete = () => Response.json({ ok: true, id: 7, login: 'budi', reassigned_to: 'admin', admins: ['admin'] })
    const response = await remove(cookie, id, 7, '?reassign=1')
    expect([response.status, await response.json()]).toEqual([200, { id: 7, login: 'budi', mailed: false, reassigned_to: 'admin' }])
    expect(site.commands).toEqual([{ action: 'user_delete', args: { id: 7, reassign: 1 } }])
    expect(await adminsOf(cookie, id)).toEqual(['admin'])
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Hapus pengguna WP', target: 'budi', result: 'berhasil', detail: 'Konten dipindahkan ke admin.' })
  })

  it('refuses a delete without a user to take the posts, a role that is not a key, and a user that is not a number, without calling the site', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    for (const query of ['', '?reassign=', '?reassign=0', '?reassign=-1', '?reassign=abc', '?reassign=1.5', '?reassign=99999999999999999']) {
      const response = await remove(cookie, id, 7, query)
      expect([query, response.status, await response.json()]).toEqual([query, 400, { error: SITE_MESSAGES.badReassign }])
    }
    for (const body of [{}, { role: '' }, { role: 'a b' }, { role: 5 }, null]) {
      const response = await setRole(cookie, id, 7, body)
      expect([response.status, await response.json()]).toEqual([400, { error: SITE_MESSAGES.badUserChange }])
    }
    expect((await setRole(cookie, id, 'abc', { role: 'editor' })).status).toBe(404)
    expect((await remove(cookie, id, 0)).status).toBe(404)
    expect(site.commands).toEqual([])
  })

  it('gives the site’s refusals about the users it is asked about as sentences', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.user_delete = () => failure('no_user')
    expect(await (await remove(cookie, id, 7)).json()).toEqual({ error: SITE_MESSAGES.noUser })
    site.handle.user_delete = () => failure('no_reassign')
    expect(await (await remove(cookie, id, 7)).json()).toEqual({ error: SITE_MESSAGES.noReassign })
    site.handle.user_role = () => failure('bad_role')
    expect(await (await setRole(cookie, id, 7, { role: 'nobody' })).json()).toEqual({ error: SITE_MESSAGES.badRole })
  })

  it('logs a change the site did not answer as not known, and never repeats it', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    site.handle.user_delete = timeout
    const response = await remove(cookie, id, 7)
    expect([response.status, await response.json()]).toEqual([409, { error: 'Waktu habis: situs tidak menjawab dalam 45 detik.' }])
    expect(site.commands.length).toBe(1)
    expect((await activity(cookie, id))[0]).toMatchObject({ action: 'Hapus pengguna WP', target: '#7', result: 'tidak diketahui', detail: 'Waktu habis: situs tidak menjawab dalam 45 detik. Muat ulang daftar untuk melihat hasilnya.' })
    site.handle.user_add = () => Response.json({ ok: true, id: 'x', login: 'sari' })
    const odd = await add(cookie, id, NEW_USER)
    expect([odd.status, await odd.json()]).toEqual([409, { error: SITE_MESSAGES.badState }])
  })

  it('answers 404 to a member, and does not contact a paused or unconnected site (TC-19)', { timeout: 20_000 }, async () => {
    const { cookie, site, id } = await ready()
    const other = await member(cookie)
    expect((await list(other, id)).status).toBe(404)
    expect((await add(other, id, NEW_USER)).status).toBe(404)
    expect((await setRole(other, id, 7, { role: 'editor' })).status).toBe(404)
    expect((await remove(other, id, 7)).status).toBe(404)
    expect((await list(cookie, 9999)).status).toBe(404)
    await call(`/api/sites/${id}/pause`, { method: 'POST', cookie, body: { paused: true } })
    expect(await (await list(cookie, id)).json()).toEqual({ error: SITE_MESSAGES.paused })
    expect(await (await add(cookie, id, NEW_USER)).json()).toEqual({ error: SITE_MESSAGES.paused })
    const pending = await addSite(cookie, 'Baru')
    expect(await (await remove(cookie, pending.site.id, 7)).json()).toEqual({ error: SITE_MESSAGES.notConnected })
    expect(site.commands).toEqual([])
  })
})
