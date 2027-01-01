import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { invalidatePublicSettings } from '@/features/settings/read'
import { database } from '@/server/db'
import { PASSWORD, bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import { api, createCompany, createOutlet, inMain, member, setupCompany } from './test-helpers'

type Me = { companies: { id: number; name: string; admin: boolean; outlets: { id: number; code: string; role: string }[] }[] }
type MemberRow = { userId: number; username: string; displayName?: string; admin: boolean; active: boolean; outlets: { outletId: number; role: string }[] }
const members = async (cookie: string, companyId: number) => (await api<{ members: MemberRow[] }>(`/api/resto/companies/${companyId}/members`, cookie)).body.members
const auditActions = () => inMain(sql => sql.exec<{ action: string }>('SELECT action FROM resto_audit ORDER BY id').toArray().map(r => r.action))
const setSetting = (key: string, value: unknown) => inMain(sql => {
  sql.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, 'now')", key, JSON.stringify(value))
  invalidatePublicSettings(sql)
})
const addGoogleWaiting = async (admin: string, google_email: string, display_name = '') => {
  await setSetting('auth.loginMode', 'google-only')
  const created = await api<{ user: { id: number; username: string } }>('/api/admin/users', admin, 'POST', { google_email, display_name })
  expect(created.status).toBe(201)
  await setSetting('auth.loginMode', 'password')
  return created.body.user
}

describe('company creation', () => {
  it('is done by a starter admin, who names the first company admin; nobody else can', async () => {
    const { admin, boss, companyId, owner } = await setupCompany()
    expect((await api<Me>('/api/resto/me', boss.cookie)).body.companies).toMatchObject([{ id: companyId, name: 'Ahwal', admin: true }])
    expect(await inMain(sql => sql.exec<{ created_by: number }>('SELECT created_by FROM resto_companies').one().created_by)).toBe(owner.id)
    expect((await createCompany(boss.cookie, 'Second', 'boss')).status).toBe(403) // company admins cannot create companies
    expect(await auditActions()).toContain('company.create')
  })

  it('gives the starter admin no restaurant access to the company it created', async () => {
    const { admin, companyId } = await setupCompany()
    expect((await api<Me>('/api/resto/me', admin)).body).toEqual({ companies: [] })
    expect((await api(`/api/resto/companies/${companyId}`, admin)).status).toBe(404)
  })

  it('rejects a signed-up member even when no company exists yet, and anonymous requests', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    expect((await api('/api/admin/settings/auth', admin, 'PUT', { changes: { 'auth.publicSignup': true } })).status).toBe(200)
    const signup = await call('/api/auth/register', { method: 'POST', body: { username: 'fresh', password: PASSWORD } })
    const fresh = cookieOf(signup)
    const attempt = await createCompany(fresh, 'Mine', 'fresh')
    expect(attempt.status).toBe(403)
    expect(await inMain(sql => sql.exec('SELECT id FROM resto_companies').toArray().length)).toBe(0)
    expect((await call('/api/admin/resto/companies', { method: 'POST', body: { name: 'x', adminUsername: 'fresh' } })).status).toBe(401)
  })

  it('validates the input and the named account', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    const dead = await member(admin, 'dead')
    await api(`/api/admin/users/${dead.id}`, admin, 'PUT', { active: false })
    expect((await createCompany(admin, '', 'owner')).status).toBe(400)
    expect((await createCompany(admin, 'X'.repeat(101), 'owner')).status).toBe(400)
    expect((await api('/api/admin/resto/companies', admin, 'POST', { name: 'X' })).status).toBe(400)
    expect((await createCompany(admin, 'X', 'nobody')).status).toBe(404)
    expect((await createCompany(admin, 'X', 'dead')).status).toBe(404)
    expect(await inMain(sql => sql.exec('SELECT id FROM resto_companies').toArray().length)).toBe(0)
  })

  it('lets a starter admin name itself as first company admin', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    expect((await createCompany(admin, 'Solo', 'owner')).status).toBe(201)
    expect((await api<Me>('/api/resto/me', admin)).body.companies).toMatchObject([{ name: 'Solo', admin: true }])
  })

  it('finds the first company admin by verified, waiting Google, or Google-signed-in email, never unverified or inactive', async () => {
    const { cookie: admin } = await bootstrapAdmin()
    await addGoogleWaiting(admin, 'Calon.Bos@gmail.com', 'Calon Bos')
    const verified = await member(admin, 'verified_bos')
    const google = await member(admin, 'google_bos')
    const unverified = await member(admin, 'unverified_bos')
    const inactive = await member(admin, 'inactive_bos')
    await inMain(sql => {
      sql.exec('INSERT INTO auth_verified_emails (email, user_id, google) VALUES (?, ?, 0)', 'verif@example.test', verified.id)
      sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', 'sub-google-bos', google.id)
      sql.exec('UPDATE users SET profile_email = ? WHERE id = ?', 'gbos@gmail.com', google.id)
      sql.exec('UPDATE users SET profile_email = ? WHERE id = ?', 'fake@gmail.com', unverified.id)
      sql.exec('INSERT INTO auth_verified_emails (email, user_id, google) VALUES (?, ?, 0)', 'off@example.test', inactive.id)
      sql.exec('UPDATE users SET active = 0 WHERE id = ?', inactive.id)
    })

    expect((await createCompany(admin, 'W', '  CALON.BOS@GMAIL.COM ')).status).toBe(201)
    expect((await createCompany(admin, 'V', 'VERIF@example.test')).status).toBe(201)
    expect((await createCompany(admin, 'G', 'GBOS@gmail.com')).status).toBe(201)
    const missing = await createCompany(admin, 'U', 'tidakada@gmail.com')
    expect(missing.status).toBe(404)
    expect(await createCompany(admin, 'F', 'fake@gmail.com')).toEqual(missing)
    expect(await createCompany(admin, 'I', 'off@example.test')).toEqual(missing)
    expect((await api<Me>('/api/resto/me', verified.cookie)).body.companies).toMatchObject([{ name: 'V', admin: true }])
  })
})

describe('outlets', () => {
  it('are managed by the company admin only, with codes unique per company', async () => {
    const { boss, companyId, a, staff } = await setupCompany()
    const dup = await api(`/api/resto/companies/${companyId}/outlets`, boss.cookie, 'POST', { code: 'AAA', name: 'Again' })
    expect(dup.status).toBe(409)
    for (const bad of [{ code: 'a', name: 'x' }, { code: 'toolongcode', name: 'x' }, { code: 'AB-1', name: 'x' }, { code: 'ABC', name: '' }, { code: 'ABC' }]) {
      expect((await api(`/api/resto/companies/${companyId}/outlets`, boss.cookie, 'POST', bad)).status, JSON.stringify(bad)).toBe(400)
    }
    expect((await api(`/api/resto/companies/${companyId}/outlets`, staff.supervisor.cookie, 'POST', { code: 'CCC', name: 'C' })).status).toBe(403) // a member of this company, but not its admin
    const list = await api<{ outlets: { id: number; code: string; name: string }[] }>(`/api/resto/companies/${companyId}/outlets`, boss.cookie)
    expect(list.body.outlets.map(o => o.code)).toEqual(['AAA', 'BBB'])
    const update = await api(`/api/resto/companies/${companyId}/outlets/${a}`, boss.cookie, 'PUT', { name: 'Outlet A baru', address: 'Jl. Mawar 1' })
    expect(update.status).toBe(200)
    expect((await api<{ outlets: { name: string; address: string }[] }>(`/api/resto/companies/${companyId}/outlets`, boss.cookie)).body.outlets[0]).toMatchObject({ name: 'Outlet A baru', address: 'Jl. Mawar 1' })
  })

  it('allow the same code in another company, and never touch another company\'s outlets', async () => {
    const w = await setupCompany()
    const rival = await member(w.admin, 'rival')
    const other = await createCompany(w.admin, 'Rival', 'rival')
    const rivalId = other.body.company.id
    const x = await createOutlet(rival.cookie, rivalId, 'AAA') // same code, different company
    expect(x).not.toBe(w.a)
    expect((await api(`/api/resto/companies/${w.companyId}/outlets`, rival.cookie)).status).toBe(404)
    expect((await api(`/api/resto/companies/${rivalId}/outlets/${w.a}`, rival.cookie, 'PUT', { name: 'Hijack' })).status).toBe(404) // my company, their outlet
    expect((await api(`/api/resto/companies/${w.companyId}/outlets/${x}`, w.boss.cookie, 'PUT', { name: 'Hijack' })).status).toBe(404)
    expect(await inMain(sql => sql.exec<{ name: string }>('SELECT name FROM resto_outlets WHERE id = ?', w.a).one().name)).toBe('Outlet A')
  })
})

describe('members', () => {
  it('creates an account that must change its temporary password, or assigns an existing one', async () => {
    const { admin, boss, companyId } = await setupCompany()
    const created = await api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', { username: 'newbie', password: 'Temporary-pass-123!' })
    expect(created.status).toBe(201)
    const login = await call('/api/auth/login', { method: 'POST', body: { username: 'newbie', password: 'Temporary-pass-123!' } })
    expect(await login.json()).toMatchObject({ user: { username: 'newbie', role: 'member', must_change_password: true } })
    await member(admin, 'existing')
    expect((await api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', { username: 'existing' })).status).toBe(201)
    expect((await members(boss.cookie, companyId)).map(m => m.username)).toEqual(expect.arrayContaining(['boss', 'newbie', 'existing']))
  })

  it('never reveals or resets another account\'s credentials', async () => {
    const { boss, companyId, staff } = await setupCompany()
    // creating with a taken username fails and changes nothing
    const before = await inMain(sql => sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', staff.cashier.id).one().password_hash)
    expect((await api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', { username: 'cashier', password: 'Hijack-password-123!' })).status).toBe(409)
    expect((await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}`, boss.cookie, 'PUT', { password: 'Hijack-password-123!' })).status).toBe(400)
    expect(await inMain(sql => sql.exec<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', staff.cashier.id).one().password_hash)).toBe(before)
    expect(JSON.stringify((await members(boss.cookie, companyId)))).not.toMatch(/password|hash|token/i)
  })

  it('rejects unknown, inactive, already-joined, and malformed accounts', async () => {
    const { admin, boss, companyId } = await setupCompany()
    const post = (body: unknown) => api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', body)
    expect((await post({ username: 'ghost' })).status).toBe(404)
    expect((await post({ username: 'boss' })).status).toBe(409)
    expect((await post({ username: 'x' })).status).toBe(400)
    expect((await post({ username: 'okname', password: 'short' })).status).toBe(400)
    const gone = await member(admin, 'gone')
    await api(`/api/admin/users/${gone.id}`, admin, 'PUT', { active: false })
    expect((await post({ username: 'gone' })).status).toBe(404)
  })

  it('adds an existing active account by verified, waiting Google, or Google-signed-in email without returning the email', async () => {
    const { admin, boss, companyId, staff } = await setupCompany()
    const post = (body: unknown, cookie = boss.cookie) => api<{ member: MemberRow }>(`/api/resto/companies/${companyId}/members`, cookie, 'POST', body)

    const waiting = await addGoogleWaiting(admin, 'Ani.Lestari@gmail.com', 'Ani Lestari')
    const verified = await member(admin, 'budi_verif')
    const google = await member(admin, 'citra_google')
    const unverified = await member(admin, 'unverified_u')
    const inactive = await member(admin, 'inactive_u')
    const spoiled = await member(admin, 'spoiled_wait')
    const dupA = await member(admin, 'dup_a')
    const dupB = await member(admin, 'dup_b')
    await inMain(sql => {
      sql.exec('UPDATE users SET display_name = ? WHERE id = ?', 'Budi Verified', verified.id)
      sql.exec('INSERT INTO auth_verified_emails (email, user_id, google) VALUES (?, ?, 0)', 'budi@example.test', verified.id)
      sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', 'sub-citra', google.id)
      sql.exec('UPDATE users SET profile_email = ?, display_name = ? WHERE id = ?', 'citra@gmail.com', 'Citra Google', google.id)
      sql.exec('UPDATE users SET profile_email = ? WHERE id = ?', 'unverif@gmail.com', unverified.id)
      sql.exec('INSERT INTO auth_verified_emails (email, user_id, google) VALUES (?, ?, 0)', 'off@example.test', inactive.id)
      sql.exec('UPDATE users SET active = 0 WHERE id = ?', inactive.id)
      // Tampered waiting row that already has a password must not match.
      sql.exec('INSERT INTO auth_google_waiting (email, user_id) VALUES (?, ?)', 'spoiled@gmail.com', spoiled.id)
      // Ambiguous Google profile email across two active accounts must not match.
      sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', 'sub-dup-a', dupA.id)
      sql.exec('INSERT INTO auth_google_identities (sub, user_id) VALUES (?, ?)', 'sub-dup-b', dupB.id)
      sql.exec('UPDATE users SET profile_email = ? WHERE id IN (?, ?)', 'dup@gmail.com', dupA.id, dupB.id)
    })

    const addedWaiting = await post({ username: '  ANI.LESTARI@GMAIL.COM ' })
    expect(addedWaiting.status).toBe(201)
    expect(addedWaiting.body.member).toMatchObject({ userId: waiting.id, username: waiting.username, displayName: 'Ani Lestari' })
    expect(JSON.stringify(addedWaiting.body)).not.toContain('@')

    const addedVerified = await post({ username: 'BUDI@example.test' })
    expect(addedVerified.status).toBe(201)
    expect(addedVerified.body.member).toMatchObject({ userId: verified.id, username: 'budi_verif', displayName: 'Budi Verified' })

    const addedGoogle = await post({ username: 'citra@gmail.com' })
    expect(addedGoogle.status).toBe(201)
    expect(addedGoogle.body.member).toMatchObject({ userId: google.id, username: 'citra_google', displayName: 'Citra Google' })

    // Non-gmail Google account still waiting matches via auth_google_waiting.
    const waitingNonGmail = await addGoogleWaiting(admin, 'staf@kantor.example', 'Staf Kantor')
    const addedWaitingNonGmail = await post({ username: 'staf@kantor.example' })
    expect(addedWaitingNonGmail.status).toBe(201)
    expect(addedWaitingNonGmail.body.member).toMatchObject({ userId: waitingNonGmail.id, username: waitingNonGmail.username, displayName: 'Staf Kantor' })

    // End-to-end starter flow: waiting @gmail.com account signs in via Google (deletes auth_google_waiting, leaves auth_verified_emails empty).
    const signedInWaiting = await addGoogleWaiting(admin, 'dewi.google@gmail.com', 'Dewi Google')
    const loggedIn = await database(env).authGoogleLogin('sub-dewi', 'dewi.google@gmail.com', 'Dewi Google')
    expect('user' in loggedIn).toBe(true)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM auth_google_waiting WHERE user_id = ?', signedInWaiting.id).toArray().length)).toBe(0)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM auth_verified_emails WHERE user_id = ?', signedInWaiting.id).toArray().length)).toBe(0)
    const addedAfterLogin = await post({ username: 'dewi.google@gmail.com' })
    expect(addedAfterLogin.status).toBe(201)
    expect(addedAfterLogin.body.member).toMatchObject({ userId: signedInWaiting.id, username: signedInWaiting.username, displayName: 'Dewi Google' })

    // Non-gmail account AFTER Google sign-in has no auth_verified_emails (hd is not stored), so email lookup returns the same 404.
    const nonGmailSignedIn = await addGoogleWaiting(admin, 'eka@kantor.example', 'Eka Kantor')
    const ekaLoggedIn = await database(env).authGoogleLogin('sub-eka', 'eka@kantor.example', 'Eka Kantor', undefined, 'kantor.example')
    expect('user' in ekaLoggedIn).toBe(true)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM auth_google_waiting WHERE user_id = ?', nonGmailSignedIn.id).toArray().length)).toBe(0)

    // Already joined by email gives 409.
    expect((await post({ username: 'citra@gmail.com' })).status).toBe(409)
    // Supervisor still gets 403.
    expect((await post({ username: 'unverif@gmail.com' }, staff.supervisor.cookie)).status).toBe(403)
    // Unknown, inactive, unverified, tampered waiting, ambiguous, and non-gmail signed-in all return the exact same 404.
    const notFound = await post({ username: 'ghost@gmail.com' })
    expect(notFound.status).toBe(404)
    for (const email of ['off@example.test', 'unverif@gmail.com', 'spoiled@gmail.com', 'dup@gmail.com', 'eka@kantor.example']) {
      expect(await post({ username: email }), email).toEqual(notFound)
    }
    // New account creation with temporary password stays by username only.
    expect((await post({ username: 'baru@gmail.com', password: 'Temporary-pass-123!' })).status).toBe(400)
    // Member list includes displayName when set, omits it when empty, and never includes email.
    const list = await members(boss.cookie, companyId)
    expect(list.find(m => m.userId === waiting.id)).toMatchObject({ displayName: 'Ani Lestari' })
    expect(list.find(m => m.userId === staff.cashier.id)).not.toHaveProperty('displayName')
    expect(JSON.stringify(list)).not.toContain('@')
  })

  it('refuses creating a password staff account in Google-only login mode', async () => {
    const { boss, companyId } = await setupCompany()
    await setSetting('auth.loginMode', 'google-only')
    const res = await api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', { username: 'newgoogle', password: 'Temporary-pass-123!' })
    expect(res.status).toBe(403)
  })

  it('are managed by company admins only; supervisors cannot touch memberships or roles', async () => {
    const { companyId, staff, a } = await setupCompany()
    const sup = staff.supervisor.cookie
    expect((await api(`/api/resto/companies/${companyId}/members`, sup)).status).toBe(403)
    expect((await api(`/api/resto/companies/${companyId}/members`, sup, 'POST', { username: 'cashier' })).status).toBe(403)
    expect((await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}/outlets/${a}`, sup, 'PUT', { role: 'supervisor' })).status).toBe(403)
    expect((await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}`, sup, 'PUT', { admin: true })).status).toBe(403)
    expect((await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}/outlets/${a}`, sup, 'DELETE')).status).toBe(403)
  })

  it('answers 404 for another company\'s members, even to a company admin', async () => {
    const w = await setupCompany()
    const rival = await member(w.admin, 'rival')
    const other = await createCompany(w.admin, 'Rival', 'rival')
    expect((await api(`/api/resto/companies/${w.companyId}/members`, rival.cookie)).status).toBe(404)
    expect((await api(`/api/resto/companies/${other.body.company.id}/members`, w.boss.cookie)).status).toBe(404)
    expect((await api(`/api/resto/companies/${other.body.company.id}/members/${rival.id}`, w.boss.cookie, 'PUT', { admin: false })).status).toBe(404)
    expect((await members(rival.cookie, other.body.company.id)).map(m => m.username)).toEqual(['rival'])
  })

  it('assign one role per outlet, change it, and remove it', async () => {
    const { boss, companyId, a, b, staff } = await setupCompany()
    const url = (outlet: number) => `/api/resto/companies/${companyId}/members/${staff.cashier.id}/outlets/${outlet}`
    expect((await api(url(b), boss.cookie, 'PUT', { role: 'waiter' })).status).toBe(200)
    expect((await api(url(a), boss.cookie, 'PUT', { role: 'supervisor' })).status).toBe(200) // changes cashier -> supervisor at A
    const row = (await members(boss.cookie, companyId)).find(m => m.userId === staff.cashier.id)!
    expect(row.outlets).toEqual([{ outletId: a, role: 'supervisor' }, { outletId: b, role: 'waiter' }])
    expect((await api(url(b), boss.cookie, 'DELETE')).status).toBe(200)
    expect((await members(boss.cookie, companyId)).find(m => m.userId === staff.cashier.id)!.outlets).toEqual([{ outletId: a, role: 'supervisor' }])
    expect((await api(url(a), boss.cookie, 'PUT', { role: 'owner' })).status).toBe(400)
    expect((await api(url(a), boss.cookie, 'PUT', { role: 'company_admin' })).status).toBe(400) // admin is a membership flag, not an outlet role
    const me = await api<Me>('/api/resto/me', staff.cashier.cookie)
    expect(me.body.companies[0].outlets).toMatchObject([{ id: a, role: 'supervisor' }])
  })

  it('refuses outlets of another company and accounts that are not members, changing nothing', async () => {
    const w = await setupCompany()
    const rival = await member(w.admin, 'rival')
    const other = await createCompany(w.admin, 'Rival', 'rival')
    const x = await createOutlet(rival.cookie, other.body.company.id, 'XXX')
    const outsider = await member(w.admin, 'outsider')
    const put = (user: number, outlet: number) => api(`/api/resto/companies/${w.companyId}/members/${user}/outlets/${outlet}`, w.boss.cookie, 'PUT', { role: 'cashier' })
    expect((await put(w.staff.cashier.id, x)).status).toBe(404)
    expect((await put(outsider.id, w.a)).status).toBe(404)
    expect((await put(w.staff.cashier.id, 99999)).status).toBe(404)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_outlet_staff WHERE outlet_id = ?', x).toArray().length)).toBe(0)
  })

  it('keeps at least one active company admin', async () => {
    const { boss, companyId, staff } = await setupCompany()
    const url = (id: number) => `/api/resto/companies/${companyId}/members/${id}`
    const bossId = (await members(boss.cookie, companyId)).find(m => m.username === 'boss')!.userId
    expect((await api(url(bossId), boss.cookie, 'PUT', { admin: false })).status).toBe(409)
    expect((await api(url(bossId), boss.cookie, 'PUT', { active: false })).status).toBe(409)
    expect((await api(url(bossId), boss.cookie, 'PUT', { admin: false, active: false })).status).toBe(409)
    expect((await members(boss.cookie, companyId)).find(m => m.userId === bossId)).toMatchObject({ admin: true, active: true })
    expect((await api(url(staff.supervisor.id), boss.cookie, 'PUT', { admin: true })).status).toBe(200)
    expect((await api(url(bossId), boss.cookie, 'PUT', { admin: false })).status).toBe(200) // another admin exists now
    const other = staff.supervisor.cookie
    expect((await api(url(staff.supervisor.id), other, 'PUT', { admin: false })).status).toBe(409) // now the sole admin
    expect((await api(url(staff.supervisor.id), other, 'PUT', { active: false })).status).toBe(409)
  })

  it('blocks access on the very next request after deactivation, although the session is still valid', async () => {
    const { boss, companyId, staff } = await setupCompany()
    expect((await api<Me>('/api/resto/me', staff.cashier.cookie)).body.companies).toHaveLength(1)
    expect((await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}`, boss.cookie, 'PUT', { active: false })).status).toBe(200)
    expect((await api<Me>('/api/resto/me', staff.cashier.cookie)).body).toEqual({ companies: [] })
    expect((await api(`/api/resto/companies/${companyId}`, staff.cashier.cookie)).status).toBe(404) // no longer even a member
    expect((await api('/api/auth/me', staff.cashier.cookie)).status).toBe(200) // the login itself survives
    expect((await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}`, boss.cookie, 'PUT', { active: true })).status).toBe(200)
    expect((await api<Me>('/api/resto/me', staff.cashier.cookie)).body.companies).toHaveLength(1)
  })

  it('lets one account hold different roles in different companies', async () => {
    const w = await setupCompany()
    const rival = await member(w.admin, 'rival')
    const other = await createCompany(w.admin, 'Rival', 'rival')
    const x = await createOutlet(rival.cookie, other.body.company.id, 'XXX')
    const url = `/api/resto/companies/${other.body.company.id}`
    expect((await api(`${url}/members`, rival.cookie, 'POST', { username: 'cashier' })).status).toBe(201)
    expect((await api(`${url}/members/${w.staff.cashier.id}/outlets/${x}`, rival.cookie, 'PUT', { role: 'kitchen' })).status).toBe(200)
    const me = await api<Me>('/api/resto/me', w.staff.cashier.cookie)
    expect(me.body.companies.map(c => [c.name, c.outlets.map(o => [o.code, o.role])])).toEqual([['Ahwal', [['AAA', 'cashier']]], ['Rival', [['XXX', 'kitchen']]]])
  })

  it('audits membership, role, and account changes without secrets', async () => {
    const { boss, companyId, staff, a } = await setupCompany()
    await api(`/api/resto/companies/${companyId}/members`, boss.cookie, 'POST', { username: 'fresh', password: 'Temporary-pass-123!' })
    await api(`/api/resto/companies/${companyId}/members/${staff.cashier.id}/outlets/${a}`, boss.cookie, 'DELETE')
    await api(`/api/resto/companies/${companyId}/members/${staff.waiter.id}`, boss.cookie, 'PUT', { active: false })
    const actions = await auditActions()
    expect(actions).toEqual(expect.arrayContaining(['company.create', 'outlet.create', 'member.add', 'member.create_account', 'staff.assign:cashier', 'staff.remove', 'member.deactivate']))
    const dump = JSON.stringify(await inMain(sql => sql.exec('SELECT * FROM resto_audit').toArray()))
    expect(dump).not.toContain('Temporary-pass-123!')
    expect(dump).not.toContain(PASSWORD)
    expect(await inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM resto_audit WHERE actor_user_id IS NULL').one().n)).toBe(0)
  })
})

describe('starter user deletion', () => {
  it('answers 409 instead of failing when the account has restaurant records', async () => {
    const { admin, staff } = await setupCompany()
    const result = await api(`/api/admin/users/${staff.cashier.id}`, admin, 'DELETE')
    expect(result.status).toBe(409)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM users WHERE id = ?', staff.cashier.id).toArray().length)).toBe(1)
    const spare = await member(admin, 'spare')
    expect((await api(`/api/admin/users/${spare.id}`, admin, 'DELETE')).status).toBe(200)
  })
})
