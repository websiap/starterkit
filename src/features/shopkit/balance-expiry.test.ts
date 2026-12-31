// Paket B Stage 2 (16f Part 2): Balance expiry (PADG 32/2025 art. 47 (2) d).
// Covers month-end/leap-year/timezone rules, moving clock, late alarm, pause while off + 30-day floor on re-enable,
// expiry vs credit/spend race, Saldo Akan Hangus email (default ON, once per date, not on credit day, no loop),
// random invariants, backup/restore, and 5,000-balance single-day expiry cost benchmark.
import { describe, expect, it } from 'vitest'
import { sessionHash } from '@/features/auth/server'
import { putSetting } from '@/features/settings/server'
import { call } from '../../../tests/helpers'
import {
  adjustBalance,
  balanceDeleteBlockReason,
  balanceDue,
  balanceOverview,
  balanceSettings,
  balanceSummary,
  customerBalance,
  effectiveBalanceOf,
  reconcileBalances,
  runBalanceAlarm,
  saveBalanceSettings,
  storeBalance,
} from './balance'
import { addMonthsClamped, effectiveBalanceAmount, nextBalanceValidUntil } from './balance-contract'
import { deleteCustomer } from './customers'
import { postBalance } from './ledger'
import { listEmailTemplates, saveEmailTemplate } from './notifications'
import { inMain, poShop, restored } from './po.sample'
import { dayIn, dayStart } from './report'

const API = '/api/admin/shopkit'
const ORIGIN = 'https://toko.example'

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

function enableMail(sql: SqlStorage) {
  putSetting(sql, 'mail.enabled', true, null)
  putSetting(sql, 'mail.host', 'smtp.example.com', null)
  putSetting(sql, 'mail.fromAddress', 'toko@example.com', null)
  sql.exec(
    `INSERT INTO settings (key, value, updated_at) VALUES ('mail.password', 'secret', 0)
     ON CONFLICT (key) DO UPDATE SET value = 'secret'`,
  )
}

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x1_0000_0000 }
}

async function makeCustomerSession(customerId: number, now: number) {
  const token = crypto.randomUUID().replaceAll('-', '') + crypto.randomUUID().replaceAll('-', '')
  const hash = (await sessionHash(token))!
  await inMain((sql) => {
    sql.exec(
      'INSERT INTO shopkit_customer_sessions (hash, customer_id, created_at, expires_at, staff_id) VALUES (?, ?, ?, ?, NULL)',
      hash, customerId, now, now + 86_400_000 * 365,
    )
  })
  return { hash, cookie: `shopkit_customer=${token}` }
}

const atWib = (iso: string) => Date.parse(`${iso}+07:00`)

describe('Paket B 16f Part 2: Balance expiry (PADG 32/2025 art. 47 (2) d)', () => {
  it('computes month-end clamping, leap years, and never shortens valid_until', () => {
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonthsClamped('2028-02-29', 12)).toBe('2029-02-28')
    expect(addMonthsClamped('2027-12-31', 1)).toBe('2028-01-31')
    expect(addMonthsClamped('2027-03-31', 1)).toBe('2027-04-30')
    expect(addMonthsClamped('2027-01-31', 12)).toBe('2028-01-31')

    // Never moves earlier when balanceMonths decreases while balance is active.
    expect(nextBalanceValidUntil(50_000, '2028-06-30', '2027-01-10', 3, true)).toBe('2028-06-30')
    // Extends when new proposed date is later.
    expect(nextBalanceValidUntil(50_000, '2027-03-01', '2027-01-10', 12, true)).toBe('2028-01-10')
    // Expired balance starts fresh from today + N months.
    expect(effectiveBalanceAmount(50_000, '2027-01-09', '2027-01-10', true)).toBe(0)
    expect(effectiveBalanceAmount(50_000, '2027-01-10', '2027-01-10', true)).toBe(50_000)
    expect(effectiveBalanceAmount(50_000, '2027-01-09', '2027-01-10', false)).toBe(50_000)
    expect(nextBalanceValidUntil(50_000, '2027-01-09', '2027-01-10', 6, true)).toBe('2027-07-10')
  })

  it('validates Masa berlaku saldo (1–60 months), applies changes from next credit, and never moves on minus', async () => {
    const s = await poShop()
    const bad0 = await call(`${API}/balance`, { method: 'PUT', cookie: s.admin, body: { enabled: true, months: 0 } })
    expect(bad0.status).toBe(422)
    const bad61 = await call(`${API}/balance`, { method: 'PUT', cookie: s.admin, body: { enabled: true, months: 61 } })
    expect(bad61.status).toBe(422)
    const badFloat = await call(`${API}/balance`, { method: 'PUT', cookie: s.admin, body: { enabled: true, months: 12.5 } })
    expect(badFloat.status).toBe(422)
    const ok = await call(`${API}/balance`, { method: 'PUT', cookie: s.admin, body: { enabled: true, months: 1 } })
    expect(ok.status).toBe(200)
    expect(await ok.json()).toMatchObject({ enabled: true, months: 1 })

    const t1 = atWib('2027-01-31T10:00:00')
    await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, t1)
      const r1 = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 100_000, reason: 'Kredit Januari', seen: 0 }, ORIGIN, t1)
      expect(r1).toMatchObject({ ok: true, amount: 100_000, validUntil: '2027-02-28' })

      // Changing setting to 12 months leaves Budi's existing date untouched.
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, t1 + 3600_000)
      expect(customerBalance(sql, s.budi.code, 1, t1 + 3600_000)?.validUntil).toBe('2027-02-28')

      // Staff minus does not move valid_until.
      const r2 = adjustBalance(storage, 1, s.budi.code, { direction: 'subtract', amount: 20_000, reason: 'Koreksi minus', seen: 100_000 }, ORIGIN, atWib('2027-02-05T10:00:00'))
      expect(r2).toMatchObject({ ok: true, amount: 80_000, validUntil: '2027-02-28' })

      // Next credit applies the new 12-month setting (2027-02-05 + 12 = 2028-02-05).
      const r3 = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 10_000, reason: 'Kredit Februari', seen: 80_000 }, ORIGIN, atWib('2027-02-05T12:00:00'))
      expect(r3).toMatchObject({ ok: true, amount: 90_000, validUntil: '2028-02-05' })

      // Lowering setting to 2 months does not shorten 2028-02-05 on a later credit.
      saveBalanceSettings(sql, 1, true, 2, ORIGIN, atWib('2027-02-06T10:00:00'))
      const r4 = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 5_000, reason: 'Kredit kecil', seen: 90_000 }, ORIGIN, atWib('2027-02-06T12:00:00'))
      expect(r4).toMatchObject({ ok: true, amount: 95_000, validUntil: '2028-02-05' })

      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('respects Asia/Jakarta vs Asia/Jayapura day boundaries', async () => {
    const s = await poShop()
    // 2027-01-31 16:00 UTC = 2027-01-31 23:00 WIB (Jakarta) = 2027-02-01 01:00 WIT (Jayapura).
    const moment = Date.parse('2027-01-31T16:00:00Z')
    await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, moment)
      const jkt = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 10_000, reason: 'Kredit WIB', seen: 0 }, ORIGIN, moment)
      expect(jkt).toMatchObject({ ok: true, validUntil: '2027-02-28' })

      // At 2027-02-28 16:00 UTC: still Feb 28 in Jakarta (usable), already Mar 1 in Jayapura (expired!).
      const edge = Date.parse('2027-02-28T16:00:00Z')
      expect(dayIn(edge, 'Asia/Jakarta')).toBe('2027-02-28')
      expect(dayIn(edge, 'Asia/Jayapura')).toBe('2027-03-01')
      expect(customerBalance(sql, s.budi.code, 1, edge)?.amount).toBe(10_000)

      putSetting(sql, 'shopkit.timezone', 'Asia/Jayapura', null)
      expect(customerBalance(sql, s.budi.code, 1, edge)?.amount).toBe(0)
      expect(balanceDeleteBlockReason(sql, sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id, edge)).toBeNull()
    })
  })

  it('handles late alarm, credit after expiry (Hangus first), no double Hangus, and deleteCustomer cleanup', async () => {
    const s = await poShop()
    const budiId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id)
    const rinaId = await inMain((sql) => sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id)
    const budiSess = await makeCustomerSession(budiId, atWib('2027-01-10T10:00:00'))

    await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, atWib('2027-01-10T10:00:00'))
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 50_000, reason: 'Kredit awal Budi', seen: 0 }, ORIGIN, atWib('2027-01-10T10:00:00'))
      adjustBalance(storage, 1, s.siti.code, { direction: 'add', amount: 30_000, reason: 'Kredit awal Rina', seen: 0 }, ORIGIN, atWib('2027-01-10T10:00:00'))

      // Alarm is late by 3 weeks (today = 2027-03-05, valid_until = 2027-02-10).
      const late = atWib('2027-03-05T10:00:00')
      expect(effectiveBalanceOf(sql, budiId, '2027-03-05')).toBe(0)
      expect(customerBalance(sql, s.budi.code, 1, late)?.amount).toBe(0)
      expect(customerBalance(sql, s.budi.code, 1, late)?.validUntil).toBeNull()
      expect(storeBalance(sql, budiSess.hash, 1, late)?.amount).toBe(0)
      expect(balanceSummary(sql, budiSess.hash, late)).toEqual({ amount: 0 })
      expect(balanceDeleteBlockReason(sql, budiId, late)).toBeNull()

      // Spend/minus against expired balance before alarm runs is refused.
      expect(adjustBalance(storage, 1, s.budi.code, { direction: 'subtract', amount: 1_000, reason: 'Coba kurangi', seen: 0 }, ORIGIN, late)).toEqual({
        status: 409,
        error: 'Saldo tidak cukup.',
      })

      // Credit arriving before alarm runs: books Hangus (-50.000) first, then credit (+20.000).
      const credited = adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 20_000, reason: 'Kredit baru', seen: 0 }, ORIGIN, late)
      expect(credited).toMatchObject({ ok: true, amount: 20_000, expiredAmount: 50_000, validUntil: '2027-04-05' })
      const kinds = sql.exec<{ kind: string; delta: number; after: number }>(
        'SELECT kind, delta, after FROM shopkit_balance_entries WHERE customer_id = ? ORDER BY id ASC',
        budiId,
      ).toArray()
      expect(kinds).toEqual([
        { kind: 'staff', delta: 50_000, after: 50_000 },
        { kind: 'expire', delta: -50_000, after: 0 },
        { kind: 'staff', delta: 20_000, after: 20_000 },
      ])

      // Alarm runs twice: expires Rina once, does NOT expire Budi again.
      const run1 = runBalanceAlarm(sql, late)
      expect(run1.expired).toBe(1)
      const run2 = runBalanceAlarm(sql, late + 60_000)
      expect(run2.expired).toBe(0)
      expect(customerBalance(sql, s.siti.code, 1, late)?.amount).toBe(0)
      expect(customerBalance(sql, s.budi.code, 1, late)?.amount).toBe(20_000)
      expect(reconcileBalances(sql).ok).toBe(true)

      // Customer deletion with an expired unswept balance succeeds and keeps totals exact.
      adjustBalance(storage, 1, s.siti.code, { direction: 'add', amount: 15_000, reason: 'Kredit kedua', seen: 0 }, ORIGIN, late)
      const rinaAfter = atWib('2027-05-01T10:00:00')
      expect(balanceDeleteBlockReason(sql, rinaId, rinaAfter)).toBeNull()
      // Force expiry path inside deleteCustomer (using real Date.now() vs backdated valid_until).
      sql.exec('UPDATE shopkit_customer_balances SET valid_until = ? WHERE customer_id = ?', '2020-01-01', rinaId)
      expect(deleteCustomer(sql, s.siti.code)).toEqual({ ok: true })
      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('pauses expiry while Saldo Pelanggan is off and grants at least 30 days when switched back on', async () => {
    const s = await poShop()
    await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      enableMail(sql)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, atWib('2027-01-10T10:00:00'))
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 40_000, reason: 'Kredit Budi', seen: 0 }, ORIGIN, atWib('2027-01-10T10:00:00'))
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, atWib('2027-01-10T10:00:00'))
      adjustBalance(storage, 1, s.siti.code, { direction: 'add', amount: 60_000, reason: 'Kredit Rina', seen: 0 }, ORIGIN, atWib('2027-01-10T10:00:00'))

      // Switch off on 2027-02-05 (Budi valid until 2027-02-10, Rina valid until 2028-01-10).
      saveBalanceSettings(sql, 1, false, undefined, ORIGIN, atWib('2027-02-05T10:00:00'))
      const muchLater = atWib('2027-06-01T10:00:00')
      expect(balanceDue(sql, muchLater)).toBeNull()
      expect(runBalanceAlarm(sql, muchLater)).toEqual({ expired: 0, warned: 0 })
      expect(customerBalance(sql, s.budi.code, 1, muchLater)?.amount).toBe(40_000)
      expect(balanceSettings(sql, muchLater).expiring30).toEqual({ count: 0, amount: 0 })

      // Re-enable on 2027-06-01: Budi gets at least +30 days (2027-07-01); Rina keeps 2028-01-10.
      saveBalanceSettings(sql, 1, true, undefined, ORIGIN, muchLater)
      expect(customerBalance(sql, s.budi.code, 1, muchLater)?.validUntil).toBe('2027-07-01')
      expect(customerBalance(sql, s.siti.code, 1, muchLater)?.validUntil).toBe('2028-01-10')
      expect(balanceSettings(sql, muchLater).expiring30).toEqual({ count: 1, amount: 40_000 })

      // Re-enable day itself does not send email yet; next day sends once.
      expect(runBalanceAlarm(sql, muchLater).warned).toBe(0)
      expect(runBalanceAlarm(sql, atWib('2027-06-02T09:00:00')).warned).toBe(1)
      expect(runBalanceAlarm(sql, atWib('2027-06-03T09:00:00')).warned).toBe(0)
      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('TC-81: Saldo Akan Hangus is ON by default, skips credit day, re-warns when extended, skips bad emails without looping', async () => {
    const s = await poShop()
    await inMain((sql, storage) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      enableMail(sql)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, atWib('2027-02-01T10:00:00'))

      const tpl = listEmailTemplates(sql).templates.find((t) => t.key === 'balance_expiring')
      expect(tpl?.enabled).toBe(true)

      // 2027-02-01 + 1 month = 2027-03-01 (28 days away: inside 30-day window!).
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 50_000, reason: 'Kredit Feb', seen: 0 }, ORIGIN, atWib('2027-02-01T10:00:00'))
      // Malformed email address must never throw or roll back the batch.
      sql.exec('UPDATE shopkit_customers SET email = ? WHERE code = ?', 'rina@bad,example.com', s.siti.code)
      adjustBalance(storage, 1, s.siti.code, { direction: 'add', amount: 25_000, reason: 'Kredit Rina', seen: 0 }, ORIGIN, atWib('2027-02-01T10:00:00'))

      // Never sent on the day of the credit itself.
      expect(runBalanceAlarm(sql, atWib('2027-02-01T15:00:00')).warned).toBe(0)
      // Must not return "now" again on the same day.
      expect(balanceDue(sql, atWib('2027-02-01T16:00:00'))).toBe(dayStart('2027-02-02', 'Asia/Jakarta'))

      // Next day (2027-02-02): sends to Budi, skips Rina's bad email without throwing.
      expect(runBalanceAlarm(sql, atWib('2027-02-02T09:00:00')).warned).toBe(1)
      expect(runBalanceAlarm(sql, atWib('2027-02-02T10:00:00')).warned).toBe(0)
      expect(balanceDue(sql, atWib('2027-02-02T10:00:00'))).toBe(dayStart('2027-02-03', 'Asia/Jakarta'))

      const queued = sql.exec<{ to_address: string; subject: string; text_body: string }>(
        "SELECT to_address, subject, text_body FROM mail_outbox WHERE subject LIKE 'Saldo kamu di%' ORDER BY id ASC",
      ).toArray()
      expect(queued).toHaveLength(1)
      expect(queued[0]!.subject).toContain('1 Maret 2027')
      expect(queued[0]!.text_body).toContain('Rp50.000')
      expect(queued[0]!.text_body).toContain(`${ORIGIN}/akun/saldo`)

      // Prolonged date (2027-02-10 + 1 month = 2027-03-10) gets a new reminder starting the next day.
      adjustBalance(storage, 1, s.budi.code, { direction: 'add', amount: 10_000, reason: 'Perpanjang', seen: 50_000 }, ORIGIN, atWib('2027-02-10T10:00:00'))
      expect(runBalanceAlarm(sql, atWib('2027-02-10T12:00:00')).warned).toBe(0)
      expect(runBalanceAlarm(sql, atWib('2027-02-11T09:00:00')).warned).toBe(1)
      expect(sql.exec<{ n: number }>("SELECT count(*) AS n FROM mail_outbox WHERE subject LIKE 'Saldo kamu di%'").one().n).toBe(2)

      // Turning template off makes balanceDue skip notice wakeup (wakes for Siti's earliest Hangus on 2027-03-02).
      saveEmailTemplate(sql, 'balance_expiring', { enabled: false, subject: tpl!.subject, body: tpl!.body })
      expect(balanceDue(sql, atWib('2027-02-11T10:00:00'))).toBe(dayStart('2027-03-02', 'Asia/Jakarta'))
    })
  })

  it('maintains exact invariants across random credits, spends, setting changes, off/on, and moving clock, plus backup restore', async () => {
    const s = await poShop()
    const ids = await inMain((sql) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      enableMail(sql)
      const list = [
        sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id,
        sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.siti.code).one().id,
      ]
      for (let i = 0; i < 6; i++) {
        list.push(sql.exec<{ id: number }>(
          `INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, type, newsletter, tags, notes, created_at, updated_at)
           VALUES (?, ?, '', ?, '', 'login', 0, '', '', 0, 0) RETURNING id`,
          `C-RND${String(i).padStart(2, '0')}`, `R${i}`, `rnd${i}@example.com`,
        ).one().id)
      }
      saveBalanceSettings(sql, 1, true, 2, ORIGIN, atWib('2027-01-01T10:00:00'))
      return list
    })

    const next = rng(20270101)
    let now = atWib('2027-01-01T10:00:00')
    let enabled = true

    await inMain((sql) => {
      for (let step = 0; step < 600; step++) {
        now += Math.floor(next() * 4) * 86_400_000 + Math.floor(next() * 12) * 3_600_000
        const today = dayIn(now, 'Asia/Jakarta')
        const roll = next()
        if (roll < 0.08) {
          enabled = !enabled
          const months = 1 + Math.floor(next() * 12)
          saveBalanceSettings(sql, 1, enabled, months, ORIGIN, now)
        } else if (roll < 0.14) {
          const months = 1 + Math.floor(next() * 24)
          saveBalanceSettings(sql, 1, enabled, months, ORIGIN, now)
        } else if (roll < 0.35) {
          runBalanceAlarm(sql, now)
        } else {
          const cid = ids[Math.floor(next() * ids.length)]!
          if (next() < 0.65) {
            const delta = (1 + Math.floor(next() * 10)) * 5_000
            postBalance(sql, { customerId: cid, delta, kind: 'staff', reason: `cr-${step}`, at: now })
          } else {
            const usable = effectiveBalanceOf(sql, cid, today)
            if (usable > 0) {
              const delta = -Math.min(usable, (1 + Math.floor(next() * 5)) * 5_000)
              postBalance(sql, { customerId: cid, delta, kind: 'order_pay', reason: `sp-${step}`, at: now })
            }
          }
        }
        if (step % 50 === 49) {
          expect(reconcileBalances(sql).ok).toBe(true)
        }
      }
      expect(reconcileBalances(sql).ok).toBe(true)
      // Verify no duplicate Hangus entries occur on a repeated alarm run at the same moment.
      const before = sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_balance_entries WHERE kind = 'expire'").one().n
      runBalanceAlarm(sql, now)
      const second = runBalanceAlarm(sql, now)
      expect(second.expired).toBe(0)
      const after = sql.exec<{ n: number }>("SELECT count(*) AS n FROM shopkit_balance_entries WHERE kind = 'expire'").one().n
      expect(after).toBeGreaterThanOrEqual(before)
      expect(reconcileBalances(sql).ok).toBe(true)
    })

    // Backup & restore keeps expiry columns and alarm state intact.
    await restored((sql) => {
      expect(reconcileBalances(sql).ok).toBe(true)
      const alarmRow = sql.exec<{ id: number }>('SELECT id FROM shopkit_balance_alarm WHERE id = 1').toArray()
      expect(alarmRow).toHaveLength(1)
    })
  })

  it('measures cost of a day where 5,000 balances expire and O(1) balanceDue', async () => {
    await poShop()
    const expireDay = '2027-03-01'
    const runAt = atWib('2027-03-02T01:00:00')
    await inMain((sql) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, atWib('2026-03-01T10:00:00'))
      enableMail(sql)
      for (let i = 0; i < 5_000; i++) {
        const cid = sql.exec<{ id: number }>(
          `INSERT INTO shopkit_customers (code, first_name, last_name, email, phone, type, newsletter, tags, notes, created_at, updated_at)
           VALUES (?, ?, '', ?, '', 'login', 0, '', '', 0, 0) RETURNING id`,
          `C-EXP${String(i).padStart(4, '0')}`, `E${i}`, `exp${i}@example.com`,
        ).one().id
        sql.exec(
          `INSERT INTO shopkit_balance_entries (customer_id, delta, after, kind, month, reason, at) VALUES (?, 10000, 10000, 'staff', '2026-03', 'seed', ?)`,
          cid, atWib('2026-03-01T10:00:00'),
        )
        sql.exec(
          `INSERT INTO shopkit_customer_balances (customer_id, amount, valid_until, warn_until, last_credit_day, updated_at)
           VALUES (?, 10000, ?, ?, '2026-03-01', ?)`,
          cid, expireDay, expireDay, atWib('2026-03-01T10:00:00'),
        )
      }
      sql.exec('UPDATE shopkit_balance_totals SET total_held = 50000000, customer_count = 5000 WHERE id = 1')
      sql.exec("INSERT INTO shopkit_balance_monthly (month, kind, in_amount, out_amount) VALUES ('2026-03', 'staff', 50000000, 0)")

      const dueBefore = measureRows(sql, () => balanceDue(sql, atWib('2027-02-20T10:00:00')))
      // Settings reads + 1 row from expiry index + 0 rows from warn index (O(1) even with 5,000 customers).
      expect(dueBefore.read).toBeLessThanOrEqual(12)

      const overview = measureRows(sql, () => balanceOverview(sql, { page: 1, size: 20 }, atWib('2027-02-20T10:00:00')))
      expect(overview.result.expiring30).toEqual({ count: 5_000, amount: 50_000_000 })

      let batches = 0, totalRead = 0, totalWritten = 0, totalExpired = 0
      for (;;) {
        const step = measureRows(sql, () => runBalanceAlarm(sql, runAt))
        totalRead += step.read
        totalWritten += step.written
        totalExpired += step.result.expired
        if (step.result.expired === 0) break
        batches++
      }
      expect(totalExpired).toBe(5_000)
      expect(batches).toBe(25)
      expect(balanceDue(sql, runAt)).toBeNull()
      expect(reconcileBalances(sql).ok).toBe(true)
      console.log('BALANCE_EXPIRY_5K:', JSON.stringify({
        dueRead: dueBefore.read,
        overviewRead: overview.read,
        batches,
        totalExpired,
        totalRead,
        totalWritten,
      }))
    })
  }, 30_000)

  it('F1: ledger postBalance refuses spending an expired balance even before the alarm runs', async () => {
    const s = await poShop()
    await inMain((sql) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 1, ORIGIN, atWib('2027-01-10T10:00:00'))
      const budiId = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id
      postBalance(sql, { customerId: budiId, delta: 1_000, kind: 'staff', reason: 'Kredit', at: atWib('2027-01-10T10:00:00') })
      expect(() =>
        postBalance(sql, { customerId: budiId, delta: -400, kind: 'order_pay', reason: 'Pakai lewat tanggal', at: atWib('2027-03-01T10:00:00') }),
      ).toThrow('Balance has expired')
      // Still untouched until Hangus or a credit runs.
      expect(sql.exec<{ amount: number }>('SELECT amount FROM shopkit_customer_balances WHERE customer_id = ?', budiId).one().amount).toBe(1_000)
      expect(reconcileBalances(sql).ok).toBe(true)
    })
  })

  it('F2: Cocokkan stays clean after changing shopkit.timezone because month is stored on each entry', async () => {
    const s = await poShop()
    await inMain((sql) => {
      putSetting(sql, 'shopkit.timezone', 'Asia/Jakarta', null)
      saveBalanceSettings(sql, 1, true, 12, ORIGIN, atWib('2027-01-31T22:30:00'))
      const budiId = sql.exec<{ id: number }>('SELECT id FROM shopkit_customers WHERE code = ?', s.budi.code).one().id
      // 2027-01-31 22:30 WIB = 2027-02-01 00:30 WIT.
      const res = postBalance(sql, { customerId: budiId, delta: 25_000, kind: 'staff', reason: 'Akhir Januari', at: atWib('2027-01-31T22:30:00') })
      expect(sql.exec<{ month: string }>('SELECT month FROM shopkit_balance_entries WHERE id = ?', res.id).one().month).toBe('2027-01')
      // Switch store timezone to Asia/Jayapura — reconcile must still report 0 differences.
      putSetting(sql, 'shopkit.timezone', 'Asia/Jayapura', null)
      const rec = reconcileBalances(sql)
      expect(rec.ok).toBe(true)
      expect(rec.differences).toEqual([])
    })
  })
})
