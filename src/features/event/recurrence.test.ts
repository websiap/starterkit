import { describe, expect, it } from 'vitest'
import { describeRule, fromUtc, generateDates, MAX_DATES, parseRule, planRegeneration, toUtc, type ExistingDate, type RecurrenceRule } from './recurrence'

const rule = (patch: Partial<RecurrenceRule>): RecurrenceRule => ({
  frequency: 'daily', interval: 1, times: [{ time: '09:00', duration_minutes: 120 }], start: '2026-12-01', count: 3, excluded_dates: [], default_capacity: null, ...patch,
})
const days = (r: RecurrenceRule, tz: 'Asia/Jakarta' | 'Asia/Makassar' = 'Asia/Jakarta') => generateDates(r, tz).dates.map((d) => fromUtc(d.starts_at, tz).day)

describe('time zones', () => {
  it('converts WIB, WITA, and WIT local times to UTC and back', () => {
    expect(toUtc('2026-12-01', '09:00', 'Asia/Jakarta')).toBe('2026-12-01T02:00:00.000Z')
    expect(toUtc('2026-12-01', '09:00', 'Asia/Makassar')).toBe('2026-12-01T01:00:00.000Z')
    expect(toUtc('2026-12-01', '06:30', 'Asia/Jayapura')).toBe('2026-11-30T21:30:00.000Z')
    expect(fromUtc('2026-11-30T21:30:00.000Z', 'Asia/Jayapura')).toEqual({ day: '2026-12-01', time: '06:30' })
  })
})

describe('generateDates', () => {
  it('daily every 2 days with an end time from the duration', () => {
    const { dates } = generateDates(rule({ interval: 2 }), 'Asia/Jakarta')
    expect(dates.map((d) => d.starts_at)).toEqual(['2026-12-01T02:00:00.000Z', '2026-12-03T02:00:00.000Z', '2026-12-05T02:00:00.000Z'])
    expect(dates[0]!.ends_at).toBe('2026-12-01T04:00:00.000Z')
  })

  it('weekly on several days, every other week, counted from the start week', () => {
    // 2026-12-01 is a Tuesday.
    expect(days(rule({ frequency: 'weekly', interval: 2, days_of_week: ['mon', 'thu'], count: 4 }))).toEqual(['2026-12-03', '2026-12-14', '2026-12-17', '2026-12-28'])
  })

  it('monthly by date skips months without that date', () => {
    expect(days(rule({ frequency: 'monthly', monthly: { by: 'day_of_month', days: [31] }, start: '2027-01-01', count: 3 }))).toEqual(['2027-01-31', '2027-03-31', '2027-05-31'])
  })

  it('monthly on the last and on the second Friday', () => {
    expect(days(rule({ frequency: 'monthly', monthly: { by: 'week_position', position: -1, day: 'fri' }, count: 3 }))).toEqual(['2026-12-25', '2027-01-29', '2027-02-26'])
    expect(days(rule({ frequency: 'monthly', monthly: { by: 'week_position', position: 2, day: 'fri' }, count: 2 }))).toEqual(['2026-12-11', '2027-01-08'])
  })

  it('several sessions a day count as several dates, in time order, with labels', () => {
    const { dates } = generateDates(rule({ times: [{ time: '14:00', duration_minutes: 60, label: 'Sore' }, { time: '09:00', duration_minutes: 60, label: 'Pagi' }], count: 3 }), 'Asia/Jakarta')
    expect(dates.map((d) => [fromUtc(d.starts_at, 'Asia/Jakarta').day, d.label])).toEqual([['2026-12-01', 'Pagi'], ['2026-12-01', 'Sore'], ['2026-12-02', 'Pagi']])
  })

  it('stops at until (inclusive) and skips excluded dates', () => {
    expect(days(rule({ count: undefined, until: '2026-12-05', excluded_dates: ['2026-12-03'] }))).toEqual(['2026-12-01', '2026-12-02', '2026-12-04', '2026-12-05'])
  })

  it('caps a long schedule at MAX_DATES and says so', () => {
    const { dates, truncated } = generateDates(rule({ count: undefined, until: '2028-12-31', times: [{ time: '08:00', duration_minutes: 30 }, { time: '10:00', duration_minutes: 30 }] }), 'Asia/Jakarta')
    expect(dates).toHaveLength(MAX_DATES)
    expect(truncated).toBe(true)
    expect(generateDates(rule({ count: MAX_DATES }), 'Asia/Jakarta').truncated).toBe(false)
  })
})

describe('parseRule', () => {
  const valid = { frequency: 'weekly', interval: 1, days_of_week: ['fri', 'mon'], times: [{ time: '19:00', duration_minutes: 90 }], start: '2026-12-01', until: '2027-01-31', excluded_dates: [] }

  it('accepts a valid rule and normalizes its lists', () => {
    expect(parseRule(valid)).toEqual({ ...valid, days_of_week: ['mon', 'fri'], default_capacity: null })
  })

  it('refuses contradictions and values out of range', () => {
    expect(parseRule({ ...valid, count: 5 })).toBeNull() // both until and count
    expect(parseRule({ ...valid, until: undefined })).toBeNull() // neither
    expect(parseRule({ ...valid, until: '2026-11-30' })).toBeNull() // before the start
    expect(parseRule({ ...valid, days_of_week: [] })).toBeNull()
    expect(parseRule({ ...valid, start: '2026-02-30' })).toBeNull()
    expect(parseRule({ ...valid, times: [{ time: '24:00', duration_minutes: 60 }] })).toBeNull()
    expect(parseRule({ ...valid, times: [{ time: '19:00', duration_minutes: 60 }, { time: '19:00', duration_minutes: 30 }] })).toBeNull()
    expect(parseRule({ ...valid, frequency: 'monthly', monthly: { by: 'week_position', position: 5, day: 'fri' } })).toBeNull()
    expect(parseRule({ ...valid, interval: 0 })).toBeNull()
  })
})

describe('describeRule', () => {
  it('reads as one Indonesian sentence', () => {
    expect(describeRule(rule({ frequency: 'weekly', interval: 2, days_of_week: ['mon', 'thu'], count: 12 }), 'Asia/Jakarta'))
      .toBe('Setiap 2 minggu pada Senin dan Kamis, pukul 09.00 WIB, mulai 1 Des 2026, 12 jadwal')
    expect(describeRule(rule({ frequency: 'monthly', monthly: { by: 'week_position', position: -1, day: 'fri' }, count: undefined, until: '2027-06-30' }), 'Asia/Makassar'))
      .toBe('Setiap bulan pada Jumat terakhir, pukul 09.00 WITA, mulai 1 Des 2026, sampai 30 Jun 2027')
  })
})

describe('planRegeneration', () => {
  const at = (day: string) => `${day}T02:00:00.000Z`
  const existing = (id: number, day: string, patch: Partial<ExistingDate> = {}): ExistingDate =>
    ({ id, starts_at: at(day), ends_at: at(day).replace('02:', '04:'), label: null, generated: true, customized: false, orders: 0, ...patch })
  const generated = (day: string, label: string | null = null) => ({ starts_at: at(day), ends_at: at(day).replace('02:', '04:'), label })

  it('adds new dates, keeps matches, and removes generated dates the rule dropped', () => {
    const plan = planRegeneration([existing(1, '2026-12-01'), existing(2, '2026-12-02')], [generated('2026-12-01'), generated('2026-12-03')])
    expect(plan).toEqual({ insert: [generated('2026-12-03')], update: [], remove: [2] })
  })

  it('never touches customized dates, dates with orders, or dates added by hand', () => {
    const plan = planRegeneration(
      [existing(1, '2026-12-01', { customized: true }), existing(2, '2026-12-02', { orders: 3 }), existing(3, '2026-12-04', { generated: false, customized: true })],
      [generated('2026-12-01', 'Baru'), generated('2026-12-02', 'Baru')],
    )
    expect(plan).toEqual({ insert: [], update: [], remove: [] })
  })

  it('does not generate a moved date again at the time the rule gave it', () => {
    const moved = existing(1, '2026-12-05', { customized: true, rule_starts_at: at('2026-12-01') })
    expect(planRegeneration([moved], [generated('2026-12-01'), generated('2026-12-02')])).toEqual({ insert: [generated('2026-12-02')], update: [], remove: [] })
  })

  it('updates the label and end of a plain generated date', () => {
    expect(planRegeneration([existing(1, '2026-12-01')], [generated('2026-12-01', 'Pagi')]).update).toEqual([{ id: 1, ...generated('2026-12-01', 'Pagi') }])
  })
})
