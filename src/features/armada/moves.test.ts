import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Booking, BookingDetail, BookingPage } from './contract'
import { bookingBody, db, errorOf, newBooking, newCar, office, travel, withSql, type Office } from './test-kit'
import type { Status } from './status'

const BOOKINGS = '/api/armada/bookings', ADMIN = '/api/admin/armada/bookings'
const STALE = { status: 409, error: 'Status pesanan sudah berubah. Muat ulang halaman ini.' }
const MISSING = { status: 404, error: 'Pesanan tidak ditemukan.' }
const NO_REASON = { status: 400, error: 'Alasan wajib diisi.' }
const UNAVAILABLE = { status: 409, error: 'Mobil ini sedang tidak tersedia. Pilih mobil lain.' }
const TAKEN = { status: 409, error: 'Mobil ini sudah dipesan pada waktu itu. Pilih mobil atau waktu lain.' }

const read = async (o: Office, id: number) => (await o.get(`${BOOKINGS}/${id}`)).json<BookingDetail>()
const approve = async (o: Office, id: number) => { expect((await o.post(`${ADMIN}/${id}/approve`)).status).toBe(200) }
const rows = () => withSql((sql) => JSON.stringify(['armada_bookings', 'armada_booking_logs'].map((table) => sql.exec(`SELECT * FROM ${table} ORDER BY id`).toArray())))
/** 10 March 2027 in WIB, `09:00` and so on; the tests start on 1 March. */
const at = (time: string, day = '10') => `2027-03-${day}T${time}`
async function start() {
  const o = await office(), car = await newCar(o), rina = await o.employee('rina', 'Rina'), bagus = await o.employee('bagus', 'Bagus')
  await travel('2027-03-01T08:00+07:00')
  return { o, car, rina, bagus }
}

afterEach(() => { vi.useRealTimers() })

describe('switching off (SPEC 8)', () => {
  it('TC-22: afterWrite runs after updateUser, in the same call: what an account had not begun is freed', async () => {
    const { o, car, rina, bagus } = await start()
    const other = await newCar(o, { plate: 'B 2' }), third = await newCar(o, { plate: 'B 3' })
    const running = await newBooking(o, car, at('08:00'), at('12:00'), {}, rina.cookie)
    const late = await newBooking(o, other, at('08:00'), at('12:00'), {}, rina.cookie)
    const next = await newBooking(o, car, at('13:00'), at('15:00'), {}, rina.cookie)
    const waiting = await newBooking(o, car, at('16:00'), at('17:00'), {}, rina.cookie)
    const expired = await newBooking(o, third, at('08:00'), at('09:00'), {}, rina.cookie)
    const others = await newBooking(o, other, at('13:00'), at('15:00'), {}, bagus.cookie)
    for (const { id } of [running, next]) await approve(o, id)
    await travel('2027-03-10T10:00+07:00')
    expect((await o.put(`/api/admin/users/${rina.id}`, { active: false })).status).toBe(200)

    const stored = await withSql((sql) => Object.fromEntries(sql.exec<{ id: number; status: Status }>('SELECT id, status FROM armada_bookings').toArray().map((row) => [row.id, row.status])))
    expect(stored).toEqual({ [running.id]: 'approved', [late.id]: 'cancelled', [next.id]: 'cancelled', [waiting.id]: 'cancelled', [expired.id]: 'pending', [others.id]: 'pending' })
    expect((await read(o, next.id)).history.at(-1)).toEqual({ action: 'cancelled', actor: null, note: 'Akun pemesan dinonaktifkan.', at: '2027-03-10T03:00:00.000Z' })
    await newBooking(o, car, at('13:00'), at('17:00'))

    // Again, and switched on again: nothing more changes.
    const before = await rows()
    await o.put(`/api/admin/users/${rina.id}`, { active: false })
    await o.put(`/api/admin/users/${rina.id}`, { active: true })
    expect(await rows()).toBe(before)
  })

  it('TC-21: an unavailable car keeps its bookings, and a waiting one cannot be approved until it is back', async () => {
    const { o, car, rina } = await start()
    const waiting = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie), approved = await newBooking(o, car, at('13:00'), at('15:00'), {}, rina.cookie)
    await approve(o, approved.id)
    const open = await (await o.get(`/api/admin/armada/cars/${car.id}/bookings`)).json<{ items: Booking[] }>()
    expect(open.items.map((booking) => booking.id)).toEqual([waiting.id, approved.id])
    await o.put(`/api/admin/armada/cars/${car.id}`, { ...car, available: false })
    expect(await read(o, approved.id)).toMatchObject({ shown: 'approved', car: { available: false } })
    expect(await errorOf(await o.post(`${ADMIN}/${waiting.id}/approve`))).toEqual(UNAVAILABLE)
    await o.put(`/api/admin/armada/cars/${car.id}`, { ...car, available: true })
    await approve(o, waiting.id)
  })
})

describe('who may do what (SPEC 5)', () => {
  it('TC-02: an employee is kept out of the admin routes and of other people\'s bookings', async () => {
    const { o, car, rina, bagus } = await start()
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    for (const action of ['approve', 'reject', 'reopen']) expect((await o.post(`${ADMIN}/${id}/${action}`, {}, rina.cookie)).status).toBe(403)
    expect((await o.put(`${ADMIN}/${id}`, bookingBody(car, at('09:00'), at('12:00')), rina.cookie)).status).toBe(403)
    for (const path of [ADMIN, `/api/admin/armada/cars/${car.id}/bookings`]) expect((await o.get(path, rina.cookie)).status).toBe(403)
    expect(await errorOf(await o.get(`${BOOKINGS}/${id}`, bagus.cookie))).toEqual(MISSING)
    for (const action of ['cancel', 'finish']) expect(await errorOf(await o.post(`${BOOKINGS}/${id}/${action}`, {}, bagus.cookie))).toEqual(MISSING)
    expect(await errorOf(await o.post(`${BOOKINGS}/999/cancel`, {}, bagus.cookie))).toEqual(MISSING)
  })

  it('TC-14: every pair of status and action is allowed or answers 409, for an admin and for the booker', async () => {
    const { o, car, rina } = await start()
    await travel('2027-03-10T10:00+07:00')
    const ahead = ['13:00', '15:00'], now = ['09:00', '12:00'], over = ['07:00', '09:00']
    const states: [string, Status, string[], string[], string[]][] = [
      // name, stored status, times, what an admin may do, what the booker may do
      ['waiting', 'pending', ahead, ['approve', 'reject', 'change', 'cancel'], ['cancel']],
      ['waiting past its start', 'pending', now, ['approve', 'reject', 'change', 'cancel'], ['cancel']],
      ['expired', 'pending', over, [], []],
      ['approved', 'approved', ahead, ['change', 'cancel'], ['cancel']],
      ['under way', 'approved', now, ['finish', 'change'], ['finish']],
      ['ended by itself', 'approved', over, [], []],
      ['finished', 'finished', over, [], []],
      ['rejected', 'rejected', ahead, ['reopen'], []],
      ['cancelled', 'cancelled', ahead, ['reopen'], []],
      ['cancelled, past its start', 'cancelled', now, [], []],
    ]
    const utc = (time: string) => new Date(Date.parse(`${at(time)}:00+07:00`)).toISOString()
    const actions = {
      approve: (user: number, id: number) => db().armadaApproveBooking(user, id, 'x'),
      reject: (user: number, id: number) => db().armadaRejectBooking(user, id, 'x'),
      cancel: (user: number, id: number) => db().armadaCancelBooking(user, id, 'x'),
      finish: (user: number, id: number) => db().armadaFinishBooking(user, id, 'x'),
      reopen: (user: number, id: number) => db().armadaReopenBooking(user, id, 'x'),
      change: (user: number, id: number, [from, to]: string[]) => db().armadaChangeBooking(user, id, { car_id: car.id, start: at(from!), end: at(to!), purpose: 'pribadi', destination: 'Bogor', distance_km: null }),
    }
    for (const [name, status, times, admin, booker] of states) for (const [user, allowed] of [[o.adminId, admin], [rina.id, booker]] as const) {
      for (const [action, run] of Object.entries(actions)) {
        const id = await withSql((sql) => {
          sql.exec('DELETE FROM armada_bookings')
          return sql.exec<{ id: number }>("INSERT INTO armada_bookings (user_id, car_id, starts_at, ends_at, held_until, purpose, destination, status, created_at) VALUES (?, ?, ?, ?, ?, 'dinas', 'Bandung', ?, ?) RETURNING id",
            rina.id, car.id, utc(times[0]!), utc(times[1]!), utc(times[1]!), status, utc('06:00')).one().id
        })
        const answer = await run(user, id, times) as BookingDetail | { status: number }
        const what = `${name}: ${action} by ${user === rina.id ? 'booker' : 'admin'}`
        if (allowed.includes(action)) expect(answer, what).toHaveProperty('shown')
        else expect(answer, what).toHaveProperty('status', 409)
      }
    }
  })

  it('TC-15: rejecting, and cancelling for somebody else, needs a reason; earlier notes stay', async () => {
    const { o, car, rina } = await start()
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), { purpose: 'pribadi' }, rina.cookie)
    for (const path of [`${ADMIN}/${id}/reject`, `${BOOKINGS}/${id}/cancel`]) for (const body of [{}, { note: '  ' }]) expect(await errorOf(await o.post(path, body))).toEqual(NO_REASON)
    expect((await o.post(`${ADMIN}/${id}/approve`, { note: 'Isi bensin dulu' })).status).toBe(200)
    expect((await o.post(`${BOOKINGS}/${id}/cancel`, {}, rina.cookie)).status).toBe(200)
    expect((await read(o, id)).history.map(({ action, note }) => [action, note])).toEqual([['created', null], ['approved', 'Isi bensin dulu'], ['cancelled', null]])
    const second = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    expect(await (await o.post(`${BOOKINGS}/${second.id}/cancel`, { note: 'Mobil dipakai direksi' })).json()).toMatchObject({ shown: 'cancelled', own: false })
  })
})

describe('approval and time (SPEC 5 to 7)', () => {
  it('TC-09: waiting, approved, and finished bookings hold the car; rejected and cancelled ones do not', async () => {
    const { o, car, rina } = await start()
    const book = () => o.post(BOOKINGS, bookingBody(car, at('10:00'), at('11:00')))
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    for (const [status, code] of [['pending', 409], ['approved', 409], ['finished', 409], ['rejected', 201], ['cancelled', 201]] as const) {
      await withSql((sql) => { sql.exec('DELETE FROM armada_bookings WHERE id <> ?', id); sql.exec('UPDATE armada_bookings SET status = ? WHERE id = ?', status, id) })
      expect((await book()).status, status).toBe(code)
    }
  })

  it('TC-16: reopening asks for everything again, then the booking waits and holds the car', async () => {
    const { o, car, rina } = await start()
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    await o.post(`${ADMIN}/${id}/reject`, { note: 'Mobil diservis' })
    const reopen = () => o.post(`${ADMIN}/${id}/reopen`)
    const other = await newBooking(o, car, at('11:00'), at('13:00'))
    expect(await errorOf(await reopen())).toEqual(TAKEN)
    await o.post(`${BOOKINGS}/${other.id}/cancel`)
    await o.put(`/api/admin/armada/cars/${car.id}`, { ...car, available: false })
    expect(await errorOf(await reopen())).toEqual(UNAVAILABLE)
    await o.put(`/api/admin/armada/cars/${car.id}`, { ...car, available: true })
    expect(await (await reopen()).json()).toMatchObject({ shown: 'pending' })
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, at('11:00'), at('13:00'))))).toEqual(TAKEN)
    await o.post(`${ADMIN}/${id}/reject`, { note: 'Mobil diservis' })
    await travel('2027-03-10T09:01+07:00')
    expect(await errorOf(await reopen())).toEqual({ status: 409, error: 'Waktu mulai sudah lewat. Gunakan Pesan Ulang.' })
  })

  it('TC-17: a waiting booking is approved after its start; after its end it is expired and nothing can be done', async () => {
    const { o, car, rina } = await start()
    const first = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie), second = await newBooking(o, car, at('12:00'), at('13:00'), {}, rina.cookie)
    await travel('2027-03-10T11:59+07:00')
    expect(await read(o, first.id)).toMatchObject({ shown: 'pending', mark: 'late' })
    expect(await (await o.post(`${ADMIN}/${first.id}/approve`)).json()).toMatchObject({ shown: 'approved', mark: 'running' })
    await travel('2027-03-10T13:00+07:00')
    expect(await read(o, second.id)).toMatchObject({ shown: 'expired', actions: ['again'] })
    for (const path of [`${ADMIN}/${second.id}/approve`, `${ADMIN}/${second.id}/reject`, `${ADMIN}/${second.id}/reopen`, `${BOOKINGS}/${second.id}/cancel`, `${BOOKINGS}/${second.id}/finish`])
      expect(await errorOf(await o.post(path, { note: 'x' })), path).toEqual(STALE)
  })

  it('TC-18: an approved booking is finished from the instant of its end, and reading it writes nothing', async () => {
    const { o, car, rina } = await start()
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    await approve(o, id)
    const before = await rows()
    const tab = async (name: string) => (await (await o.get(`${ADMIN}?tab=${name}`)).json<BookingPage>()).total
    await travel('2027-03-10T11:59:59.999+07:00')
    expect([(await read(o, id)).shown, await tab('approved'), await tab('finished')]).toEqual(['approved', 1, 0])
    await travel('2027-03-10T12:00:00+07:00')
    expect([(await read(o, id)).shown, await tab('approved'), await tab('finished')]).toEqual(['finished', 0, 1])
    expect((await read(o, id)).history.at(-1)).toEqual({ action: 'ended', actor: null, note: null, at: '2027-03-10T05:00:00.000Z' })
    expect(await rows()).toBe(before)
  })

  it('TC-19: finishing early frees the rest at once, and only while the booking is under way', async () => {
    const { o, car, rina } = await start()
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    await approve(o, id)
    const finish = () => o.post(`${BOOKINGS}/${id}/finish`, {}, rina.cookie)
    expect(await errorOf(await finish())).toEqual({ status: 409, error: 'Pesanan belum dimulai. Gunakan Batalkan.' })
    await travel('2027-03-10T10:24:40+07:00')
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, at('10:24'), at('12:00'))))).toEqual(TAKEN)
    expect(await (await finish()).json()).toMatchObject({ shown: 'finished', held_until: '2027-03-10T03:24:00.000Z', ends_at: '2027-03-10T05:00:00.000Z' })
    await newBooking(o, car, at('10:24'), at('12:00'))
    expect(await errorOf(await finish())).toEqual(STALE)
  })

  it('TC-19: a booking finished in its first minute holds nothing, even inside a longer one', async () => {
    const { o, car, rina } = await start()
    const before = await newBooking(o, car, at('08:00'), at('09:00'), {}, rina.cookie), short = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    for (const { id } of [before, short]) await approve(o, id)
    await travel('2027-03-10T08:30+07:00')
    await withSql((sql) => sql.exec("UPDATE armada_bookings SET status = 'finished', held_until = starts_at WHERE id = ?", short.id).toArray())
    expect((await o.put(`${ADMIN}/${before.id}`, bookingBody(car, at('08:00'), at('10:00')))).status).toBe(200)
  })

  it('TC-20: an admin moves an approved booking; it stays approved, and once under way only the end and details move', async () => {
    const { o, car, rina } = await start()
    const other = await newCar(o, { name: 'Innova', plate: 'B 2' })
    const { id } = await newBooking(o, car, at('09:00'), at('12:00'), {}, rina.cookie)
    await approve(o, id)
    await newBooking(o, other, at('14:00'), at('15:00'))
    const change = (to: { id: number }, from: string, until: string, over = {}) => o.put(`${ADMIN}/${id}`, bookingBody(to, at(from), at(until), over))
    expect(await errorOf(await change(other, '13:00', '14:01'))).toEqual(TAKEN)
    const moved = await (await change(other, '13:00', '14:00', { user_id: o.adminId })).json<BookingDetail>()
    expect(moved).toMatchObject({ shown: 'approved', car: { id: other.id }, booker: { id: rina.id }, starts_at: '2027-03-10T06:00:00.000Z', held_until: '2027-03-10T07:00:00.000Z' })
    expect(moved.history.at(-1)).toMatchObject({ action: 'changed', note: 'Mobil: Avanza → Innova\nWaktu: Rab, 10 Mar 2027, 09.00–12.00 → Rab, 10 Mar 2027, 13.00–14.00' })
    await newBooking(o, car, at('09:00'), at('12:00'))
    // Saving without a change leaves no line in the history.
    expect((await (await change(other, '13:00', '14:00')).json<BookingDetail>()).history).toHaveLength(3)

    await travel('2027-03-10T13:30+07:00')
    const locked = { status: 409, error: 'Pesanan sudah dimulai. Hanya waktu selesai dan rincian yang bisa diubah.' }
    expect(await errorOf(await change(car, '13:00', '14:00'))).toEqual(locked)
    expect(await errorOf(await change(other, '13:40', '14:00'))).toEqual(locked)
    expect(await errorOf(await change(other, '13:00', '13:30'))).toEqual({ status: 400, error: 'Waktu selesai sudah lewat.' })
    expect(await errorOf(await change(other, '13:00', '14:30'))).toEqual(TAKEN)
    await o.put(`/api/admin/armada/cars/${other.id}`, { ...other, available: false })
    expect(await (await change(other, '13:00', '13:45', { destination: 'Bogor' })).json()).toMatchObject({ shown: 'approved', destination: 'Bogor', held_until: '2027-03-10T06:45:00.000Z' })
  })
})

describe('all bookings', () => {
  it('lists the queue by start, and finds by person, phone number, car, and purpose', async () => {
    const { o, car, rina, bagus } = await start()
    const innova = await newCar(o, { name: 'Innova', plate: 'D 9 AB' })
    await withSql((sql) => sql.exec("UPDATE users SET username = '6281234567890', display_name = '' WHERE id = ?", bagus.id).toArray())
    const later = await newBooking(o, car, at('09:00', '12'), at('10:00', '12'), {}, rina.cookie)
    const sooner = await newBooking(o, innova, at('09:00', '11'), at('10:00', '11'), { purpose: 'pribadi' }, bagus.cookie)
    const ids = async (query: string) => (await (await o.get(`${ADMIN}${query}`)).json<BookingPage>()).items.map((item) => item.id)
    expect(await ids('')).toEqual([sooner.id, later.id])
    expect(await ids('?tab=all')).toEqual([sooner.id, later.id])
    expect(await ids('?q=rina')).toEqual([later.id])
    expect(await ids('?q=08123456')).toEqual([sooner.id])
    expect(await ids('?q=d9ab')).toEqual([sooner.id])
    for (const q of ['0812-3456-7890', '+62 812 3456', '62812 3456', '4567 890']) expect(await ids(`?${new URLSearchParams({ q })}`)).toEqual([sooner.id])
    // Digits may be part of a car's name too.
    await o.put(`/api/admin/armada/cars/${car.id}`, { ...car, name: 'Mobil 02' })
    expect(await ids('?q=02')).toEqual([later.id])
    expect((await (await o.get(`${ADMIN}?q=0812-3456`)).json<BookingPage>()).counts).toEqual({ pending: 2, approved: 0 })
    expect(await ids(`?car=${car.id}`)).toEqual([later.id])
    expect(await ids('?purpose=pribadi')).toEqual([sooner.id])
    // An admin sees the number of somebody without a name.
    expect((await read(o, sooner.id)).booker.name).toBe('6281234567890')
  })
})
