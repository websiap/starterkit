import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BookingDetail, Calendar, Home } from './contract'
import { byDay, daysOfMonth, monthGrid, weekOf } from './schedule'
import { errorOf, newBooking, newCar, office, travel, withSql, type Office } from './test-kit'

const WIB = 'Asia/Jakarta'
const calendar = async (o: Office, from: string, to: string, cookie = o.admin, more = '') => (await o.get(`/api/armada/calendar?from=${from}&to=${to}${more}`, cookie)).json<Calendar>()
const home = async (o: Office, cookie = o.admin) => (await o.get('/api/armada/home', cookie)).json<Home>()
const approve = async (o: Office, { id }: BookingDetail) => { expect((await o.post(`/api/admin/armada/bookings/${id}/approve`)).status).toBe(200) }

afterEach(() => { vi.useRealTimers() })

describe('the days of a view (SPEC 10)', () => {
  it('starts weeks on Monday and fills a month with whole weeks', () => {
    expect(weekOf('2027-03-14')).toEqual(['2027-03-08', '2027-03-09', '2027-03-10', '2027-03-11', '2027-03-12', '2027-03-13', '2027-03-14'])
    expect([monthGrid('2027-02').length, monthGrid('2027-03').length, monthGrid('2027-05').length]).toEqual([28, 35, 42])
    expect(monthGrid('2027-03')[0]).toBe('2027-03-01')
    expect(daysOfMonth('2027-05')).toHaveLength(31)
  })

  it('puts a booking on every office day it touches, and not on the day it ends at 00.00', () => {
    const entry = (from: string, to: string) => ({ starts_at: new Date(`${from}+07:00`).toISOString(), held_until: new Date(`${to}+07:00`).toISOString() })
    const days = weekOf('2027-03-10')
    const on = (from: string, to: string) => [...byDay([entry(from, to)], days, WIB)].filter(([, list]) => list.length).map(([day]) => day)
    expect(on('2027-03-10T01:00', '2027-03-10T02:00')).toEqual(['2027-03-10']) // 9 March in UTC
    expect(on('2027-03-10T22:00', '2027-03-11T00:00')).toEqual(['2027-03-10'])
    expect(on('2027-03-10T22:00', '2027-03-12T00:01')).toEqual(['2027-03-10', '2027-03-11', '2027-03-12'])
    expect(on('2027-03-01T08:00', '2027-03-09T00:00')).toEqual(['2027-03-08'])
    expect(on('2027-03-10T00:00', '2027-03-10T00:00')).toEqual(['2027-03-10'])
    const piece = byDay([entry('2027-03-10T22:00', '2027-03-12T09:00')], days, WIB).get('2027-03-11')![0]!
    expect([piece.from, piece.to]).toEqual([Date.parse('2027-03-11T00:00+07:00'), Date.parse('2027-03-12T00:00+07:00')])
  })
})

describe('the calendar for everyone (SPEC 10)', () => {
  it('TC-24: names car, time, booker, purpose, and status, and nothing else', async () => {
    const o = await office(), car = await newCar(o)
    const rina = await o.employee('rina', 'Rina'), nameless = await o.employee('6281234567890', '')
    await travel('2027-03-01T08:00+07:00')
    const first = await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T12:00', { destination: 'Rumah sakit' }, rina.cookie)
    const second = await newBooking(o, car, '2027-03-11T09:00', '2027-03-11T12:00', { purpose: 'pribadi' }, nameless.cookie)
    const seen = await calendar(o, '2027-03-01', '2027-03-31', rina.cookie)
    expect(seen).toEqual({
      entries: [
        { id: first.id, car: { id: car.id, name: 'Avanza' }, booker: 'Rina', own: true, starts_at: first.starts_at, held_until: first.ends_at, purpose: 'dinas', shown: 'pending' },
        { id: second.id, car: { id: car.id, name: 'Avanza' }, booker: 'Tanpa nama', own: false, starts_at: second.starts_at, held_until: second.ends_at, purpose: 'pribadi', shown: 'pending' },
      ],
      cars: [{ id: car.id, name: 'Avanza' }],
    })
    const other = await calendar(o, '2027-03-01', '2027-03-31', nameless.cookie)
    expect(JSON.stringify(other)).not.toContain('Rumah sakit')
    expect((await calendar(o, '2027-03-01', '2027-03-31')).entries[1]!.booker).toBe('6281234567890')
  })

  it('TC-25: leaves out rejected, cancelled, and expired bookings, keeps one that began before, and has a limit', async () => {
    const o = await office(), car = await newCar(o), other = await newCar(o, { plate: 'B 2' })
    await travel('2027-03-01T08:00+07:00')
    const long = await newBooking(o, car, '2027-03-02T09:00', '2027-03-31T09:00')
    await newBooking(o, other, '2027-03-29T01:00', '2027-03-29T02:00') // nobody answers it
    const ended = await newBooking(o, other, '2027-03-29T03:00', '2027-03-29T05:00'), rejected = await newBooking(o, other, '2027-03-30T09:00', '2027-03-30T10:00'), cancelled = await newBooking(o, other, '2027-03-30T11:00', '2027-03-30T12:00')
    await approve(o, long); await approve(o, ended)
    await o.post(`/api/admin/armada/bookings/${rejected.id}/reject`, { note: 'x' }); await o.post(`/api/armada/bookings/${cancelled.id}/cancel`)
    await travel('2027-03-29T05:00+07:00') // still 28 March in UTC
    const ids = async (from: string, to: string, more = '') => (await calendar(o, from, to, o.admin, more)).entries.map((entry) => [entry.id, entry.shown])
    expect(await ids('2027-03-29', '2027-03-31')).toEqual([[long.id, 'approved'], [ended.id, 'finished']])
    expect(await ids('2027-03-29', '2027-03-31', `&car=${other.id}`)).toEqual([[ended.id, 'finished']])
    expect(await ids('2027-04-01', '2027-04-30')).toEqual([])

    // Finished early, it leaves the days that follow.
    await o.post(`/api/armada/bookings/${long.id}/finish`)
    expect(await ids('2027-03-30', '2027-03-31')).toEqual([])
    expect(await errorOf(await o.get('/api/armada/calendar?from=2027-03-01&to=2027-05-02'))).toEqual({ status: 400, error: 'Rentang terlalu panjang.' })
    expect((await o.get('/api/armada/calendar?from=2027-03-01&to=2027-05-01')).status).toBe(200)
    for (const query of ['', 'from=2027-03-02&to=2027-03-01', 'from=2027-02-30&to=2027-03-01']) expect((await o.get(`/api/armada/calendar?${query}`)).status).toBe(400)
  })
})

describe('home (SPEC 11)', () => {
  it('TC-26: the figures match the bookings, and change right after a write', async () => {
    const o = await office(), rina = await o.employee('rina', 'Rina')
    const [a, b] = [await newCar(o, { name: 'A', plate: 'A 1' }), await newCar(o, { name: 'B', plate: 'B 1' })]
    await newCar(o, { name: 'C', plate: 'C 1', available: false })
    await travel('2027-03-01T08:00+07:00')
    expect((await home(o)).figures).toEqual({ cars: 3, in_use: 0, free: 2, upcoming: 0, average_minutes: null, popular: [] })
    const old = await newBooking(o, b, '2027-03-02T08:00', '2027-03-03T08:00')
    const running = await newBooking(o, a, '2027-04-05T08:00', '2027-04-05T12:00', {}, rina.cookie)
    const ended = await newBooking(o, a, '2027-04-04T08:00', '2027-04-04T10:00'), waiting = await newBooking(o, b, '2027-04-06T08:00', '2027-04-06T09:00', {}, rina.cookie)
    for (const booking of [old, running, ended]) await approve(o, booking)
    await travel('2027-04-05T09:00+07:00') // `old` began more than 30 days ago
    const seen = await home(o)
    expect(seen).toMatchObject({ waiting: 1, own: [], figures: { cars: 3, in_use: 1, free: 1, upcoming: 1, average_minutes: 180, popular: [{ name: 'A', plate: 'A 1', bookings: 2 }] } })
    const mine = await home(o, rina.cookie)
    expect(mine.waiting).toBeNull()
    expect(mine.own.map((booking) => [booking.id, booking.mark])).toEqual([[running.id, 'running'], [waiting.id, null]])

    // Within the same minute: a write shows at once, and what no write of the app touched may wait for the next minute.
    await o.post(`/api/armada/bookings/${running.id}/finish`)
    expect((await home(o)).figures).toMatchObject({ in_use: 0, free: 2, average_minutes: 90 })
    await withSql((sql) => sql.exec('UPDATE armada_cars SET available = 0').toArray())
    expect((await home(o)).figures.free).toBe(2)
    await travel('2027-04-05T09:01+07:00')
    expect((await home(o)).figures.free).toBe(0)
  })
})
