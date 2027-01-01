import { describe, expect, it } from 'vitest'
import { api, inMain, member, setupCompany } from './test-helpers'

type World = Awaited<ReturnType<typeof setupCompany>>
type Station = { id: number; name: string; active: boolean }
type Table = { id: number; label: string; area: string; capacity: number | null; active: boolean }
type StaffRow = { userId: number; username: string; displayName?: string; role: string; stationIds: number[] }

const base = (outletId: number) => `/api/resto/outlets/${outletId}`
const audit = () => inMain(sql => sql.exec<{ action: string; entity: string; entity_id: string | null; outlet_id: number | null; detail: string | null }>('SELECT action, entity, entity_id, outlet_id, detail FROM resto_audit ORDER BY id').toArray())
const actions = async () => (await audit()).map(row => row.action)

/** A new account holding `role` at `outletId` of the company, set up through the real APIs. */
async function staffAt(w: World, outletId: number, role: string, username: string) {
  const account = await member(w.admin, username)
  expect((await api(`/api/resto/companies/${w.companyId}/members`, w.boss.cookie, 'POST', { username })).status).toBe(201)
  expect((await api(`/api/resto/companies/${w.companyId}/members/${account.id}/outlets/${outletId}`, w.boss.cookie, 'PUT', { role })).status).toBe(200)
  return account
}

const newStation = async (cookie: string, outletId: number, name: string) => {
  const result = await api<{ station: Station }>(`${base(outletId)}/stations`, cookie, 'POST', { name })
  if (result.status !== 201) throw new Error(`create station ${name}: ${result.status} ${JSON.stringify(result.body)}`)
  return result.body.station
}

describe('outlet detail', () => {
  it('shows any role of the outlet its setup including receipt identity, and nobody else', async () => {
    const w = await setupCompany()
    for (const who of [w.boss, w.staff.supervisor, w.staff.cashier, w.staff.waiter, w.staff.kitchen]) {
      const result = await api<{ outlet: { id: number; code: string; timezone: string; receiptHeader: string; receiptFooter: string } }>(base(w.a), who.cookie)
      expect(result.status).toBe(200)
      expect(result.body.outlet).toMatchObject({ id: w.a, code: 'AAA', timezone: 'Asia/Jakarta', receiptHeader: '', receiptFooter: '' })
    }
    expect((await api(base(w.b), w.staff.cashier.cookie)).status).toBe(404)
    expect((await api(base(9999), w.staff.cashier.cookie)).status).toBe(404)
    expect((await api(base(w.a), w.admin)).status).toBe(404)
    expect((await api('/api/resto/outlets/abc', w.boss.cookie)).status).toBe(400)
  })
})

describe('stations', () => {
  it('are created and edited by a supervisor of the outlet or a company admin, with names unique per outlet', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.staff.supervisor.cookie, w.a, 'Grill')
    expect(grill).toEqual({ id: expect.any(Number), name: 'Grill', active: true })
    expect((await api(`${base(w.a)}/stations`, w.boss.cookie, 'POST', { name: 'Bar' })).status).toBe(201)
    expect((await api(`${base(w.a)}/stations`, w.boss.cookie, 'POST', { name: 'grill' })).status).toBe(409) // case-insensitive
    expect((await api(`${base(w.b)}/stations`, w.boss.cookie, 'POST', { name: 'Grill' })).status).toBe(201) // same name at another outlet
    const renamed = await api<{ station: Station }>(`${base(w.a)}/stations/${grill.id}`, w.staff.supervisor.cookie, 'PUT', { name: 'Bakar' })
    expect(renamed.body.station.name).toBe('Bakar')
    expect((await api(`${base(w.a)}/stations/${grill.id}`, w.boss.cookie, 'PUT', { name: 'Bar' })).status).toBe(409)
    const list = await api<{ stations: Station[] }>(`${base(w.a)}/stations`, w.staff.supervisor.cookie)
    expect(list.body.stations.map(s => s.name)).toEqual(['Bakar', 'Bar', 'Dapur']) // Dapur: every outlet starts with it
    expect(await actions()).toEqual(expect.arrayContaining(['station.create', 'station.update']))
  })

  it('reject weaker roles, strangers, other outlets, and bad input', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) {
      expect((await api(`${base(w.a)}/stations`, who.cookie)).status).toBe(403)
      expect((await api(`${base(w.a)}/stations`, who.cookie, 'POST', { name: 'X' })).status).toBe(403)
      expect((await api(`${base(w.a)}/stations/${grill.id}`, who.cookie, 'PUT', { name: 'X' })).status).toBe(403)
    }
    const supB = await staffAt(w, w.b, 'supervisor', 'supB')
    expect((await api(`${base(w.a)}/stations`, supB.cookie)).status).toBe(404)
    expect((await api(`${base(w.a)}/stations`, supB.cookie, 'POST', { name: 'X' })).status).toBe(404)
    expect((await api(`${base(w.a)}/stations/${grill.id}`, supB.cookie, 'PUT', { name: 'X' })).status).toBe(404)
    expect((await api(`${base(w.b)}/stations/${grill.id}`, supB.cookie, 'PUT', { name: 'X' })).status).toBe(404) // A's station through B's URL
    expect((await api(`${base(w.a)}/stations`, w.admin)).status).toBe(404)
    for (const bad of [{ name: '' }, { name: '  ' }, { name: 'x'.repeat(51) }, {}, { name: 'ok', extra: 1 }, { name: 5 }]) {
      expect((await api(`${base(w.a)}/stations`, w.boss.cookie, 'POST', bad)).status).toBe(400)
    }
    for (const bad of [{}, { active: 'no' }, { name: '' }, { id: 5 }]) {
      expect((await api(`${base(w.a)}/stations/${grill.id}`, w.boss.cookie, 'PUT', bad)).status).toBe(400)
    }
    expect((await api(`${base(w.a)}/stations/999`, w.boss.cookie, 'PUT', { name: 'X' })).status).toBe(404)
    expect((await api<{ stations: Station[] }>(`${base(w.a)}/stations`, w.boss.cookie)).body.stations).toEqual([expect.objectContaining({ name: 'Dapur' }), grill])
  })

  it('are archived and restored instead of deleted, and keep their staff assignments', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    await api(`${base(w.a)}/staff/${w.staff.kitchen.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [grill.id] })
    const off = await api<{ station: Station }>(`${base(w.a)}/stations/${grill.id}`, w.staff.supervisor.cookie, 'PUT', { active: false })
    expect(off.body.station.active).toBe(false)
    const staff = await api<{ staff: StaffRow[] }>(`${base(w.a)}/staff`, w.boss.cookie)
    expect(staff.body.staff.find(s => s.userId === w.staff.kitchen.id)?.stationIds).toEqual([grill.id])
    expect((await api<{ station: Station }>(`${base(w.a)}/stations/${grill.id}`, w.boss.cookie, 'PUT', { active: true })).body.station.active).toBe(true)
    expect(await actions()).toEqual(expect.arrayContaining(['station.archive', 'station.restore']))
  })
})

describe('tables', () => {
  it('are created and edited by supervisors and admins, labels unique per outlet, area and capacity optional', async () => {
    const w = await setupCompany()
    const t1 = await api<{ table: Table }>(`${base(w.a)}/tables`, w.staff.supervisor.cookie, 'POST', { label: 'T1' })
    expect(t1.status).toBe(201)
    expect(t1.body.table).toEqual({ id: expect.any(Number), label: 'T1', area: '', capacity: null, active: true })
    const t2 = await api<{ table: Table }>(`${base(w.a)}/tables`, w.boss.cookie, 'POST', { label: 'T2', area: 'Lantai 2', capacity: 4 })
    expect(t2.body.table).toMatchObject({ label: 'T2', area: 'Lantai 2', capacity: 4 })
    expect((await api(`${base(w.a)}/tables`, w.boss.cookie, 'POST', { label: 't1' })).status).toBe(409)
    expect((await api(`${base(w.b)}/tables`, w.boss.cookie, 'POST', { label: 'T1' })).status).toBe(201)
    const edited = await api<{ table: Table }>(`${base(w.a)}/tables/${t2.body.table.id}`, w.staff.supervisor.cookie, 'PUT', { label: 'T9', capacity: null, area: '' })
    expect(edited.body.table).toMatchObject({ label: 'T9', capacity: null, area: '' })
    expect((await api(`${base(w.a)}/tables/${t2.body.table.id}`, w.boss.cookie, 'PUT', { label: 'T1' })).status).toBe(409)
    expect((await api<{ table: Table }>(`${base(w.a)}/tables/${t1.body.table.id}`, w.boss.cookie, 'PUT', { active: false })).body.table.active).toBe(false)
    expect((await api<{ table: Table }>(`${base(w.a)}/tables/${t1.body.table.id}`, w.boss.cookie, 'PUT', { active: true })).body.table.active).toBe(true)
    expect(await actions()).toEqual(expect.arrayContaining(['table.create', 'table.update', 'table.archive', 'table.restore']))
  })

  it('can be read by cashiers and waiters of the outlet but not by kitchen, and written only by supervisors and admins', async () => {
    const w = await setupCompany()
    const t1 = (await api<{ table: Table }>(`${base(w.a)}/tables`, w.boss.cookie, 'POST', { label: 'T1' })).body.table
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.supervisor, w.boss]) {
      expect((await api<{ tables: Table[] }>(`${base(w.a)}/tables`, who.cookie)).body.tables).toEqual([t1])
    }
    expect((await api(`${base(w.a)}/tables`, w.staff.kitchen.cookie)).status).toBe(403)
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) {
      expect((await api(`${base(w.a)}/tables`, who.cookie, 'POST', { label: 'T2' })).status).toBe(403)
      expect((await api(`${base(w.a)}/tables/${t1.id}`, who.cookie, 'PUT', { active: false })).status).toBe(403)
    }
    const cashB = await staffAt(w, w.b, 'cashier', 'cashB')
    expect((await api(`${base(w.a)}/tables`, cashB.cookie)).status).toBe(404)
    expect((await api(`${base(w.b)}/tables/${t1.id}`, w.boss.cookie, 'PUT', { active: false })).status).toBe(404) // A's table through B's URL
    expect((await api<{ tables: Table[] }>(`${base(w.a)}/tables`, w.boss.cookie)).body.tables).toEqual([t1])
  })

  it('reject bad labels, areas, and capacities', async () => {
    const w = await setupCompany()
    for (const bad of [{}, { label: '' }, { label: 'x'.repeat(21) }, { label: 'T1', area: 'x'.repeat(51) }, { label: 'T1', capacity: 0 }, { label: 'T1', capacity: 501 },
      { label: 'T1', capacity: 2.5 }, { label: 'T1', capacity: '4' }, { label: 'T1', outletId: 2 }]) {
      expect((await api(`${base(w.a)}/tables`, w.boss.cookie, 'POST', bad)).status).toBe(400)
    }
    expect(await inMain(sql => sql.exec('SELECT id FROM resto_tables').toArray().length)).toBe(0)
  })
})

describe('kitchen station assignments', () => {
  it('lists the outlet staff with their stations, for supervisors and admins only', async () => {
    const w = await setupCompany()
    await inMain(sql => { sql.exec('UPDATE users SET display_name = ? WHERE id = ?', 'Siti Kasir', w.staff.cashier.id) })
    const result = await api<{ staff: StaffRow[] }>(`${base(w.a)}/staff`, w.staff.supervisor.cookie)
    expect(result.body.staff.map(s => [s.username, s.role, s.stationIds]).sort()).toEqual([
      ['cashier', 'cashier', []], ['kitchen', 'kitchen', []], ['supervisor', 'supervisor', []], ['waiter', 'waiter', []],
    ])
    expect(result.body.staff.find(s => s.userId === w.staff.cashier.id)).toMatchObject({ displayName: 'Siti Kasir' })
    expect(result.body.staff.find(s => s.userId === w.staff.kitchen.id)).not.toHaveProperty('displayName')
    expect((await api(`${base(w.a)}/staff`, w.staff.cashier.cookie)).status).toBe(403)
    expect((await api(`${base(w.b)}/staff`, w.staff.supervisor.cookie)).status).toBe(404)
    expect((await api<{ staff: StaffRow[] }>(`${base(w.b)}/staff`, w.boss.cookie)).body.staff).toEqual([])
  })

  it('are set by the supervisor of the outlet as a whole list, and audited per station', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    const bar = await newStation(w.boss.cookie, w.a, 'Bar')
    const url = `${base(w.a)}/staff/${w.staff.kitchen.id}/stations`
    const first = await api<{ staff: StaffRow }>(url, w.staff.supervisor.cookie, 'PUT', { stationIds: [grill.id, bar.id, grill.id] })
    expect(first.status).toBe(200)
    expect(first.body.staff).toMatchObject({ userId: w.staff.kitchen.id, role: 'kitchen', stationIds: [grill.id, bar.id] })
    const second = await api<{ staff: StaffRow }>(url, w.boss.cookie, 'PUT', { stationIds: [bar.id] })
    expect(second.body.staff.stationIds).toEqual([bar.id])
    expect((await api<{ staff: StaffRow }>(url, w.boss.cookie, 'PUT', { stationIds: [] })).body.staff.stationIds).toEqual([])
    const trail = (await audit()).filter(r => r.entity === 'station_assignment').map(r => [r.action, r.entity_id, r.outlet_id])
    const key = (stationId: number) => `${stationId}:${w.staff.kitchen.id}`
    expect(trail).toEqual([['assign', key(grill.id), w.a], ['assign', key(bar.id), w.a], ['unassign', key(grill.id), w.a], ['unassign', key(bar.id), w.a]])
  })

  it('changes nothing when the same list is sent again', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    const url = `${base(w.a)}/staff/${w.staff.kitchen.id}/stations`
    await api(url, w.boss.cookie, 'PUT', { stationIds: [grill.id] })
    const before = (await audit()).length
    expect((await api(url, w.boss.cookie, 'PUT', { stationIds: [grill.id] })).status).toBe(200)
    expect((await audit()).length).toBe(before)
  })

  it('reject stations of another outlet or company, unknown ids, and staff that are not kitchen, writing nothing', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    const foreign = await newStation(w.boss.cookie, w.b, 'Oven')
    const url = `${base(w.a)}/staff/${w.staff.kitchen.id}/stations`
    await api(url, w.boss.cookie, 'PUT', { stationIds: [grill.id] })
    expect((await api(url, w.staff.supervisor.cookie, 'PUT', { stationIds: [grill.id, foreign.id] })).status).toBe(404)
    expect((await api(url, w.staff.supervisor.cookie, 'PUT', { stationIds: [9999] })).status).toBe(404)
    // another company's station
    const rivalAdmin = await member(w.admin, 'rival')
    const rival = await api<{ company: { id: number } }>('/api/admin/resto/companies', w.admin, 'POST', { name: 'Rival', adminUsername: 'rival' })
    const rivalOutlet = (await api<{ outlet: { id: number } }>(`/api/resto/companies/${rival.body.company.id}/outlets`, rivalAdmin.cookie, 'POST', { code: 'RRR', name: 'R' })).body.outlet.id
    const alien = await newStation(rivalAdmin.cookie, rivalOutlet, 'Alien')
    expect((await api(url, w.boss.cookie, 'PUT', { stationIds: [alien.id] })).status).toBe(404)
    expect((await api(`${base(w.a)}/staff/${w.staff.cashier.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [grill.id] })).status).toBe(409) // not kitchen staff
    expect((await api(`${base(w.a)}/staff/9999/stations`, w.boss.cookie, 'PUT', { stationIds: [] })).status).toBe(404)
    for (const bad of [{}, { stationIds: 'x' }, { stationIds: [0] }, { stationIds: [1.5] }, { stationIds: [grill.id], extra: true }]) {
      expect((await api(url, w.boss.cookie, 'PUT', bad)).status).toBe(400)
    }
    expect((await api<{ staff: StaffRow[] }>(`${base(w.a)}/staff`, w.boss.cookie)).body.staff.find(s => s.role === 'kitchen')?.stationIds).toEqual([grill.id])
  })

  it('cannot be set by weaker roles, or by a supervisor outside the outlet', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    const url = `${base(w.a)}/staff/${w.staff.kitchen.id}/stations`
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) expect((await api(url, who.cookie, 'PUT', { stationIds: [grill.id] })).status).toBe(403)
    const supB = await staffAt(w, w.b, 'supervisor', 'supB')
    expect((await api(url, supB.cookie, 'PUT', { stationIds: [grill.id] })).status).toBe(404)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_station_staff').toArray().length)).toBe(0)
  })

  it('end when the staff member stops being kitchen staff here, or is removed', async () => {
    const w = await setupCompany()
    const grill = await newStation(w.boss.cookie, w.a, 'Grill')
    const kitchen2 = await staffAt(w, w.a, 'kitchen', 'kitchen2')
    for (const who of [w.staff.kitchen, kitchen2]) await api(`${base(w.a)}/staff/${who.id}/stations`, w.boss.cookie, 'PUT', { stationIds: [grill.id] })
    const staffUrl = (userId: number) => `/api/resto/companies/${w.companyId}/members/${userId}/outlets/${w.a}`
    expect((await api(staffUrl(w.staff.kitchen.id), w.boss.cookie, 'PUT', { role: 'cashier' })).status).toBe(200)
    expect((await api(staffUrl(kitchen2.id), w.boss.cookie, 'DELETE')).status).toBe(200)
    expect(await inMain(sql => sql.exec('SELECT 1 FROM resto_station_staff').toArray().length)).toBe(0)
    expect((await audit()).filter(r => r.action === 'unassign')).toHaveLength(2)
    // becoming kitchen again starts without stations
    await api(staffUrl(w.staff.kitchen.id), w.boss.cookie, 'PUT', { role: 'kitchen' })
    const row = (await api<{ staff: StaffRow[] }>(`${base(w.a)}/staff`, w.boss.cookie)).body.staff.find(s => s.userId === w.staff.kitchen.id)
    expect(row?.stationIds).toEqual([])
  })

  it('cannot reference a station of another outlet even by direct SQL (composite keys)', async () => {
    const w = await setupCompany()
    const foreign = await newStation(w.boss.cookie, w.b, 'Oven')
    await expect(inMain(sql => { sql.exec('INSERT INTO resto_station_staff (station_id, outlet_id, user_id) VALUES (?, ?, ?)', foreign.id, w.a, w.staff.kitchen.id) })).rejects.toThrow()
  })
})

describe('receipt identity', () => {
  it('is set by supervisors and admins and readable by every role of the outlet', async () => {
    const w = await setupCompany()
    const put = await api<{ outlet: { receiptHeader: string; receiptFooter: string } }>(`${base(w.a)}/receipt`, w.staff.supervisor.cookie, 'PUT', { header: 'Ahwal Resto\nJl. Merdeka 1', footer: 'Terima kasih' })
    expect(put.status).toBe(200)
    expect(put.body.outlet).toMatchObject({ receiptHeader: 'Ahwal Resto\nJl. Merdeka 1', receiptFooter: 'Terima kasih' })
    expect((await api<{ outlet: { receiptFooter: string } }>(base(w.a), w.staff.cashier.cookie)).body.outlet.receiptFooter).toBe('Terima kasih')
    expect((await api<{ outlet: { receiptHeader: string } }>(`${base(w.a)}/receipt`, w.boss.cookie, 'PUT', { footer: '' })).body.outlet.receiptHeader).toBe('Ahwal Resto\nJl. Merdeka 1') // partial edit
    expect((await api<{ outlet: { receiptHeader: string } }>(base(w.b), w.boss.cookie)).body.outlet.receiptHeader).toBe('') // other outlet untouched
    expect(await actions()).toContain('outlet.receipt')
  })

  it('reject weaker roles, other outlets, and bad input', async () => {
    const w = await setupCompany()
    for (const who of [w.staff.cashier, w.staff.waiter, w.staff.kitchen]) expect((await api(`${base(w.a)}/receipt`, who.cookie, 'PUT', { header: 'x' })).status).toBe(403)
    expect((await api(`${base(w.b)}/receipt`, w.staff.supervisor.cookie, 'PUT', { header: 'x' })).status).toBe(404)
    for (const bad of [{}, { header: 'x'.repeat(301) }, { footer: 5 }, { header: 'x', name: 'y' }]) expect((await api(`${base(w.a)}/receipt`, w.boss.cookie, 'PUT', bad)).status).toBe(400)
  })
})

describe('outlet timezone and archive', () => {
  const edit = (w: World, outletId: number, cookie: string, body: unknown) => api<{ outlet: { timezone: string; active: boolean; name: string } }>(`/api/resto/companies/${w.companyId}/outlets/${outletId}`, cookie, 'PUT', body)

  it('lets only a company admin change the timezone, stores the canonical name, and audits old and new', async () => {
    const w = await setupCompany()
    const changed = await edit(w, w.a, w.boss.cookie, { timezone: 'asia/makassar' })
    expect(changed.status).toBe(200)
    expect(changed.body.outlet.timezone).toBe('Asia/Makassar')
    const row = (await audit()).find(r => r.action === 'outlet.timezone')
    expect(row).toMatchObject({ entity: 'outlet', entity_id: String(w.a), outlet_id: w.a, detail: 'Asia/Jakarta → Asia/Makassar' })
    expect((await edit(w, w.a, w.staff.supervisor.cookie, { timezone: 'Asia/Jayapura' })).status).toBe(403)
    expect((await api<{ outlet: { timezone: string } }>(base(w.b), w.boss.cookie)).body.outlet.timezone).toBe('Asia/Jakarta')
  })

  it('rejects unknown or malformed zones and ignores a repeat of the current one', async () => {
    const w = await setupCompany()
    for (const bad of ['Mars/Olympus', '', '+07:00', 'Asia/Jakarta; DROP', 5, 'A'.repeat(65)]) expect((await edit(w, w.a, w.boss.cookie, { timezone: bad })).status).toBe(400)
    const before = (await audit()).length
    expect((await edit(w, w.a, w.boss.cookie, { timezone: 'Asia/Jakarta' })).status).toBe(200)
    expect((await audit()).length).toBe(before)
  })

  it('archives and restores an outlet, visible in /me, by a company admin only', async () => {
    const w = await setupCompany()
    expect((await edit(w, w.a, w.staff.supervisor.cookie, { active: false })).status).toBe(403)
    expect((await edit(w, w.a, w.boss.cookie, { active: false })).body.outlet.active).toBe(false)
    const me = await api<{ companies: { outlets: { id: number; active: boolean }[] }[] }>('/api/resto/me', w.staff.cashier.cookie)
    expect(me.body.companies[0].outlets).toMatchObject([{ id: w.a, active: false }])
    expect((await api<{ outlet: { active: boolean } }>(base(w.a), w.staff.cashier.cookie)).body.outlet.active).toBe(false)
    expect((await edit(w, w.a, w.boss.cookie, { active: true })).body.outlet.active).toBe(true)
    expect(await actions()).toEqual(expect.arrayContaining(['outlet.archive', 'outlet.restore']))
    expect((await edit(w, w.a, w.boss.cookie, { active: 'no' })).status).toBe(400)
  })

  it('still edits name and address together with the new fields in one call', async () => {
    const w = await setupCompany()
    const result = await edit(w, w.a, w.boss.cookie, { name: 'Baru', timezone: 'Asia/Jayapura' })
    expect(result.body.outlet).toMatchObject({ name: 'Baru', timezone: 'Asia/Jayapura' })
    expect(await actions()).toEqual(expect.arrayContaining(['outlet.update', 'outlet.timezone']))
  })
})
