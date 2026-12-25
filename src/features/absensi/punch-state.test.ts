import { describe, expect, it } from 'vitest'
import { blockerOf, earlyLeaveMinutes, nearestOf, outsideWarning, overtimeStepOf, stepOf, type Fix } from '@/features/attendance/app/punch-state'
import { deviceName } from '@/features/review/app/device'
import type { AttendanceRecord, TodayStatus, WorkLocation } from '@/features/attendance/contract'

const record = (over: Partial<AttendanceRecord> = {}): AttendanceRecord => ({
  id: 1, date: '2026-11-10', check_in_at: '2026-11-10T01:00:00.000Z', check_in_lat: 0, check_in_lng: 0, late: false, location_id: 1, location_name: 'Kantor',
  check_out_at: null, check_out_lat: null, check_out_lng: null, check_in_photo: true, check_out_photo: false, report_start: null, report_end: null,
  late_min: 0, early_min: 0, overtime_min: 0, ...over,
})
const office: WorkLocation = { id: 1, name: 'Kantor', latitude: -6.2, longitude: 106.8, radius_m: 100 }
const here: Fix = { position: { latitude: -6.2, longitude: 106.8, accuracy: 10 }, error: null }
const base = { needShift: true, hasShift: true, locations: 1, needsFace: false, fix: here }

describe('stepOf', () => {
  it('walks check-in, check-out, done, and leave', () => {
    expect(stepOf({ record: null, leave: null })).toBe('check-in')
    expect(stepOf({ record: null, leave: { type: 'sick', end_date: '2026-11-12' } })).toBe('leave')
    expect(stepOf({ record: record(), leave: null })).toBe('check-out')
    expect(stepOf({ record: record({ check_out_at: '2026-11-10T10:00:00.000Z' }), leave: null })).toBe('done')
  })
  it('keeps the punch already made on a leave day', () => {
    expect(stepOf({ record: record(), leave: { type: 'sick', end_date: '2026-11-12' } })).toBe('check-out')
  })
})

describe('punches that wait for an admin', () => {
  const opening = { id: 1, date: '2026-11-10', at: '2026-11-10T01:00:00.000Z', closing: null }
  const closing = { id: 2, at: '2026-11-10T10:00:00.000Z' }
  it('still asks for the check-out after a waiting check-in, and for nothing once that was sent too', () => {
    expect(stepOf({ record: null, leave: null, waiting: { check_in: opening, check_out: null } })).toBe('check-out')
    expect(stepOf({ record: null, leave: null, waiting: { check_in: { ...opening, closing }, check_out: null } })).toBe('waiting')
    expect(stepOf({ record: record(), leave: null, waiting: { check_in: null, check_out: closing } })).toBe('waiting')
    expect(overtimeStepOf('waiting', null)).toBe('offer')
    expect(overtimeStepOf('check-out', { end_at: null }, true)).toBe('waiting')
  })
  it('names the device without sending the user agent', () => {
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36')).toBe('Android · Chrome')
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('iPhone/iPad · Safari')
    expect(deviceName('')).toBe('Perangkat lain · peramban lain')
  })
})

describe('overtimeStepOf', () => {
  it('is offered once the shift is over, and shown while it runs whatever the step', () => {
    expect(overtimeStepOf('check-in', null)).toBe('later')
    expect(overtimeStepOf('check-out', null)).toBe('later')
    expect(overtimeStepOf('done', null)).toBe('offer')
    expect(overtimeStepOf('check-in', { end_at: null })).toBe('running')
    expect(overtimeStepOf('done', { end_at: '2026-11-10T12:00:00.000Z' })).toBe('done')
  })
})

describe('blockerOf', () => {
  it('lets a good fix through', () => expect(blockerOf(base)).toBeNull())
  it('names the first missing piece, in the order the employee can fix it', () => {
    expect(blockerOf({ ...base, hasShift: false, locations: 0 })?.kind).toBe('no-shift')
    expect(blockerOf({ ...base, needShift: false, hasShift: false })).toBeNull()
    expect(blockerOf({ ...base, locations: 0 })?.kind).toBe('no-location')
    expect(blockerOf({ ...base, needsFace: true })?.kind).toBe('face')
    expect(blockerOf({ ...base, fix: { position: null, error: 'ditolak' } })).toEqual({ kind: 'gps-error', message: 'ditolak' })
    expect(blockerOf({ ...base, fix: { position: null, error: null } })?.kind).toBe('gps-wait')
  })
  it('refuses a fix worse than 200 m, like the server, and accepts an unknown accuracy', () => {
    expect(blockerOf({ ...base, fix: { position: { ...here.position!, accuracy: 201 }, error: null } })?.message).toContain('201 m')
    expect(blockerOf({ ...base, fix: { position: { ...here.position!, accuracy: 200 }, error: null } })).toBeNull()
    expect(blockerOf({ ...base, fix: { position: { ...here.position!, accuracy: null }, error: null } })).toBeNull()
  })
})

describe('nearestOf and outsideWarning', () => {
  it('picks the closest location and warns only outside its radius', () => {
    const far: WorkLocation = { ...office, id: 2, name: 'Gudang', latitude: -6.3 }
    const inside = nearestOf(here.position, [far, office])!
    expect(inside.location.name).toBe('Kantor')
    expect(inside.inside).toBe(true)
    expect(outsideWarning(inside)).toBeUndefined()
    const outside = nearestOf({ latitude: -6.2045, longitude: 106.8, accuracy: 10 }, [office])!
    expect(outside.inside).toBe(false)
    expect(outsideWarning(outside)).toMatch(/^Menurut GPS, Anda 50\d m dari Kantor \(radius 100 m\)/)
  })
  it('is null without a fix or a location', () => {
    expect(nearestOf(null, [office])).toBeNull()
    expect(nearestOf(here.position, [])).toBeNull()
    expect(outsideWarning(null)).toBeUndefined()
  })
})

describe('earlyLeaveMinutes', () => {
  // Tuesday 2026-11-10, WIB (UTC+7). Check-in 08:00 local = 01:00Z.
  const today = (over: Partial<TodayStatus> = {}) => ({
    record: record(), date: '2026-11-10', record_day_off: false, timezone: 'Asia/Jakarta' as const,
    employee: { name: 'A', shift: { name: 'Pagi', start_time: '08:00', end_time: '17:00' }, locations: [office] }, ...over,
  })
  it('counts the minutes before the shift end, as the server stores them', () => {
    expect(earlyLeaveMinutes(today(), Date.parse('2026-11-10T09:15:00Z'))).toBe(45) // 16:15 local
    expect(earlyLeaveMinutes(today(), Date.parse('2026-11-10T10:00:00Z'))).toBe(0) // 17:00 local
    expect(earlyLeaveMinutes(today(), Date.parse('2026-11-10T11:00:00Z'))).toBe(0) // overtime, not early
  })
  it('is zero on a day off, without a shift, or once checked out', () => {
    expect(earlyLeaveMinutes(today({ record_day_off: true }), Date.parse('2026-11-10T05:00:00Z'))).toBe(0)
    expect(earlyLeaveMinutes(today({ employee: { name: 'A', shift: null, locations: [office] } }), Date.parse('2026-11-10T05:00:00Z'))).toBe(0)
    expect(earlyLeaveMinutes(today({ record: record({ check_out_at: '2026-11-10T05:00:00.000Z' }) }), Date.parse('2026-11-10T05:00:00Z'))).toBe(0)
  })
  it('follows an overnight shift into the next morning', () => {
    // Night shift 22:00–06:00, checked in Tuesday 22:00 local (15:00Z), checking out Wednesday 05:00 local (22:00Z Tuesday).
    const night = today({
      date: '2026-11-11', record: record({ date: '2026-11-10', check_in_at: '2026-11-10T15:00:00.000Z' }),
      employee: { name: 'A', shift: { name: 'Malam', start_time: '22:00', end_time: '06:00' }, locations: [office] },
    })
    expect(earlyLeaveMinutes(night, Date.parse('2026-11-10T22:00:00Z'))).toBe(60)
  })
})
