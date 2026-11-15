import { describe, expect, it } from 'vitest'
import { authorize, access } from '@/features/resto/scope'
import { writeAudit } from '@/features/resto/audit'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { inMain, member, seed } from './test-helpers'

/** Company 1 has outlets A and B; company 2 has outlet X. One account per role, plus an outsider. */
async function world() {
  const { cookie: admin, user: owner } = await bootstrapAdmin()
  const users = {
    boss: await member(admin, 'boss'), sup: await member(admin, 'sup'), cashier: await member(admin, 'cashier'),
    waiter: await member(admin, 'waiter'), kitchen: await member(admin, 'kitchen'), other: await member(admin, 'other'),
  }
  const company = await seed.company('Ahwal', owner.id)
  const a = await seed.outlet(company, 'AAA')
  const b = await seed.outlet(company, 'BBB')
  const rival = await seed.company('Rival', owner.id)
  const x = await seed.outlet(rival, 'XXX')
  await seed.member(company, users.boss.id, { admin: true })
  for (const [key, role] of [['sup', 'supervisor'], ['cashier', 'cashier'], ['waiter', 'waiter'], ['kitchen', 'kitchen']] as const) {
    await seed.member(company, users[key].id)
    await seed.staff(a, company, users[key].id, role)
  }
  await seed.member(rival, users.other.id, { admin: true })
  return { admin, owner, users, company, a, b, rival, x }
}

describe('access', () => {
  it('gives a company admin every outlet of their own company, and nothing of another', async () => {
    const w = await world()
    await inMain(sql => {
      expect(access(sql, w.users.boss.id, { outletId: w.a })).toEqual({ companyId: w.company, outletId: w.a, role: 'company_admin' })
      expect(access(sql, w.users.boss.id, { outletId: w.b })).toMatchObject({ role: 'company_admin' })
      expect(access(sql, w.users.boss.id, { companyId: w.company })).toEqual({ companyId: w.company, role: 'company_admin' })
      expect(access(sql, w.users.boss.id, { outletId: w.x })).toBeNull()
      expect(access(sql, w.users.boss.id, { companyId: w.rival })).toBeNull()
    })
  })

  it('gives outlet staff only their assigned outlet and role, and no company-wide access', async () => {
    const w = await world()
    await inMain(sql => {
      expect(access(sql, w.users.cashier.id, { outletId: w.a })).toEqual({ companyId: w.company, outletId: w.a, role: 'cashier' })
      expect(access(sql, w.users.cashier.id, { outletId: w.b })).toBeNull()
      expect(access(sql, w.users.cashier.id, { companyId: w.company })).toBeNull()
    })
  })

  it('gives nothing to unknown ids, strangers, or a starter admin without membership', async () => {
    const w = await world()
    await inMain(sql => {
      expect(access(sql, w.owner.id, { outletId: w.a })).toBeNull()
      expect(access(sql, w.owner.id, { companyId: w.company })).toBeNull()
      expect(access(sql, w.users.boss.id, { outletId: 9999 })).toBeNull()
      expect(access(sql, 9999, { outletId: w.a })).toBeNull()
    })
  })

  it('stops at once when the membership or the account is deactivated', async () => {
    const w = await world()
    await inMain(sql => {
      sql.exec('UPDATE resto_members SET active = 0 WHERE user_id = ?', w.users.cashier.id)
      expect(access(sql, w.users.cashier.id, { outletId: w.a })).toBeNull()
      sql.exec('UPDATE users SET active = 0 WHERE id = ?', w.users.boss.id)
      expect(access(sql, w.users.boss.id, { outletId: w.a })).toBeNull()
    })
  })
})

describe('authorize', () => {
  it('answers 404 for anything out of scope, never revealing whether the record exists', async () => {
    const w = await world()
    await inMain(sql => {
      const foreign = authorize(sql, w.users.cashier.id, { outletId: w.b }, 'cashier')
      const missing = authorize(sql, w.users.cashier.id, { outletId: 9999 }, 'cashier')
      expect(foreign).toEqual({ error: 'Tidak ditemukan.', status: 404 })
      expect(missing).toEqual(foreign)
    })
  })

  it('answers 403 when the role is too weak for an accessible outlet', async () => {
    const w = await world()
    await inMain(sql => {
      expect(authorize(sql, w.users.cashier.id, { outletId: w.a }, 'supervisor')).toEqual({ error: 'Tidak berwenang.', status: 403 })
      expect(authorize(sql, w.users.kitchen.id, { outletId: w.a }, 'cashier')).toEqual({ error: 'Tidak berwenang.', status: 403 })
      expect(authorize(sql, w.users.sup.id, { outletId: w.a }, 'company_admin')).toEqual({ error: 'Tidak berwenang.', status: 403 })
    })
  })

  it('lets stronger roles satisfy weaker needs: admin everything, supervisor also cashier', async () => {
    const w = await world()
    await inMain(sql => {
      expect(authorize(sql, w.users.sup.id, { outletId: w.a }, 'cashier')).toMatchObject({ role: 'supervisor' })
      expect(authorize(sql, w.users.boss.id, { outletId: w.a }, 'kitchen')).toMatchObject({ role: 'company_admin' })
      expect(authorize(sql, w.users.cashier.id, { outletId: w.a }, 'waiter', 'cashier')).toMatchObject({ role: 'cashier' })
    })
  })
})

describe('writeAudit', () => {
  it('records scope, actor, entity, action, and reason, and is append-only', async () => {
    const w = await world()
    await inMain(sql => {
      writeAudit(sql, { companyId: w.company, outletId: w.a, actorUserId: w.users.sup.id, entity: 'bill_item', entityId: '7', action: 'void', reason: 'salah pesan' })
      const row = sql.exec<Record<string, SqlStorageValue>>('SELECT * FROM resto_audit').one()
      expect(row).toMatchObject({ company_id: w.company, outlet_id: w.a, actor_user_id: w.users.sup.id, entity: 'bill_item', entity_id: '7', action: 'void', reason: 'salah pesan' })
      expect(row.at).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/)
      expect(() => sql.exec("UPDATE resto_audit SET action = 'x'")).toThrow()
      expect(() => sql.exec('DELETE FROM resto_audit')).toThrow()
    })
  })
})

describe('GET /api/resto/me', () => {
  it('needs a session', async () => {
    expect((await call('/api/resto/me')).status).toBe(401)
  })

  it('shows a starter admin nothing without membership, and a company admin every outlet of their company only', async () => {
    const w = await world()
    expect(await (await call('/api/resto/me', { cookie: w.admin })).json()).toEqual({ companies: [] })
    const boss = await (await call('/api/resto/me', { cookie: w.users.boss.cookie })).json<{ companies: { id: number; admin: boolean; outlets: { id: number; code: string; role: string }[] }[] }>()
    expect(boss.companies).toHaveLength(1)
    expect(boss.companies[0]).toMatchObject({ id: w.company, admin: true })
    expect(boss.companies[0].outlets.map(o => [o.code, o.role])).toEqual([['AAA', 'company_admin'], ['BBB', 'company_admin']])
  })

  it('shows staff only their own outlet and role, and one account several companies with separate roles', async () => {
    const w = await world()
    await seed.member(w.rival, w.users.cashier.id)
    await seed.staff(w.x, w.rival, w.users.cashier.id, 'waiter')
    const me = await (await call('/api/resto/me', { cookie: w.users.cashier.cookie })).json<{ companies: { id: number; admin: boolean; outlets: { code: string; role: string }[] }[] }>()
    expect(me.companies.map(c => [c.id, c.admin, c.outlets.map(o => [o.code, o.role])])).toEqual([
      [w.company, false, [['AAA', 'cashier']]],
      [w.rival, false, [['XXX', 'waiter']]],
    ])
  })

  it('drops a deactivated membership on the next request although the session is still valid', async () => {
    const w = await world()
    const before = await (await call('/api/resto/me', { cookie: w.users.waiter.cookie })).json<{ companies: unknown[] }>()
    expect(before.companies).toHaveLength(1)
    await inMain(sql => { sql.exec('UPDATE resto_members SET active = 0 WHERE user_id = ?', w.users.waiter.id) })
    expect(await (await call('/api/resto/me', { cookie: w.users.waiter.cookie })).json()).toEqual({ companies: [] })
  })
})

describe('authorize at company scope', () => {
  it('answers 403 to an active member without a company-wide role, and 404 to everyone else', async () => {
    const w = await world()
    await inMain(sql => {
      expect(authorize(sql, w.users.cashier.id, { companyId: w.company }, 'company_admin')).toEqual({ error: 'Tidak berwenang.', status: 403 })
      expect(authorize(sql, w.users.boss.id, { companyId: w.company }, 'company_admin')).toMatchObject({ role: 'company_admin' })
      expect(authorize(sql, w.users.other.id, { companyId: w.company }, 'company_admin')).toEqual({ error: 'Tidak ditemukan.', status: 404 })
      expect(authorize(sql, w.owner.id, { companyId: w.company }, 'company_admin')).toEqual({ error: 'Tidak ditemukan.', status: 404 })
      sql.exec('UPDATE resto_members SET active = 0 WHERE user_id = ?', w.users.cashier.id)
      expect(authorize(sql, w.users.cashier.id, { companyId: w.company }, 'company_admin')).toEqual({ error: 'Tidak ditemukan.', status: 404 })
    })
  })
})
