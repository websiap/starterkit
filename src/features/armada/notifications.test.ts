import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NotificationItem } from './contract'
import { bookingBody, newBooking, newCar, office, travel, withSql, type Office } from './test-kit'

const LIST = '/api/armada/notifications', ADMIN = '/api/admin/armada/bookings', BOOKINGS = '/api/armada/bookings'
const list = async (o: Office, cookie: string) => (await (await o.get(LIST, cookie)).json<{ items: NotificationItem[] }>()).items
const unread = async (o: Office, cookie: string) => (await (await o.get(`${LIST}/unread`, cookie)).json<{ unread: number }>()).unread

afterEach(() => { vi.useRealTimers() })

async function people() {
  const o = await office(), car = await newCar(o)
  const [second, gone, rina, bagus] = [await o.employee('dewi', 'Dewi'), await o.employee('gone', 'Gone'), await o.employee('rina', 'Rina'), await o.employee('bagus', 'Bagus')]
  await withSql((sql) => {
    sql.exec("UPDATE users SET role = 'admin' WHERE id IN (?, ?)", second.id, gone.id)
    sql.exec('UPDATE users SET active = 0 WHERE id = ?', gone.id)
    sql.exec("UPDATE users SET display_name = 'Admin Satu' WHERE id = ?", o.adminId)
  })
  await travel('2027-03-01T08:00+07:00')
  /** Who was told what since the last call. */
  let last = 0
  const news = async () => {
    const rows = await withSql((sql) => sql.exec<{ id: number; user_id: number; kind: string }>('SELECT id, user_id, kind FROM armada_notifications WHERE id > ? ORDER BY user_id, id', last).toArray())
    last = Math.max(last, ...rows.map((row) => row.id))
    const names = new Map([[o.adminId, 'admin'], [second.id, 'dewi'], [gone.id, 'gone'], [rina.id, 'rina'], [bagus.id, 'bagus']])
    return rows.map((row) => `${names.get(row.user_id)}: ${row.kind}`).sort()
  }
  return { o, car, second, rina, bagus, news }
}

describe('notifications (SPEC 12)', () => {
  it('TC-27: each change tells the right people once, never the actor, never a switched-off admin', async () => {
    const { o, car, second, rina, news } = await people()
    const { id } = await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T12:00', {}, rina.cookie)
    expect(await news()).toEqual(['admin: waiting', 'dewi: waiting'])
    await o.post(`${ADMIN}/${id}/reject`, { note: 'Mobil diservis' })
    expect(await news()).toEqual(['rina: rejected'])
    await o.post(`${ADMIN}/${id}/reopen`)
    expect(await news()).toEqual(['rina: reopened'])
    await o.post(`${ADMIN}/${id}/approve`)
    expect(await news()).toEqual(['rina: approved'])
    await o.put(`${ADMIN}/${id}`, bookingBody(car, '2027-03-10T09:00', '2027-03-10T13:00'))
    expect(await news()).toEqual(['rina: changed'])
    await o.put(`${ADMIN}/${id}`, bookingBody(car, '2027-03-10T09:00', '2027-03-10T13:00')) // nothing changed
    expect(await news()).toEqual([])
    await o.post(`${BOOKINGS}/${id}/cancel`, {}, rina.cookie) // it was approved
    expect(await news()).toEqual(['admin: withdrawn', 'dewi: withdrawn'])

    const waiting = await newBooking(o, car, '2027-03-11T09:00', '2027-03-11T12:00', {}, rina.cookie)
    await news()
    await o.post(`${BOOKINGS}/${waiting.id}/cancel`, {}, rina.cookie) // it still waited: nobody needs to know
    expect(await news()).toEqual([])

    const forRina = await newBooking(o, car, '2027-03-12T09:00', '2027-03-12T12:00', { user_id: rina.id })
    expect(await news()).toEqual(['dewi: waiting', 'rina: booked'])
    await o.post(`${BOOKINGS}/${forRina.id}/cancel`, { note: 'Dipakai direksi' })
    expect(await news()).toEqual(['rina: cancelled'])

    const own = await newBooking(o, car, '2027-03-13T09:00', '2027-03-13T12:00')
    expect(await news()).toEqual(['dewi: waiting'])
    await o.post(`${ADMIN}/${own.id}/approve`) // an admin approves their own booking
    expect(await news()).toEqual([])
    await travel('2027-03-13T10:00+07:00')
    await o.post(`${BOOKINGS}/${own.id}/finish`, {}, second.cookie)
    expect(await news()).toEqual(['admin: finished'])
  })

  it('TC-27: a person reads and marks only their own; a rejection shows its reason', async () => {
    const { o, car, rina, bagus } = await people()
    const first = await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T12:00', {}, rina.cookie)
    const second = await newBooking(o, car, '2027-03-11T09:00', '2027-03-11T12:00', {}, rina.cookie)
    await o.post(`${ADMIN}/${first.id}/reject`, { note: 'Mobil diservis' })
    await travel('2027-03-01T09:00+07:00')
    await o.post(`${ADMIN}/${second.id}/approve`, { note: 'Kunci di resepsionis' })
    const items = await list(o, rina.cookie)
    expect(items).toMatchObject([
      { kind: 'approved', unread: true, reason: null, actor: 'Admin Satu', booking: { id: second.id, car: 'Avanza', booker: 'Rina' } },
      { kind: 'rejected', unread: true, reason: 'Mobil diservis', booking: { id: first.id } },
    ])
    expect(await list(o, bagus.cookie)).toEqual([])

    // Somebody else's id changes nothing.
    await o.post(LIST, { id: items[0]!.id }, bagus.cookie); await o.post(LIST, { until: items[0]!.id }, bagus.cookie)
    expect(await unread(o, rina.cookie)).toBe(2)
    expect(await (await o.post(LIST, { id: items[0]!.id }, rina.cookie)).json()).toEqual({ unread: 1 })
    expect(await (await o.post(LIST, { until: items[0]!.id }, rina.cookie)).json()).toEqual({ unread: 0 })
    expect(await unread(o, o.admin)).toBe(2)
    for (const body of [{}, { id: 0 }, { until: 'x' }]) expect((await o.post(LIST, body, rina.cookie)).status).toBe(400)
  })

  it('keeps the newest 100 of each person', async () => {
    const { o, car, rina } = await people()
    await newBooking(o, car, '2027-03-10T09:00', '2027-03-10T12:00', {}, rina.cookie)
    await withSql((sql) => { for (let i = 0; i < 105; i++) sql.exec('INSERT INTO armada_notifications (user_id, booking_id, kind, created_at) SELECT user_id, booking_id, kind, created_at FROM armada_notifications WHERE user_id = ? LIMIT 1', o.adminId) })
    await newBooking(o, car, '2027-03-11T09:00', '2027-03-11T12:00', {}, rina.cookie)
    const items = await list(o, o.admin)
    expect(items).toHaveLength(100)
    expect(items[0]!.booking.starts_at).toBe('2027-03-11T02:00:00.000Z')
  })
})
