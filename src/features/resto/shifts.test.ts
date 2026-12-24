import { describe, expect, it } from 'vitest'
import { api, inMain, member, openShift } from './test-helpers'
import { addItem, audit, base, bill, co, key, tea, world, type Bill, type World } from './test-world'

// Cashier shifts (SPEC "Cashier shifts", AC-22 to AC-26). The fixture gives boss (A and B), cashier, and supervisor
// (A) an open shift with no float; `cashier2` below starts without one.

type Failure = { error?: string; current?: Record<string, unknown> }
type Shift = { id: number; number: string; businessDate: string; userId: number; userName: string; openingFloat: number; closedAt: string | null; closedByName: string | null; forced: boolean; counted: number | null; expected: number | null; difference: number | null; note: string }
type Totals = { billCount: number; sales: number; payments: { method: string; amount: number }[]; cashSales: number; cashIn: number; cashOut: number; paidVoids: { count: number; amount: number } }
type Recap = { shift: Shift; movements: { kind: string; amount: number; reason: string; actorName: string }[]; openBills: number; totals: Totals | null }
type Account = { id: number; cookie: string }

const shifts = (outletId: number) => `${base(outletId)}/shifts`
const open = (who: Account, outletId: number, openingFloat = 0, k = key()) => api<{ recap: Recap } & Failure>(shifts(outletId), who.cookie, 'POST', { key: k, openingFloat })
const current = async (w: World, who: Account) => (await api<{ recap: Recap | null }>(`${shifts(w.a)}/current`, who.cookie)).body.recap
const view = (w: World, who: Account, shiftId: number, outletId = w.a) => api<{ recap: Recap } & Failure>(`${shifts(outletId)}/${shiftId}`, who.cookie)
const cash = (w: World, who: Account, shiftId: number, kind: string, amount: number, reason = 'Tambah modal', k = key()) => api<{ recap: Recap; replayed?: true } & Failure>(`${shifts(w.a)}/${shiftId}/cash`, who.cookie, 'POST', { key: k, kind, amount, reason })
const close = (w: World, who: Account, shiftId: number, counted: number, note?: string) =>
  api<{ recap: Recap } & Failure>(`${shifts(w.a)}/${shiftId}/close`, who.cookie, 'POST', { counted, ...(note === undefined ? {} : { note }) })
const forceClose = (w: World, who: Account, shiftId: number, counted: number, note?: string) =>
  api<{ recap: Recap } & Failure>(`${shifts(w.a)}/${shiftId}/force-close`, who.cookie, 'POST', { counted, ...(note === undefined ? {} : { note }) })
const settle = (w: World, who: Account, billId: number, payments: { method: string; amount: number }[], cashTendered?: number) =>
  api<{ bill: Bill } & Failure>(`${base(w.a)}/bills/${billId}/settle`, who.cookie, 'POST', { key: key(), payments, ...(cashTendered ? { cashTendered } : {}) })
const fixtureShift = async (w: World, who: Account) => (await current(w, who))!.shift.id

/** A second cashier at outlet A, without a shift. */
async function withCashier2(w: World): Promise<Account> {
  const account = await member(w.admin, 'cashier2')
  await api(co(w, 'members'), w.boss.cookie, 'POST', { username: 'cashier2' })
  await api(co(w, `members/${account.id}/outlets/${w.a}`), w.boss.cookie, 'PUT', { role: 'cashier' })
  return account
}

/** An open bill at outlet A with `teas` Es Teh (8000 each) and `rice` Nasi (15000 each), made by `who`. */
async function order(w: World, who: Account, teas: number, rice = 0) {
  const b = await bill(w, {}, who.cookie)
  if (teas) await addItem(w, b.id, tea(w, { qty: teas }), who.cookie)
  if (rice) await addItem(w, b.id, { productId: w.rice, qty: rice }, who.cookie)
  return b
}

describe('a shift is required to settle (AC-22)', () => {
  it('rejects a settlement without an open shift of the actor, writing nothing', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const b = await order(w, cashier2, 1)
    const refused = await settle(w, cashier2, b.id, [{ method: 'CASH', amount: 8000 }])
    expect(refused.status).toBe(409)
    expect(refused.body.current).toMatchObject({ status: 'OPEN', shift: null })
    const rows = await inMain(sql => ({
      settlements: sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM resto_settlements').one().n,
      operations: sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM resto_operations WHERE kind = 'bill.settle'").one().n,
      status: sql.exec<{ status: string }>('SELECT status FROM resto_bills WHERE id = ?', b.id).one().status,
    }))
    expect(rows).toEqual({ settlements: 0, operations: 0, status: 'OPEN' })
    expect((await audit()).some(r => r.action === 'bill.settle')).toBe(false)
    // After opening a shift the same bill settles, and the settlement records that shift.
    const opened = await open(cashier2, w.a, 0)
    expect((await settle(w, cashier2, b.id, [{ method: 'CASH', amount: 8000 }])).status).toBe(201)
    expect(await inMain(sql => sql.exec<{ shift_id: number }>('SELECT shift_id FROM resto_settlements WHERE bill_id = ?', b.id).one().shift_id)).toBe(opened.body.recap.shift.id)
  })

  it('allows one open shift per account and outlet, but one at each of two outlets', async () => {
    const w = await world()
    const again = await open(w.staff.cashier, w.a)
    expect(again.status).toBe(409)
    expect(again.body.current).toEqual({ shiftId: await fixtureShift(w, w.staff.cashier) })
    const boss = (await api<{ shifts: Shift[] }>(`${shifts(w.b)}?status=open`, w.boss.cookie)).body.shifts
    expect(boss.map(s => s.userId)).toEqual([w.boss.id]) // the boss has one at B as well as one at A
    expect((await open(w.staff.waiter, w.a)).status).toBe(403)
    expect((await open(w.staff.kitchen, w.a)).status).toBe(403)
    expect((await api(shifts(w.a), w.staff.cashier.cookie, 'POST', { key: key(), openingFloat: -1 })).status).toBe(400)
  })

  it('numbers shifts per outlet and local day, and keeps each cashier to their own settlements', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const mine = (await open(cashier2, w.a, 50000)).body.recap.shift
    expect(mine.number).toMatch(/^AAA-S-\d{8}-04$/) // boss, cashier, and supervisor opened 01 to 03 in the fixture
    const b1 = await order(w, w.staff.cashier, 1)
    const b2 = await order(w, cashier2, 0, 1)
    await settle(w, w.staff.cashier, b1.id, [{ method: 'CASH', amount: 8000 }])
    await settle(w, cashier2, b2.id, [{ method: 'CASH', amount: 15000 }])
    const first = (await view(w, w.staff.supervisor, await fixtureShift(w, w.staff.cashier))).body.recap
    const second = (await view(w, w.staff.supervisor, mine.id)).body.recap
    expect([first.shift.expected, first.totals!.billCount]).toEqual([8000, 1])
    expect([second.shift.expected, second.totals!.billCount]).toEqual([65000, 1])
  })
})

describe('expected cash and closing (AC-23)', () => {
  it('counts float, cash allocations, and cash in and out; never tender, change, other methods, or paid voids', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 100000)).body.recap.shift
    const cashBill = await order(w, cashier2, 1) // 8000 cash, tendered 10000
    await settle(w, cashier2, cashBill.id, [{ method: 'CASH', amount: 8000 }], 10000)
    const qris = await order(w, cashier2, 0, 1) // 15000 QRIS
    await settle(w, cashier2, qris.id, [{ method: 'QRIS', amount: 15000 }])
    const split = await order(w, cashier2, 1, 1) // 23000: 3000 cash + 20000 QRIS
    await settle(w, cashier2, split.id, [{ method: 'CASH', amount: 3000 }, { method: 'QRIS', amount: 20000 }])
    await api(`${base(w.a)}/menu/${w.rice}`, w.boss.cookie, 'PUT', { price: 0 })
    const zero = await order(w, cashier2, 0, 1)
    expect((await settle(w, cashier2, zero.id, [])).status).toBe(201)
    // A paid void: the voided Es Teh stays in the shift's cash (no refunds exist).
    const voided = await order(w, cashier2, 1)
    await api(`${base(w.a)}/bills/${voided.id}/submit`, cashier2.cookie, 'POST', {})
    await settle(w, cashier2, voided.id, [{ method: 'CASH', amount: 8000 }])
    const line = (await api<{ bill: Bill }>(`${base(w.a)}/bills/${voided.id}`, w.boss.cookie)).body.bill.items[0]
    expect((await api(`${base(w.a)}/items/${line.id}/status`, w.staff.supervisor.cookie, 'POST', { from: 'SENT', to: 'VOID', reason: 'tumpah' })).status).toBe(200)
    expect((await cash(w, cashier2, shift.id, 'IN', 20000)).status).toBe(201)
    expect((await cash(w, cashier2, shift.id, 'OUT', 5000, 'Belanja es batu')).status).toBe(201)
    const expected = 100000 + 8000 + 3000 + 8000 + 20000 - 5000
    const recap = (await view(w, w.staff.supervisor, shift.id)).body.recap
    expect(recap.shift.expected).toBe(expected)
    expect(recap.totals).toEqual({
      billCount: 5, sales: 8000 + 15000 + 23000 + 0 + 8000, payments: [{ method: 'CASH', amount: 19000 }, { method: 'QRIS', amount: 35000 }],
      cashSales: 19000, cashIn: 20000, cashOut: 5000, paidVoids: { count: 1, amount: 8000 }, refunds: { count: 0, cash: 0 },
    })
    expect(recap.movements.map(m => [m.kind, m.amount, m.reason, m.actorName])).toEqual([['IN', 20000, 'Tambah modal', 'cashier2'], ['OUT', 5000, 'Belanja es batu', 'cashier2']])
  })

  it('hides expected cash from the owner until the count, and needs a note for a difference', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 50000)).body.recap.shift
    const b = await order(w, cashier2, 1)
    await settle(w, cashier2, b.id, [{ method: 'CASH', amount: 8000 }])
    const blind = await current(w, cashier2)
    expect(blind!.totals).toBeNull()
    expect(blind!.shift.expected).toBeNull()
    expect((await view(w, cashier2, shift.id)).body.recap.totals).toBeNull()
    const short = await close(w, cashier2, shift.id, 57000)
    expect(short.status).toBe(409)
    expect(short.body.current).toEqual({ counted: 57000, expected: 58000, difference: -1000 })
    expect((await current(w, cashier2))!.shift.closedAt).toBeNull() // nothing written
    const done = await close(w, cashier2, shift.id, 57000, 'Kembalian kurang')
    expect(done.status).toBe(200)
    expect(done.body.recap.shift).toMatchObject({ counted: 57000, expected: 58000, difference: -1000, note: 'Kembalian kurang', closedByName: 'cashier2', forced: false })
    expect(done.body.recap.totals!.sales).toBe(8000)
    expect((await audit()).find(r => r.action === 'shift.close')).toMatchObject({ entity_id: String(shift.id), reason: 'Kembalian kurang', detail: `${shift.number}: dihitung 57000, seharusnya 58000, selisih -1000` })
    expect(await current(w, cashier2)).toBeNull()
  })

  it('closes an exact count without a note, and then rejects cash, settlements, another close, and edits', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 10000)).body.recap.shift
    expect((await close(w, cashier2, shift.id, 10000)).status).toBe(200)
    expect((await cash(w, cashier2, shift.id, 'IN', 1000)).status).toBe(409)
    expect((await close(w, cashier2, shift.id, 10000)).status).toBe(409)
    const b = await order(w, cashier2, 1)
    expect((await settle(w, cashier2, b.id, [{ method: 'CASH', amount: 8000 }])).status).toBe(409)
    await inMain(sql => {
      expect(() => sql.exec("UPDATE resto_shifts SET note = 'x' WHERE id = ?", shift.id)).toThrow()
      expect(() => sql.exec("INSERT INTO resto_cash_movements (shift_id, outlet_id, kind, amount, reason, actor_user_id, at) VALUES (?, ?, 'IN', 1, 'x', ?, 'x')", shift.id, w.a, cashier2.id)).toThrow()
      expect(() => sql.exec('DELETE FROM resto_shifts WHERE id = ?', shift.id)).toThrow()
    })
  })

  it('validates cash movements and lets only the owner record them', async () => {
    const w = await world()
    const id = await fixtureShift(w, w.staff.cashier)
    expect((await cash(w, w.staff.cashier, id, 'IN', 0)).status).toBe(400)
    expect((await cash(w, w.staff.cashier, id, 'SIDEWAYS', 100)).status).toBe(400)
    expect((await cash(w, w.staff.cashier, id, 'OUT', 100, '')).status).toBe(400)
    expect((await cash(w, w.staff.supervisor, id, 'IN', 100)).status).toBe(404)
    expect((await cash(w, w.staff.cashier, id, 'OUT', 100, 'Setor ke pemilik')).status).toBe(201)
    expect((await audit()).find(r => r.action === 'shift.cash_out')).toMatchObject({ reason: 'Setor ke pemilik', entity_id: String(id) })
  })
})

describe('races and retries (AC-24)', () => {
  it('counts a settlement made before the close and refuses one after it; the database refuses a closed shift too', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 0)).body.recap.shift
    const before = await order(w, cashier2, 1)
    const after = await order(w, cashier2, 1)
    await settle(w, cashier2, before.id, [{ method: 'CASH', amount: 8000 }])
    expect((await close(w, cashier2, shift.id, 8000)).body.recap.shift.expected).toBe(8000)
    expect((await settle(w, cashier2, after.id, [{ method: 'CASH', amount: 8000 }])).status).toBe(409)
    await inMain(sql => {
      expect(() => sql.exec(`INSERT INTO resto_settlements (bill_id, outlet_id, company_id, business_date, total, settled_by, settled_at, shift_id)
        VALUES (?, ?, ?, '2026-01-01', 8000, ?, 'x', ?)`, after.id, w.a, w.companyId, cashier2.id, shift.id)).toThrow()
    })
  })

  it('returns the same shift for a retried open, and refuses the key for another request', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const k = key()
    const first = await open(cashier2, w.a, 25000, k)
    const retry = await open(cashier2, w.a, 25000, k)
    expect([first.status, retry.status]).toEqual([201, 200])
    expect(retry.body.recap.shift.id).toBe(first.body.recap.shift.id)
    expect((await open(cashier2, w.a, 30000, k)).status).toBe(409)
    expect((await audit()).filter(r => r.action === 'shift.open' && r.entity_id === String(first.body.recap.shift.id))).toHaveLength(1)
  })
})

describe('supervision (AC-25)', () => {
  it('lets a supervisor force-close a forgotten shift with counted cash and a reason, audited with both actors', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 20000)).body.recap.shift
    expect((await forceClose(w, w.staff.supervisor, shift.id, 20000)).status).toBe(400)
    expect((await forceClose(w, w.staff.cashier, shift.id, 20000, 'lupa')).status).toBe(403)
    const done = await forceClose(w, w.staff.supervisor, shift.id, 19000, 'Kasir lupa menutup')
    expect(done.status).toBe(200)
    expect(done.body.recap.shift).toMatchObject({ forced: true, closedByName: 'supervisor', userName: 'cashier2', difference: -1000, note: 'Kasir lupa menutup' })
    const row = (await audit()).find(r => r.action === 'shift.force_close')!
    expect(row.detail).toBe(`${shift.number} milik cashier2: dihitung 19000, seharusnya 20000, selisih -1000`)
    expect(row.reason).toBe('Kasir lupa menutup')
    const actor = await inMain(sql => sql.exec<{ actor_user_id: number }>("SELECT actor_user_id FROM resto_audit WHERE action = 'shift.force_close'").one().actor_user_id)
    expect(actor).toBe(w.staff.supervisor.id)
  })

  it('keeps cashiers to their own shifts and supervisors to their own outlets', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const theirs = (await open(cashier2, w.a, 0)).body.recap.shift
    expect((await view(w, w.staff.cashier, theirs.id)).status).toBe(404)
    expect((await close(w, w.staff.cashier, theirs.id, 0)).status).toBe(404)
    const listed = (await api<{ shifts: Shift[] }>(shifts(w.a), w.staff.cashier.cookie)).body.shifts
    expect(listed.map(s => s.userId)).toEqual([w.staff.cashier.id])
    const all = (await api<{ shifts: Shift[] }>(shifts(w.a), w.staff.supervisor.cookie)).body.shifts
    expect(all.map(s => s.userName).sort()).toEqual(['boss', 'cashier', 'cashier2', 'supervisor'])
    expect(all.find(s => s.id === theirs.id)!.expected).toBeNull() // still open: no figure before the count
    const bShift = (await api<{ shifts: Shift[] }>(shifts(w.b), w.boss.cookie)).body.shifts[0]
    expect((await api(shifts(w.b), w.staff.supervisor.cookie)).status).toBe(404)
    expect((await view(w, w.staff.supervisor, bShift.id, w.b)).status).toBe(404)
    expect((await view(w, w.staff.supervisor, bShift.id)).status).toBe(404) // B's shift through A's URL
    expect((await api(`${shifts(w.a)}?status=sideways`, w.boss.cookie)).status).toBe(400)
  })

  it('filters the list by state, difference, cashier, and opening date', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 0)).body.recap.shift
    await close(w, cashier2, shift.id, 500, 'lebih')
    const list = async (q: string) => (await api<{ shifts: Shift[] }>(`${shifts(w.a)}?${q}`, w.boss.cookie)).body.shifts.map(s => s.userName).sort()
    expect(await list('status=closed')).toEqual(['cashier2'])
    expect(await list('status=open')).toEqual(['boss', 'cashier', 'supervisor'])
    expect(await list('difference=1')).toEqual(['cashier2'])
    expect(await list(`userId=${cashier2.id}`)).toEqual(['cashier2'])
    expect(await list(`from=${shift.businessDate}&to=${shift.businessDate}`)).toEqual(['boss', 'cashier', 'cashier2', 'supervisor'])
    expect(await list('from=2001-01-01&to=2001-01-02')).toEqual([])
  })
})

describe('the shift recap and the sales report (AC-26)', () => {
  it('matches the sales report filtered by that shift, and by that cashier', async () => {
    const w = await world()
    const cashier2 = await withCashier2(w)
    const shift = (await open(cashier2, w.a, 0)).body.recap.shift
    const one = await order(w, cashier2, 2)
    const two = await order(w, cashier2, 1, 1)
    await settle(w, cashier2, one.id, [{ method: 'CASH', amount: 16000 }])
    const paid = await settle(w, cashier2, two.id, [{ method: 'CASH', amount: 3000 }, { method: 'DEBIT', amount: 20000 }])
    const other = await order(w, w.staff.cashier, 1) // another shift's sale stays out
    await settle(w, w.staff.cashier, other.id, [{ method: 'QRIS', amount: 8000 }])
    const recap = (await close(w, cashier2, shift.id, 19000)).body.recap
    const day = paid.body.bill.settlement!.businessDate
    type Report = { totals: { billCount: number; sales: number; payments: { method: string; amount: number }[] }; bills: { id: number }[] }
    const report = async (q: string) => (await api<Report>(`${base(w.a)}/reports?from=${day}&to=${day}&${q}`, w.boss.cookie)).body
    for (const q of [`shiftId=${shift.id}`, `cashierId=${cashier2.id}`]) {
      const r = await report(q)
      expect(r.totals).toMatchObject({ billCount: recap.totals!.billCount, sales: recap.totals!.sales, payments: recap.totals!.payments })
      expect(r.bills.map(b => b.id).sort()).toEqual([one.id, two.id].sort())
    }
    expect(recap.totals).toMatchObject({ billCount: 2, sales: 39000, payments: [{ method: 'CASH', amount: 19000 }, { method: 'DEBIT', amount: 20000 }] })
    expect((await report('')).totals.sales).toBe(47000)
    expect((await api(`${base(w.a)}/reports?from=${day}&to=${day}&shiftId=abc`, w.boss.cookie)).status).toBe(400)
  })
})

describe('a retried cash movement', () => {
  it('is recorded once, also when the retry arrives after the close; another movement with the same key is refused', async () => {
    const w = await world()
    const id = await fixtureShift(w, w.staff.cashier)
    const k = key()
    expect((await cash(w, w.staff.cashier, id, 'OUT', 5000, 'Belanja', k)).status).toBe(201)
    const again = await cash(w, w.staff.cashier, id, 'OUT', 5000, 'Belanja', k)
    expect(again.body.replayed).toBe(true)
    expect(again.body.recap.movements).toHaveLength(1)
    expect((await cash(w, w.staff.cashier, id, 'OUT', 6000, 'Belanja', k)).status).toBe(409)
    expect((await close(w, w.staff.cashier, id, 0, 'selisih')).status).toBe(200)
    const late = await cash(w, w.staff.cashier, id, 'OUT', 5000, 'Belanja', k)
    expect(late.body.replayed).toBe(true)
    expect(late.body.recap.movements).toHaveLength(1)
  })
})
