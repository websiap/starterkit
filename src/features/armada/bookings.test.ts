import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BookingDetail, BookingPage, Car } from './contract'
import { shownStatus, shownWhere, SHOWN, type Status } from './status'
import { bookingBody, errorOf, newBooking, newCar, office, travel, withSql, type Office } from './test-kit'

const BOOKINGS = '/api/armada/bookings'
const TAKEN = { status: 409, error: 'Mobil ini sudah dipesan pada waktu itu. Pilih mobil atau waktu lain.' }
const UNAVAILABLE = { status: 409, error: 'Mobil ini sedang tidak tersedia. Pilih mobil lain.' }
const zone = (o: Office, value: string) => o.put('/api/admin/settings/armada', { changes: { 'armada.timezone': value } })
const free = async (o: Office, start: string, end: string) => (await (await o.get(`/api/armada/free-cars?start=${start}&end=${end}`)).json<{ cars: Car[] }>()).cars.map((car) => car.id)

afterEach(() => { vi.useRealTimers() })

describe('the shown status (SPEC 5)', () => {
  it('is the same in TypeScript and in SQL, at, before, and after the end', async () => {
    const end = '2027-03-10T05:00:00.000Z'
    const statuses: Status[] = ['pending', 'approved', 'rejected', 'cancelled', 'finished']
    for (const now of ['2027-03-10T04:59:59.999Z', end, '2027-03-10T05:00:00.001Z']) for (const status of statuses) {
      const matches = await withSql((sql) => SHOWN.map((item) => item.value).filter((shown) => {
        const { where, params } = shownWhere(shown, now)
        return sql.exec<{ yes: number }>(`SELECT ${where} AS yes FROM (SELECT ? AS status, ? AS ends_at) b`, ...params, status, end).one().yes === 1
      }))
      expect(matches, `${status} at ${now}`).toEqual([shownStatus({ status, ends_at: end }, now)])
    }
  })
})

describe('booking a car (SPEC 6)', () => {
  it('TC-05: at 00.30 in the office, "today" at 01.00 is that day, in WIB and in WIT', async () => {
    const o = await office(), car = await newCar(o)
    await travel('2027-03-10T00:30+07:00') // still 9 March in UTC
    expect((await newBooking(o, car, '2027-03-10T01:00', '2027-03-10T02:00')).starts_at).toBe('2027-03-09T18:00:00.000Z')
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, '2027-03-10T00:29', '2027-03-10T00:45')))).toEqual({ status: 400, error: 'Waktu mulai sudah lewat.' })
    expect((await zone(o, 'Asia/Jayapura')).status).toBe(200)
    await travel('2027-04-10T00:30+09:00')
    expect((await newBooking(o, car, '2027-04-10T01:00', '2027-04-10T02:00')).starts_at).toBe('2027-04-09T16:00:00.000Z')
  })

  it('TC-06: one clock time is an hour apart in WIB and WITA; the setting never moves a stored instant', async () => {
    const o = await office(), car = await newCar(o), other = await newCar(o, { plate: 'B 2' })
    await travel('2027-03-01T08:00+07:00')
    const wib = await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T10:00')
    await zone(o, 'Asia/Makassar')
    const wita = await newBooking(o, other, '2027-03-10T09:00', '2027-03-10T10:00')
    expect(Date.parse(wib.starts_at) - Date.parse(wita.starts_at)).toBe(3_600_000)
    expect(await (await o.get(`${BOOKINGS}/${wib.id}`)).json()).toMatchObject({ starts_at: wib.starts_at, ends_at: wib.ends_at })
  })

  it('TC-07, TC-08: overlaps are refused, touching is fine, and the list offers a car exactly when saving accepts it', async () => {
    const o = await office(), car = await newCar(o), other = await newCar(o, { plate: 'B 2' }), off = await newCar(o, { plate: 'B 3', available: false })
    await travel('2027-03-01T08:00+07:00')
    await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T12:00')
    const cases: [string, string, boolean][] = [
      ['11:59', '13:00', false], ['08:00', '09:01', false], ['08:00', '13:00', false], ['10:00', '11:00', false], ['09:00', '12:00', false],
      ['09:00', '10:00', false], ['11:00', '12:00', false], ['12:00', '13:00', true], ['08:00', '09:00', true],
    ]
    for (const [from, to, accepted] of cases) {
      const start = `2027-03-10T${from}`, end = `2027-03-10T${to}`
      const offered = await free(o, start, end)
      expect(offered.includes(car.id), `offered ${from}-${to}`).toBe(accepted)
      expect(offered.includes(other.id)).toBe(true)
      expect(offered.includes(off.id)).toBe(false)
      const saved = await o.post(BOOKINGS, bookingBody(car, start, end))
      if (accepted) expect(saved.status, `${from}-${to}`).toBe(201)
      else expect(await errorOf(saved), `${from}-${to}`).toEqual(TAKEN)
    }
    expect((await o.post(BOOKINGS, bookingBody(other, '2027-03-10T09:00', '2027-03-10T12:00'))).status).toBe(201)
  })

  it('TC-07: a 30-day booking still blocks its last minute', async () => {
    const o = await office(), car = await newCar(o)
    await travel('2027-03-01T08:00+07:00')
    await newBooking(o, car, '2027-03-02T09:00', '2027-04-01T09:00')
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, '2027-04-01T08:59', '2027-04-01T10:00')))).toEqual(TAKEN)
    expect((await o.post(BOOKINGS, bookingBody(car, '2027-04-01T09:00', '2027-04-01T10:00'))).status).toBe(201)
  })

  it('TC-10: of two saves sent together, one is stored', async () => {
    const o = await office(), car = await newCar(o)
    await travel('2027-03-01T08:00+07:00')
    const body = bookingBody(car, '2027-03-10T09:00', '2027-03-10T12:00')
    const answers = await Promise.all([o.post(BOOKINGS, body), o.post(BOOKINGS, body)])
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409])
    expect(await withSql((sql) => sql.exec('SELECT count(*) AS n FROM armada_bookings').one().n)).toBe(1)
  })

  it('TC-11: each limit has its message', async () => {
    const o = await office(), car = await newCar(o)
    await travel('2027-03-01T08:00:40+07:00')
    const refused = async (start: string, end: string, over = {}) => errorOf(await o.post(BOOKINGS, bookingBody(car, start, end, over)))
    expect(await refused('2027-03-01T07:59', '2027-03-01T10:00')).toEqual({ status: 400, error: 'Waktu mulai sudah lewat.' })
    for (const end of ['2027-03-02T09:00', '2027-03-02T08:00']) expect(await refused('2027-03-02T09:00', end)).toEqual({ status: 400, error: 'Waktu selesai harus setelah waktu mulai.' })
    expect(await refused('2027-03-02T09:00', '2027-04-01T09:01')).toEqual({ status: 400, error: 'Pesanan paling lama 30 hari.' })
    expect(await refused('2028-03-01T09:00', '2028-03-01T10:00')).toEqual({ status: 400, error: 'Pesanan paling jauh 1 tahun ke depan.' })
    expect(await refused('2027-02-30T09:00', '2027-03-10T10:00')).toEqual({ status: 400, error: 'Waktu mulai tidak valid.' })
    for (const over of [{ purpose: 'liburan' }, { destination: ' ' }, { destination: 'x'.repeat(501) }, { distance_km: 0 }, { distance_km: 1.5 }, { car_id: '1' }])
      expect((await refused('2027-03-02T09:00', '2027-03-02T10:00', over)).status).toBe(400)
    // The current minute has begun already, and still counts as now.
    expect((await o.post(BOOKINGS, bookingBody(car, '2027-03-01T08:00', '2027-03-01T09:00'))).status).toBe(201)
  })

  it('TC-12: booking again follows every rule of a new booking', async () => {
    const o = await office(), car = await newCar(o)
    await travel('2027-03-01T08:00+07:00')
    const old = await newBooking(o, car, '2027-03-01T09:00', '2027-03-01T10:00')
    expect((await o.post(`${BOOKINGS}/${old.id}/cancel`)).status).toBe(200)
    await travel('2027-03-02T08:00+07:00')
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, '2027-03-01T09:00', '2027-03-01T10:00')))).toEqual({ status: 400, error: 'Waktu mulai sudah lewat.' })
    await newBooking(o, car, '2027-03-02T09:00', '2027-03-02T10:00')
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, '2027-03-02T09:00', '2027-03-02T10:00')))).toEqual(TAKEN)
    await o.put(`/api/admin/armada/cars/${car.id}`, { ...car, available: false })
    expect(await errorOf(await o.post(BOOKINGS, bookingBody(car, '2027-03-03T09:00', '2027-03-03T10:00')))).toEqual(UNAVAILABLE)
    expect(await errorOf(await o.post(BOOKINGS, bookingBody({ id: 999 }, '2027-03-03T09:00', '2027-03-03T10:00')))).toEqual(UNAVAILABLE)
  })

  it('TC-13: only an admin books for somebody else, and only for an active account', async () => {
    const o = await office(), car = await newCar(o)
    const rina = await o.employee('rina', 'Rina'), bagus = await o.employee('bagus', 'Bagus')
    await travel('2027-03-01T08:00+07:00')
    const body = (day: string, user_id: number) => bookingBody(car, `2027-03-${day}T09:00`, `2027-03-${day}T10:00`, { user_id })
    expect(await errorOf(await o.post(BOOKINGS, body('10', bagus.id), rina.cookie))).toEqual({ status: 403, error: 'Hanya admin yang bisa memesan untuk orang lain.' })
    expect((await o.post(BOOKINGS, body('10', rina.id), rina.cookie)).status).toBe(201)
    expect(await (await o.post(BOOKINGS, body('11', bagus.id))).json()).toMatchObject({ booker: { id: bagus.id, name: 'Bagus' }, own: false, shown: 'pending' })
    expect((await o.put(`/api/admin/users/${bagus.id}`, { active: false })).status).toBe(200)
    for (const id of [bagus.id, 999]) expect(await errorOf(await o.post(BOOKINGS, body('12', id)))).toEqual({ status: 409, error: 'Akun pemesan tidak aktif.' })
  })
})

describe('own bookings', () => {
  it('shows a person only their own, by tab, with the two counts and the history', async () => {
    const o = await office(), car = await newCar(o)
    const rina = await o.employee('rina', 'Rina'), bagus = await o.employee('bagus', '')
    await travel('2027-03-01T08:00+07:00')
    const first = await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T10:00', {}, rina.cookie)
    const second = await newBooking(o, car, '2027-03-05T09:00', '2027-03-05T10:00', {}, rina.cookie)
    await newBooking(o, car, '2027-03-06T09:00', '2027-03-06T10:00', {}, bagus.cookie)
    const list = async (query = '') => (await o.get(`${BOOKINGS}${query}`, rina.cookie)).json<BookingPage>()
    expect(await list()).toMatchObject({ total: 2, counts: { pending: 2, approved: 0 }, items: [{ id: second.id }, { id: first.id }] })
    expect((await list('?sort=-start')).items.map((item) => item.id)).toEqual([first.id, second.id])

    const cancelled = await (await o.post(`${BOOKINGS}/${first.id}/cancel`, {}, rina.cookie)).json<BookingDetail>()
    expect(cancelled).toMatchObject({ shown: 'cancelled', actions: ['again'], history: [{ action: 'created', actor: 'Rina' }, { action: 'cancelled', actor: 'Rina', note: null }] })
    expect(await free(o, '2027-03-10T09:00', '2027-03-10T10:00')).toEqual([car.id])
    expect((await list('?tab=cancelled')).items.map((item) => item.id)).toEqual([first.id])

    await travel('2027-03-05T10:00+07:00') // the exact end of the second one
    expect(await list('?tab=expired')).toMatchObject({ total: 1, counts: { pending: 0 }, items: [{ id: second.id, shown: 'expired', mark: null }] })
    expect((await list('?tab=all')).total).toBe(2)
    expect(await (await o.get(`${BOOKINGS}/${second.id}`, rina.cookie)).json()).toMatchObject({ actions: ['again'], history: [{ action: 'created' }, { action: 'expired', actor: null, at: second.ends_at }] })
    expect(await errorOf(await o.post(`${BOOKINGS}/${second.id}/cancel`, {}, rina.cookie))).toEqual({ status: 409, error: 'Status pesanan sudah berubah. Muat ulang halaman ini.' })
  })

  it('TC-04, TC-23: a car and an account with bookings cannot be deleted', async () => {
    const o = await office(), car = await newCar(o), unused = await newCar(o, { plate: 'B 2' })
    const rina = await o.employee('rina', 'Rina')
    await travel('2027-03-01T08:00+07:00')
    const booking = await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T10:00', {}, rina.cookie)
    await o.post(`${BOOKINGS}/${booking.id}/cancel`, {}, rina.cookie)
    expect(await errorOf(await o.del(`/api/admin/armada/cars/${car.id}`))).toEqual({ status: 409, error: 'Mobil ini punya riwayat pesanan. Tandai tidak tersedia saja.' })
    expect((await o.del(`/api/admin/armada/cars/${unused.id}`)).status).toBe(200)
    expect(await errorOf(await o.del(`/api/admin/users/${rina.id}`))).toEqual({ status: 409, error: 'Akun masih dipakai data lain dan tidak dapat dihapus. Nonaktifkan saja.' })
  })
})
