import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BookingDetail, Report } from './contract'
import { csvCell, toCsv } from './csv'
import { errorOf, newBooking, newCar, office, travel, type Office } from './test-kit'

const REPORT = '/api/admin/armada/report'
const report = async (o: Office, month: string) => (await o.get(`${REPORT}?month=${month}`)).json<Report>()
/** The CSV as rows of cells; the tests put no line break in a cell. */
const csv = async (o: Office, month: string) => (await (await o.get(`${REPORT}/csv?month=${month}`)).text()).trimEnd().split('\r\n').map((line) => [...line.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].slice(0, 11).map((cell) => cell[1]!.replace(/^"|"$/g, '').replaceAll('""', '"')))
const approve = async (o: Office, { id }: BookingDetail) => { expect((await o.post(`/api/admin/armada/bookings/${id}/approve`)).status).toBe(200) }

afterEach(() => { vi.useRealTimers() })

// From usecase/absensi (csv.test.ts)
describe('csvCell', () => {
  it('leaves plain text and numbers alone', () => {
    expect(['Alice Wijaya', 75, null, '', 'a=b', -5].map(csvCell)).toEqual(['Alice Wijaya', '75', '', '', 'a=b', '-5'])
  })
  it('quotes commas, quotes, and line breaks (RFC 4180)', () => {
    expect(['Jl. A, No. 5', 'dia bilang "ya"', 'baris 1\nbaris 2'].map(csvCell)).toEqual(['"Jl. A, No. 5"', '"dia bilang ""ya"""', '"baris 1\nbaris 2"'])
  })
  it('defuses text a spreadsheet would run as a formula', () => {
    for (const formula of ['=SUM(A1:A9)', '+1+1', '-2+3', '@cmd', '\tcmd', '\rcmd', '=HYPERLINK("http://evil","klik")']) expect(csvCell(formula).replace(/^"/, '')).toMatch(/^'[=+\-@\t\r]/)
    expect(csvCell('=A,B')).toBe(`"'=A,B"`)
  })
  it('joins fields with commas and rows with CRLF, ending with a line break', () => {
    expect(toCsv([['a', 'b'], [1, null], ['x,y', '=1']])).toBe('a,b\r\n1,\r\n"x,y",\'=1\r\n')
  })
})

describe('usage report (SPEC 13)', () => {
  it('TC-28: a booking over the turn of the month is split by the office clock, and counted where it started', async () => {
    const o = await office(), car = await newCar(o), idle = await newCar(o, { name: 'Innova', plate: 'B 2' })
    await travel('2027-03-01T08:00+07:00')
    await approve(o, await newBooking(o, car, '2027-03-31T23:00', '2027-04-01T02:00', { distance_km: 40 }))
    await travel('2027-04-01T03:00+07:00') // still 31 March in UTC
    const none = { bookings: 0, dinas: 0, pribadi: 0, km: 0 }
    const march = await report(o, '2027-03'), april = await report(o, '2027-04')
    expect(march).toEqual({ total: { bookings: 1, dinas: 60, pribadi: 0, km: 40 }, cars: [
      { car: { id: car.id, name: 'Avanza', plate: 'B 1234 XY' }, bookings: 1, dinas: 60, pribadi: 0, km: 40 },
      { car: { id: idle.id, name: 'Innova', plate: 'B 2' }, ...none },
    ] })
    expect(april.total).toEqual({ ...none, dinas: 120 })
    expect((await csv(o, '2027-04'))[1]).toEqual(['Avanza', 'B 1234 XY', 'owner', 'Dinas', 'Bandung', '2027-03-31 23:00', '2027-04-01 02:00', 'Selesai', '2', '120', ''])
    expect((await report(o, '2027-05')).total).toEqual(none)
  })

  it('TC-29: counts only what began, an early finish to its end, a running one to now, and agrees with the CSV', async () => {
    const o = await office(), rina = await o.employee('rina', 'Rina')
    const [a, b, c] = [await newCar(o, { name: 'A', plate: 'A 1' }), await newCar(o, { name: 'B', plate: 'B 1' }), await newCar(o, { name: 'C', plate: 'C 1' })]
    await travel('2027-03-01T08:00+07:00')
    const early = await newBooking(o, a, '2027-03-02T09:00', '2027-03-02T12:00', { distance_km: 30 }, rina.cookie), whole = await newBooking(o, b, '2027-03-02T09:00', '2027-03-02T10:20', { purpose: 'pribadi', distance_km: null })
    const running = await newBooking(o, a, '2027-03-05T08:00', '2027-03-05T12:00', { distance_km: 7 }), late = await newBooking(o, b, '2027-03-05T08:00', '2027-03-05T12:00')
    const next = await newBooking(o, a, '2027-03-06T08:00', '2027-03-06T12:00'), rejected = await newBooking(o, c, '2027-03-02T08:00', '2027-03-02T12:00'), cancelled = await newBooking(o, c, '2027-03-03T08:00', '2027-03-03T12:00')
    for (const booking of [early, whole, running, next]) await approve(o, booking)
    await o.post(`/api/admin/armada/bookings/${rejected.id}/reject`, { note: 'x' }); await o.post(`/api/armada/bookings/${cancelled.id}/cancel`)
    await travel('2027-03-02T10:24:30+07:00')
    await o.post(`/api/armada/bookings/${early.id}/finish`, {}, rina.cookie)
    await travel('2027-03-05T09:10:45+07:00')
    expect(late.shown).toBe('pending')

    const { total, cars } = await report(o, '2027-03')
    expect(cars.map(({ car, ...sums }) => [car.name, sums])).toEqual([
      ['A', { bookings: 2, dinas: 84 + 70, pribadi: 0, km: 37 }], ['B', { bookings: 1, dinas: 0, pribadi: 80, km: 0 }], ['C', { bookings: 0, dinas: 0, pribadi: 0, km: 0 }],
    ])
    const [head, ...lines] = await csv(o, '2027-03')
    expect(head).toEqual(['Mobil', 'Nomor polisi', 'Pemesan', 'Keperluan', 'Tujuan', 'Mulai (WIB)', 'Selesai (WIB)', 'Status', 'Jam bulan ini', 'Menit bulan ini', 'Perkiraan km'])
    expect(lines.map((line) => [line[0], line[2], line[6], line[7], line[8]])).toEqual([['A', 'Rina', '2027-03-02 10:24', 'Selesai', '1.4'], ['B', 'owner', '2027-03-02 10:20', 'Selesai', '1.3'], ['A', 'owner', '2027-03-05 12:00', 'Disetujui', '1.2']])
    const sum = (column: number) => lines.reduce((all, line) => all + Number(line[column]), 0)
    expect([lines.length, sum(9), sum(10)]).toEqual([total.bookings, total.dinas + total.pribadi, total.km])
  })

  it('TC-30: a formula in the destination is plain text; the CSV is a file for admins only', async () => {
    const o = await office(), car = await newCar(o), rina = await o.employee('rina', 'Rina')
    await travel('2027-03-01T08:00+07:00')
    await approve(o, await newBooking(o, car, '2027-03-01T08:00', '2027-03-01T09:00', { destination: '=HYPERLINK("http://x","klik")' }, rina.cookie))
    const answer = await o.get(`${REPORT}/csv?month=2027-03`)
    expect(answer.headers.get('content-type')).toBe('text/csv; charset=utf-8')
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="armada-2027-03.csv"')
    expect(await answer.text()).toContain(`,"'=HYPERLINK(""http://x"",""klik"")",`)
    for (const path of [`${REPORT}?month=2027-03`, `${REPORT}/csv?month=2027-03`]) expect((await o.get(path, rina.cookie)).status).toBe(403)
    for (const month of ['', '2027-13', '2027-3']) for (const path of [REPORT, `${REPORT}/csv`]) expect(await errorOf(await o.get(`${path}?month=${month}`))).toEqual({ status: 400, error: 'Bulan tidak valid.' })
  })
})
