// Paket B Stage 2 (16f): Balance ledger (CHECK >= 0, sole writer), Ubah Saldo, Apps > Saldo Pelanggan,
// Cocokkan, /akun/saldo, Saldo Bertambah email, TC-43 (ledger), TC-52, TC-62, TC-63, 2,500 random steps,
// backup/restore, 0.3.1 upgrade, and 5k customers / 50k entries row-cost benchmark.
import { env, runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { accountSession, call } from '../../../tests/helpers'
import {
  adjustBalance,
  balanceOverview,
  balanceSummary,
  customerBalance,
  reconcileBalances,
  saveBalanceSettings,
  storeBalance,
} from './balance'
import { balanceOf, postBalance } from './ledger'
import { migrations } from './migrations'
import { listEmailTemplates, saveEmailTemplate } from './notifications'
import { requiredBy, withViews, type Permission } from './permissions'
import { inMain, poShop, restored } from './po.sample'

const API = '/api/admin/shopkit'

function measureRows<T>(sql: SqlStorage, fn: () => T): { result: T; read: number; written: number } {
  const orig = sql.exec.bind(sql)
  let read = 0, written = 0
  const unconsumed = new Set<SqlStorageCursor<Record<string, SqlStorageValue>>>()
  ;(sql as unknown as { exec: typeof orig }).exec = ((query: string, ...bindings: unknown[]) => {
    const cursor = orig(query, ...(bindings as SqlStorageValue[]))
    const origToArray = cursor.toArray.bind(cursor)
    const origOne = cursor.one.bind(cursor)
    unconsumed.add(cursor)
    const add = () => {
      if (unconsumed.delete(cursor)) {
        read += cursor.rowsRead
        written += cursor.rowsWritten
      }
    }
    cursor.toArray = () => { const r = origToArray(); add(); return r }
    cursor.one = () => { const r = origOne(); add(); return r }
    return cursor
  }) as typeof orig
  try {
    const result = fn()
    for (const c of unconsumed) {
      read += c.rowsRead
      written += c.rowsWritten
    }
    return { result, read, written }
  } finally {
    ;(sql as unknown as { exec: typeof orig }).exec = orig
  }
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x1_0000_0000 }
}

async function makeCustomerSession(customerId: number, now = Date.now(), staffId: number | null = null) {
  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, ?)',
      hash, customerId, now, now + 86_400_000, staffId,
    )
  })
  return { token, hash, cookie: `shopkit_customer=${token}` }
}

async function createStaffWith(ownerCookie: string, username: string, permissions: Permission[]) {
  const cookie = await accountSession(ownerCookie, username, 'admin')
  const staffList = await (await call(`${API}/staff`, { cookie: ownerCookie })).json<{ id: number; username: string }[]>()
  const id = staffList.find((m) => m.username === username)!.id
  const put = await call(`${API}/staff/${id}`, { method: 'PUT', cookie: ownerCookie, body: { full: false, permissions } })
  expect(put.status).toBe(200)
  return { cookie, id }
}

describe('Paket B 16f: Saldo Pelanggan (base)', () => {
  it('TC-30: defaults off, hides template and /akun/saldo, blocks staff adjust, keeps overview total readable', async () => {
    const s = await poShop()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const budiSess = await makeCustomerSession(budiId)

    expect(await (await call(`${API}/balance`, { cookie: s.admin })).json()).toMatchObject({
      enabled: false,
      months: 12,
      totalHeld: 0,
      customerCount: 0,
      expiring30: { count: 0, amount: 0 },
    })
    expect((await call(`${API}/customers/${s.budi.code}/balance`, { cookie: s.admin })).status).toBe(404)
    expect((await call(`${API}/customers/${s.budi.code}/balance`, { method: 'POST', cookie: s.admin, body: { direction: 'add', amount: 10_000, reason: 'Hadiah', seen: 0 } })).status).toBe(409)

    // Storefront hides /akun/saldo while off with 0 balance.
    expect((await call('/akun/saldo')).status).toBe(404)
    expect((await call('/akun/saldo', { cookie: budiSess.cookie })).status).toBe(404)
    expect((await call('/api/shopkit/balance', { cookie: budiSess.cookie })).status).toBe(404)
    expect(await (await call('/akun', { cookie: budiSess.cookie })).text()).not.toContain('/akun/saldo')

    // Email template hidden while off; defaults OFF when enabled.
    expect(await inMain((sql) => listEmailTemplates(sql).templates.some((t) => t.key === 'balance_added'))).toBe(false)
    await inMain((sql) => saveBalanceSettings(sql, 1, true))
    const tpl = await inMain((sql) => listEmailTemplates(sql).templates.find((t) => t.key === 'balance_added'))
    expect(tpl).toMatchObject({ key: 'balance_added', group: 'Saldo', enabled: false })
  })

  it('TC-43 (ledger): DB CHECK refuses after < 0, concurrent seen check allows only one, rate limit and validation work', async () => {
    const s = await poShop()
    await inMain((sql) => saveBalanceSettings(sql, 1, true))
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)

    // Database CHECK constraint itself refuses negative `after`.
    await expect(inMain((sql) => {
      sql.exec(
        "INSERT INTO shopkit_balance_entries (customer_id, delta, after, kind, month, reason, at) VALUES (?, -100, -100, 'staff', '2026-12', 'Test', ?)",
        budiId, Date.now(),
      )
    })).rejects.toThrow(/CHECK/i)

    // Seed Rp100.000.
    const add = await call(`${API}/customers/${s.budi.code}/balance`, {
      method: 'POST', cookie: s.admin,
      body: { direction: 'add', amount: 100_000, reason: 'Hadiah promo', seen: 0 },
    })
    expect(add.status).toBe(200)
    expect(await add.json()).toMatchObject({ ok: true, amount: 100_000 })

    // Two concurrent subtractions seeing Rp100.000: only one succeeds.
    const [r1, r2] = await Promise.all([
      call(`${API}/customers/${s.budi.code}/balance`, {
        method: 'POST', cookie: s.admin,
        body: { direction: 'subtract', amount: 80_000, reason: 'Koreksi satu', seen: 100_000 },
      }),
      call(`${API}/customers/${s.budi.code}/balance`, {
        method: 'POST', cookie: s.admin,
        body: { direction: 'subtract', amount: 80_000, reason: 'Koreksi dua', seen: 100_000 },
      }),
    ])
    const statuses = [r1.status, r2.status].sort()
    expect(statuses).toEqual([200, 409])
    const refused = r1.status === 409 ? r1 : r2
    expect((await refused.json<{ error: string }>()).error).toBe('Jumlahnya baru saja berubah. Muat ulang halaman.')
    expect(await inMain((sql) => balanceOf(sql, budiId))).toBe(20_000)

    // Subtract more than available.
    const over = await call(`${API}/customers/${s.budi.code}/balance`, {
      method: 'POST', cookie: s.admin,
      body: { direction: 'subtract', amount: 50_000, reason: 'Terlalu besar', seen: 20_000 },
    })
    expect(over.status).toBe(409)
    expect((await over.json<{ error: string }>()).error).toBe('Saldo tidak cukup.')

    // Validation: limits & reason.
    expect((await call(`${API}/customers/${s.budi.code}/balance`, {
      method: 'POST', cookie: s.admin,
      body: { direction: 'add', amount: 10_000_001, reason: 'Terlalu banyak', seen: 20_000 },
    })).status).toBe(422)
    expect((await call(`${API}/customers/${s.budi.code}/balance`, {
      method: 'POST', cookie: s.admin,
      body: { direction: 'add', amount: 1_000, reason: 'abc', seen: 20_000 },
    })).status).toBe(422)

    // Guest/Manual customer cannot hold a balance.
    const manualCode = await inMain((sql) => {
      sql.exec(
        "INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES ('C-MAN01', 'Manual', 'Buyer', 'm@example.com', '0812', 0, 'manual', ?, ?)",
        Date.now(), Date.now(),
      )
      return 'C-MAN01'
    })
    const manRes = await call(`${API}/customers/${manualCode}/balance`, {
      method: 'POST', cookie: s.admin,
      body: { direction: 'add', amount: 10_000, reason: 'Tidak boleh', seen: 0 },
    })
    expect(manRes.status).toBe(409)

    // Rate limit: 10 changes per customer in 15 min (3 already done on Budi -> 7 more succeed, 11th returns 429).
    await inMain((sql) => { sql.exec('DELETE FROM auth_attempts') })
    let lastBal = 20_000
    for (let i = 0; i < 10; i++) {
      const res = await call(`${API}/customers/${s.budi.code}/balance`, {
        method: 'POST', cookie: s.admin,
        body: { direction: 'add', amount: 1_000, reason: `Tambahan ke-${i + 1}`, seen: lastBal },
      })
      expect(res.status).toBe(200)
      lastBal += 1_000
    }
    const eleventh = await call(`${API}/customers/${s.budi.code}/balance`, {
      method: 'POST', cookie: s.admin,
      body: { direction: 'add', amount: 1_000, reason: 'Tambahan ke-11', seen: lastBal },
    })
    expect(eleventh.status).toBe(429)
  })

  it('TC-52: /akun/saldo is private, no-store, session-only, no staff names leaked, works when off with positive balance', async () => {
    const s = await poShop()
    const [budiId, sitiId] = await inMain((sql) => [
      sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id,
      sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id,
    ])
    const budiSess = await makeCustomerSession(budiId)
    const sitiSess = await makeCustomerSession(sitiId)
    const staffAsBudi = await makeCustomerSession(budiId, Date.now(), 1)

    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true)
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 50_000, reason: 'Bonus rahasia', seen: 0 }, 'https://toko.example')
    })

    // Guest refused / redirected.
    expect((await call('/api/shopkit/balance')).status).toBe(401)
    const guestPage = await call('/akun/saldo')
    expect(guestPage.status).toBe(302)
    expect(guestPage.headers.get('location')).toBe('/akun/masuk?next=%2Fakun%2Fsaldo')

    // Budi sees own balance with private, no-store and NO staff username/internal id.
    const apiRes = await call('/api/shopkit/balance', { cookie: budiSess.cookie })
    expect(apiRes.status).toBe(200)
    expect(apiRes.headers.get('cache-control')).toBe('private, no-store')
    const raw = await apiRes.text()
    expect(raw).toContain('Bonus rahasia')
    expect(raw).not.toContain('actor')
    expect(raw).not.toContain('admin')

    // Siti sees 0 and never Budi's reason.
    const sitiRes = await (await call('/api/shopkit/balance', { cookie: sitiSess.cookie })).text()
    expect(sitiRes).not.toContain('Bonus rahasia')

    // Staff "Login Sebagai Pelanggan" gets read-only view (`asStaff: true`).
    const staffView = await (await call('/api/shopkit/balance', { cookie: staffAsBudi.cookie })).json<{ asStaff: boolean; amount: number }>()
    expect(staffView).toMatchObject({ asStaff: true, amount: 50_000 })

    // Switch Saldo Pelanggan OFF: Budi (Rp50.000) keeps page & /akun card; Siti (Rp0) gets 404 & no card.
    await inMain((sql) => saveBalanceSettings(sql, 1, false))
    const budiOffPage = await call('/akun/saldo', { cookie: budiSess.cookie })
    expect(budiOffPage.status).toBe(200)
    expect(budiOffPage.headers.get('cache-control')).toBe('private, no-store')
    expect(await budiOffPage.text()).toContain('noindex')
    expect(await (await call('/akun', { cookie: budiSess.cookie })).text()).toContain('/akun/saldo')
    expect((await call('/akun/saldo', { cookie: sitiSess.cookie })).status).toBe(404)
    expect(await (await call('/akun', { cookie: sitiSess.cookie })).text()).not.toContain('/akun/saldo')
    expect(await inMain((sql) => balanceSummary(sql, sitiSess.hash))).toBeNull()
    expect(await inMain((sql) => balanceSummary(sql, budiSess.hash))).toEqual({ amount: 50_000 })
    // Admin overview still reports totalHeld while off.
    expect(await (await call(`${API}/balance`, { cookie: s.admin })).json()).toMatchObject({ enabled: false, totalHeld: 50_000, customerCount: 1 })
  })

  it('TC-62: enforces balance.* permissions, prerequisites, and leaves existing staff rows untouched', async () => {
    expect(withViews(['balance.edit'])).toEqual(['customer.view', 'balance.view', 'balance.edit'])
    expect(withViews(['balance.manage'])).toEqual(['balance.view', 'balance.manage'])
    expect(requiredBy(withViews(['balance.edit']), 'customer.view')).toContain('Ubah saldo pelanggan')
    expect(requiredBy(withViews(['balance.edit']), 'balance.view')).toContain('Ubah saldo pelanggan')

    const s = await poShop()
    await inMain((sql) => saveBalanceSettings(sql, 1, true))
    const none = await createStaffWith(s.admin, 'bal_none', [])
    const view = await createStaffWith(s.admin, 'bal_view', ['balance.view'])
    const edit = await createStaffWith(s.admin, 'bal_edit', ['balance.edit'])
    const manage = await createStaffWith(s.admin, 'bal_manage', ['balance.manage'])

    const matrix: { method: string; path: string; allow: string[]; body?: unknown }[] = [
      { method: 'GET', path: `${API}/balance`, allow: ['manage'] },
      { method: 'PUT', path: `${API}/balance`, allow: ['manage'], body: { enabled: true } },
      { method: 'GET', path: `${API}/balance/overview`, allow: ['view', 'edit', 'manage'] },
      { method: 'POST', path: `${API}/balance/reconcile`, allow: ['manage'], body: {} },
      { method: 'GET', path: `${API}/customers/${s.budi.code}/balance`, allow: ['view', 'edit', 'manage'] },
      { method: 'POST', path: `${API}/customers/${s.budi.code}/balance`, allow: ['edit'], body: { direction: 'add', amount: 1_000, reason: 'Uji izin', seen: 0 } },
    ]
    const actors = [
      { name: 'none', cookie: none.cookie },
      { name: 'view', cookie: view.cookie },
      { name: 'edit', cookie: edit.cookie },
      { name: 'manage', cookie: manage.cookie },
    ]
    for (const row of matrix) {
      expect((await call(row.path, { method: row.method, body: row.body })).status, `anon ${row.method} ${row.path}`).toBe(401)
      for (const actor of actors) {
        const res = await call(row.path, { method: row.method, cookie: actor.cookie, body: row.body })
        if (row.allow.includes(actor.name)) {
          expect(res.status, `${actor.name} allowed ${row.method} ${row.path}`).toBe(200)
        } else {
          expect(res.status, `${actor.name} denied ${row.method} ${row.path}`).toBe(403)
        }
      }
    }

    // Existing row missing customer.view stays untouched on read.
    await inMain((sql) => {
      sql.exec(
        'INSERT INTO shopkit_staff_access (user_id, permissions, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET permissions = excluded.permissions',
        edit.id, JSON.stringify(['balance.view', 'balance.edit']), Date.now(), 1,
      )
    })
    expect(await (await call(`${API}/access`, { cookie: edit.cookie })).json<{ permissions: string[] }>()).toMatchObject({ permissions: ['balance.view', 'balance.edit'] })
    expect((await call(`${API}/customers`, { cookie: edit.cookie })).status).toBe(403)
  })

  it('TC-63: refuses deleting a customer with a balance, keeps ledger rows with NULL customer_id once balance is 0', async () => {
    const s = await poShop()
    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true)
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 25_000, reason: 'Koreksi awal', seen: 0 }, 'https://toko.example')
    })

    const infoBlocked = await (await call(`${API}/customers/${s.budi.code}/delete-info`, { cookie: s.admin })).json<{ canDelete: boolean; reason: string | null }>()
    expect(infoBlocked.canDelete).toBe(false)
    expect(infoBlocked.reason).toBe('Pelanggan ini masih punya saldo Rp25.000. Selesaikan dulu.')
    const delBlocked = await call(`${API}/customers/${s.budi.code}`, { method: 'DELETE', cookie: s.admin })
    expect(delBlocked.status).toBe(409)
    expect((await delBlocked.json<{ error: string }>()).error).toBe('Pelanggan ini masih punya saldo Rp25.000. Selesaikan dulu.')

    // Bring balance to 0, then delete succeeds and ledger rows stay without customer_id.
    await inMain((sql, storage) => {
      adjustBalance(storage, 1, s.budi.code, { direction: 'subtract', amount: 25_000, reason: 'Penyelesaian', seen: 25_000 }, 'https://toko.example')
    })
    expect((await call(`${API}/customers/${s.budi.code}`, { method: 'DELETE', cookie: s.admin })).status).toBe(200)
    await inMain((sql) => {
      const orphaned = sql.exec<{ n: number; sum: number }>('SELECT count(*) AS n, coalesce(sum(delta), 0) AS sum FROM shopkit_balance_entries WHERE customer_id IS NULL').one()
      expect(orphaned).toEqual({ n: 2, sum: 0 })
      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('queues Saldo Bertambah email only when template enabled and delta > 0, never fails on bad email', async () => {
    const s = await poShop()
    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true)
      putSetting(sql, 'mail.enabled', true, 1)
      putSetting(sql, 'mail.host', 'smtp.example.com', 1)
      putSetting(sql, 'mail.fromAddress', 'toko@example.com', 1)
      sql.exec("INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('mail.password', '\"enc\"', ?, 1) ON CONFLICT (key) DO UPDATE SET value = excluded.value", Date.now())
      // Default OFF: zero emails queued.
      const r1 = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 15_000, reason: 'Hadiah satu', seen: 0 }, 'https://toko.example')
      expect(r1).toMatchObject({ ok: true, mailQueued: false })
      expect(sql.exec<{ n: number }>('SELECT count(*) AS n FROM mail_outbox').one().n).toBe(0)

      // Enable template: credit queues email, debit queues none.
      saveEmailTemplate(sql, 'balance_added', {
        subject: 'Saldo +{{ balance_amount }}',
        body: 'Hai {{ customer_name }}, +{{ balance_amount }} ({{ balance_reason }}). Sekarang {{ balance_after }}. {{ balance_link }}',
        enabled: true,
      })
      const r2 = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'Hadiah dua', seen: 15_000 }, 'https://toko.example')
      expect(r2).toMatchObject({ ok: true, mailQueued: true })
      const r3 = adjustBalance(storage, 1, s.budi.code, { direction: 'subtract', amount: 5_000, reason: 'Koreksi minus', seen: 35_000 }, 'https://toko.example')
      expect(r3).toMatchObject({ ok: true, mailQueued: false })
      const mails = sql.exec<{ subject: string; text_body: string }>('SELECT subject, text_body FROM mail_outbox').toArray()
      expect(mails).toHaveLength(1)
      expect(mails[0]!.subject).toBe('Saldo +Rp20.000')
      expect(mails[0]!.text_body).toContain('Rp35.000')
      expect(mails[0]!.text_body).toContain('https://toko.example/akun/saldo')

      // Bad recipient address never rolls back the balance write.
      sql.exec("UPDATE shopkit_customers SET email = 'budi@ex,ample.com' WHERE code = ?", s.budi.code)
      const r4 = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 1_000, reason: 'Email rusak', seen: 30_000 }, 'https://toko.example')
      expect(r4).toMatchObject({ ok: true, amount: 31_000, mailQueued: false })
    })
  })

  it('maintains exact ledger, summary, totals, and monthly invariants across 2,500 random steps, backup restore, and detects tampering', async () => {
    await poShop()
    await inMain((sql, storage) => {
      saveBalanceSettings(sql, 1, true)
      const rand = rng(20261231)
      const custIds: number[] = []
      const expected = new Map<number, number>()
      const months = ['2026-10', '2026-11', '2026-12']
      const monthTs: Record<string, number> = {
        '2026-10': Date.UTC(2026, 9, 15, 3, 0, 0),
        '2026-11': Date.UTC(2026, 10, 15, 3, 0, 0),
        '2026-12': Date.UTC(2026, 11, 15, 3, 0, 0),
      }
      const kinds = ['staff', 'point_convert', 'commission', 'order_pay', 'order_return', 'refund'] as const
      for (let i = 1; i <= 20; i++) {
        const id = sql.exec<{ id: number }>(
          "INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (?, ?, 'Uji', ?, '0812', 0, 'login', 1, 1) RETURNING id",
          `C-R${String(i).padStart(3, '0')}`, `Cust ${i}`, `c${i}@example.com`,
        ).one().id
        custIds.push(id)
        expected.set(id, 0)
      }

      storage.transactionSync(() => {
        for (let step = 0; step < 2_500; step++) {
          const cid = custIds[Math.floor(rand() * custIds.length)]!
          const cur = expected.get(cid)!
          const m = months[Math.floor(rand() * months.length)]!
          const kind = kinds[Math.floor(rand() * kinds.length)]!
          const amt = 100 + Math.floor(rand() * 20_000)
          const add = rand() < 0.55 || cur === 0
          const delta = add ? amt : -Math.min(amt, cur)
          postBalance(sql, { customerId: cid, delta, kind, reason: `S${step}`, at: monthTs[m]! + step })
          expected.set(cid, cur + delta)
        }
      })

      for (const [cid, amt] of expected) expect(balanceOf(sql, cid)).toBe(amt)
      const check = reconcileBalances(sql)
      expect(check.ok).toBe(true)
      expect(check.differences).toEqual([])
      expect(check.checkedEntries).toBe(2_500)
    })

    // Backup -> restore preserves every balance table and Cocokkan passes.
    await restored((sql) => {
      expect(reconcileBalances(sql).ok).toBe(true)
    })

    // Deliberate corruption is detected and reported by Cocokkan WITHOUT modifying data.
    await inMain((sql) => {
      sql.exec('UPDATE shopkit_customer_balances SET amount = amount + 500 WHERE customer_id = (SELECT customer_id FROM shopkit_customer_balances LIMIT 1)')
      sql.exec('UPDATE shopkit_balance_totals SET total_held = total_held + 1 WHERE id = 1')
      sql.exec('UPDATE shopkit_balance_monthly SET in_amount = in_amount + 7 WHERE month = (SELECT month FROM shopkit_balance_monthly LIMIT 1) AND kind = (SELECT kind FROM shopkit_balance_monthly LIMIT 1)')
      const bad = reconcileBalances(sql)
      expect(bad.ok).toBe(false)
      expect(bad.differences.length).toBeGreaterThanOrEqual(3)
      // Running again reports identical differences (changed nothing).
      expect(reconcileBalances(sql).differences).toEqual(bad.differences)
    })
  }, 120_000)

  it('upgrades released 0.3.1 schema (shopkit_0049_order_counts) cleanly to shopkit_0050_balance', async () => {
    const pre50 = migrations.filter((m) => m.name < 'shopkit_0050_balance')
    await runInDurableObject(env.DB.get(env.DB.idFromName(crypto.randomUUID())), async (_i, { storage }) => {
      await storage.deleteAll()
      const sql = storage.sql
      sql.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)')
      sql.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT UNIQUE, password_hash TEXT, name TEXT, role TEXT, active INTEGER, created_at INTEGER)')
      sql.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER, updated_by INTEGER)')
      for (const m of pre50) {
        sql.exec(m.sql)
        sql.exec('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)', m.name, Date.now())
      }
      sql.exec("INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at) VALUES (1, 'C-UP01', 'Budi', 'Uji', 'b@e.com', '0812', 0, 'login', 1, 1)")
      sql.exec(migrations.find((m) => m.name === 'shopkit_0050_balance')!.sql)
      sql.exec(migrations.find((m) => m.name === 'shopkit_0051_balance_expiry')!.sql)
      expect(balanceOf(sql, 1)).toBe(0)
      expect(reconcileBalances(sql)).toEqual({ ok: true, checkedCustomers: 0, checkedEntries: 0, differences: [] })
    })
  })

  it('measures Free Plan row costs with 5,000 customers and 50,000 entries (< 100 rows read for admin overview)', async () => {
    const report = await runInDurableObject(env.DB.get(env.DB.idFromName('bal-bench-5k')), async (_i, { storage }) => {
      const { sql } = storage
      sql.exec("INSERT INTO users (id, username, password_hash, role, must_change_password, active, created_at) VALUES (1, 'admin', 'h', 'admin', 0, 1, '2026-01-01T00:00:00Z')")
      putSetting(sql, 'shopkit.balance', true, 1)
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', 1)
      const t0 = Date.UTC(2026, 11, 1, 3, 0, 0)
      storage.transactionSync(() => {
        sql.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000)
          INSERT INTO shopkit_customers (id, code, first_name, last_name, email, phone, newsletter, type, created_at, updated_at)
          SELECT i, 'C-B' || printf('%04d', i), 'Cust', '' || i, 'c' || i || '@example.com', '0812', 0, 'login', ?, ? FROM n`, t0, t0)
        // 50,000 entries (10 credits of Rp1.000 per customer).
        sql.exec(`WITH RECURSIVE k(j) AS (SELECT 1 UNION ALL SELECT j + 1 FROM k WHERE j < 10)
          INSERT INTO shopkit_balance_entries (customer_id, delta, after, kind, month, reason, actor_id, at)
          SELECT c.id, 1000, k.j * 1000, 'staff', '2026-12', 'Seed', 1, ? + k.j * 1000
          FROM shopkit_customers c CROSS JOIN k`, t0)
        sql.exec(`INSERT INTO shopkit_customer_balances (customer_id, amount, updated_at)
          SELECT id, 10000, ? FROM shopkit_customers`, t0)
        sql.exec('UPDATE shopkit_balance_totals SET total_held = 50000000, customer_count = 5000 WHERE id = 1')
        sql.exec("INSERT INTO shopkit_balance_monthly (month, kind, in_amount, out_amount) VALUES ('2026-12', 'staff', 50000000, 0)")
      })

      const token = 'c'.repeat(64)
      const hash = (await sessionHash(token))!
      sql.exec('INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, 1, ?, ?, NULL)', hash, t0, t0 + 86_400_000)

      const overview = measureRows(sql, () => balanceOverview(sql, { page: 1, size: 20 }))
      const custView = measureRows(sql, () => customerBalance(sql, 'C-B0001', 1))
      const storeView = measureRows(sql, () => storeBalance(sql, hash, 1, t0))
      const adjust = measureRows(sql, () => adjustBalance(storage, 1, 'C-B0001', { direction: 'add', amount: 5_000, reason: 'Bench add', seen: 10_000 }, 'https://toko.example', t0))
      const rec = measureRows(sql, () => reconcileBalances(sql))
      return {
        overview: { read: overview.read, totalHeld: overview.result.totalHeld, items: overview.result.customers.items.length },
        custView: { read: custView.read },
        storeView: { read: storeView.read },
        adjust: { read: adjust.read, written: adjust.written },
        reconcile: { read: rec.read, ok: rec.result.ok, checkedEntries: rec.result.checkedEntries },
      }
    })
    console.log('BALANCE_BENCH_5K_50K:', JSON.stringify(report))
    expect(report.overview.read).toBeLessThan(100)
    expect(report.overview.totalHeld).toBe(50_000_000)
    expect(report.reconcile.ok).toBe(true)
    expect(report.reconcile.checkedEntries).toBe(50_001)
  }, 60_000)
})
