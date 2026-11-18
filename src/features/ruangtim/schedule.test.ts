// Pure tests of recurrence.ts and ics.ts (phase 3).
import { describe, expect, it } from 'vitest'
import { dayKey } from './app/format'
import { foldLine, icsCalendar, icsText } from './ics'
import {
  addMonths, atLocal, cardDueAt, cardRunName, dayValue, describeDays, describeRule, eventOccurrences, isMonthDay, isoWeek, lastCardRun, lastCheckinAt,
  localTime, nextCardRun, nextCheckinAt, nextEventReminder, nextOccurrence, timeOfDay, type CardRule,
} from './recurrence'

const TZ = 'Asia/Jakarta'
const at = (key: string, time = '09:00') => atLocal(key, time, TZ)
const keys = (times: number[]) => times.map(time => `${dayKey(time, TZ)} ${localTime(time, TZ)}`)

describe('time values', () => {
  it('parses times and days', () => {
    expect(timeOfDay('9.30')).toBe('09:30')
    expect(timeOfDay('17:00')).toBe('17:00')
    expect(timeOfDay('24:00')).toBeNull()
    expect(dayValue('2026-02-29')).toBeNull()
    expect(dayValue('2028-02-29')).toBe('2028-02-29')
    expect(localTime(at('2026-11-19', '07:05'), TZ)).toBe('07:05')
  })

  it('clamps month days', () => {
    expect(isMonthDay('2026-11-30', 31)).toBe(true)
    expect(isMonthDay('2026-12-30', 31)).toBe(false)
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2026-11-19', 2)).toBe('2027-01-19')
    expect(isoWeek('2026-11-19')).toBe(47)
    expect(isoWeek('2027-01-01')).toBe(53)
  })
})

describe('events', () => {
  const weekly = { startsAt: at('2026-11-16', '10:00'), endsAt: at('2026-11-16', '11:00'), allDay: false, repeat: { freq: 'weekly' as const, days: [0, 3] as (0 | 3)[], until: null, count: null } }

  it('lists a single event once, when it overlaps the range', () => {
    const single = { ...weekly, repeat: { freq: 'none' as const } }
    expect(eventOccurrences(single, at('2026-11-01'), at('2026-12-01'), TZ)).toEqual([{ start: weekly.startsAt, end: weekly.endsAt }])
    expect(eventOccurrences(single, at('2026-11-17'), at('2026-12-01'), TZ)).toEqual([])
  })

  it('repeats weekly on the chosen days, keeping the wall-clock time and length', () => {
    const list = eventOccurrences(weekly, at('2026-11-16', '00:00'), at('2026-12-01', '00:00'), TZ)
    expect(keys(list.map(o => o.start))).toEqual(['2026-11-16 10:00', '2026-11-19 10:00', '2026-11-23 10:00', '2026-11-26 10:00', '2026-11-30 10:00'])
    expect(list.every(o => o.end - o.start === 3_600_000)).toBe(true)
  })

  it('stops at until and count, and skips cancelled occurrences', () => {
    const until = { ...weekly, repeat: { ...weekly.repeat, until: '2026-11-23' } }
    expect(eventOccurrences(until, at('2026-11-01'), at('2027-01-01'), TZ)).toHaveLength(3)
    const counted = { ...weekly, repeat: { ...weekly.repeat, count: 4 } }
    // Counting starts at the first occurrence even when the range starts later.
    expect(keys(eventOccurrences(counted, at('2026-11-20'), at('2027-01-01'), TZ).map(o => o.start))).toEqual(['2026-11-23 10:00', '2026-11-26 10:00'])
    const cancelled = new Set([at('2026-11-19', '10:00')])
    expect(eventOccurrences(weekly, at('2026-11-16', '00:00'), at('2026-11-21'), TZ, cancelled)).toHaveLength(1)
  })

  it('repeats monthly on the same day (or the last day of a short month) and daily', () => {
    const monthly = { startsAt: at('2026-10-31'), endsAt: at('2026-10-31', '10:00'), allDay: false, repeat: { freq: 'monthly' as const, until: null, count: null } }
    expect(keys(eventOccurrences(monthly, at('2026-10-01'), at('2027-01-15'), TZ).map(o => o.start))).toEqual(['2026-10-31 09:00', '2026-11-30 09:00', '2026-12-31 09:00'])
    const daily = { ...monthly, repeat: { freq: 'daily' as const, until: null, count: 3 } }
    expect(eventOccurrences(daily, at('2026-10-01'), at('2027-01-15'), TZ)).toHaveLength(3)
  })

  it('finds the next occurrence and the next reminder', () => {
    expect(keys([nextOccurrence(weekly, at('2026-11-16', '10:00'), TZ)!.start])).toEqual(['2026-11-19 10:00'])
    // 30 minutes before, then at the start.
    expect(keys([nextEventReminder(weekly, 30, at('2026-11-16', '08:00'), TZ)!.at])).toEqual(['2026-11-16 09:30'])
    expect(keys([nextEventReminder(weekly, 30, at('2026-11-16', '09:30'), TZ)!.at])).toEqual(['2026-11-16 10:00'])
    expect(keys([nextEventReminder(weekly, null, at('2026-11-16', '10:00'), TZ)!.at])).toEqual(['2026-11-19 10:00'])
  })
})

describe('check-ins', () => {
  const weekdays = [0, 1, 2, 3, 4]

  it('opens rounds on the chosen days only', () => {
    let time = at('2026-11-14', '12:00') // a Saturday
    const rounds: number[] = []
    for (let i = 0; i < 6; i++) {
      time = nextCheckinAt(weekdays, '09:00', time, TZ)!
      rounds.push(time)
    }
    expect(keys(rounds)).toEqual(['2026-11-16 09:00', '2026-11-17 09:00', '2026-11-18 09:00', '2026-11-19 09:00', '2026-11-20 09:00', '2026-11-23 09:00'])
  })

  it('catches up with the latest missed round only', () => {
    expect(keys([lastCheckinAt(weekdays, '09:00', at('2026-11-22', '20:00'), at('2026-11-16', '09:00'), TZ)!])).toEqual(['2026-11-20 09:00'])
    expect(lastCheckinAt(weekdays, '09:00', at('2026-11-16', '08:00'), at('2026-11-16', '08:00'), TZ)).toBeNull()
  })
})

describe('recurring cards', () => {
  const rule: CardRule = {
    frequency: 'daily', days: [], dayOfMonth: 1, time: '08:00', start: '2026-11-16', end: '2026-11-20', suffix: 'date',
    copy: { labels: true, members: true, checklists: true, items: true, itemMembers: true, attachments: false },
  }

  it('runs daily between start and end', () => {
    expect(keys([nextCardRun(rule, at('2026-11-01'), TZ)!])).toEqual(['2026-11-16 08:00'])
    expect(keys([nextCardRun(rule, at('2026-11-16', '08:00'), TZ)!])).toEqual(['2026-11-17 08:00'])
    expect(nextCardRun(rule, at('2026-11-20', '08:00'), TZ)).toBeNull()
    expect(keys([lastCardRun(rule, at('2026-11-25'), at('2026-11-16', '08:00'), TZ)!])).toEqual(['2026-11-20 08:00'])
  })

  it('runs weekly and monthly', () => {
    const weekly: CardRule = { ...rule, frequency: 'weekly', days: [0, 4], end: null }
    expect(keys([nextCardRun(weekly, at('2026-11-16', '09:00'), TZ)!])).toEqual(['2026-11-20 08:00'])
    const monthly: CardRule = { ...rule, frequency: 'monthly', dayOfMonth: 31, end: null }
    expect(keys([nextCardRun(monthly, at('2026-11-16'), TZ)!])).toEqual(['2026-11-30 08:00'])
  })

  it('dates the generated card and names it', () => {
    const run = at('2026-11-19', '08:00')
    expect(keys([cardDueAt(rule, run, TZ)])).toEqual(['2026-11-20 08:00'])
    expect(keys([cardDueAt({ ...rule, frequency: 'weekly' }, run, TZ)])).toEqual(['2026-11-26 08:00'])
    expect(keys([cardDueAt({ ...rule, frequency: 'monthly' }, run, TZ)])).toEqual(['2026-12-19 08:00'])
    expect(cardRunName('Laporan kas', 'date', run, 3, TZ)).toBe('Laporan kas · 19 Nov 2026')
    expect(cardRunName('Laporan kas', 'week', run, 3, TZ)).toBe('Laporan kas · Minggu 47')
    expect(cardRunName('Laporan kas', 'sequence', run, 3, TZ)).toBe('Laporan kas · #3')
    expect(cardRunName('Laporan kas', 'none', run, 3, TZ)).toBe('Laporan kas')
    expect(cardRunName('x'.repeat(200), 'sequence', run, 12, TZ)).toHaveLength(200)
    expect(describeRule({ frequency: 'weekly', days: [0, 1, 2, 3, 4], dayOfMonth: 1, time: '09:00' })).toBe('Setiap Senin–Jumat 09.00')
    expect(describeDays([0, 1, 2, 3, 4, 5])).toBe('Senin–Sabtu')
    expect(describeDays([0, 2, 4, 5, 6])).toBe('Senin, Rabu, Jumat–Minggu')
    expect(describeDays([0, 1])).toBe('Senin, Selasa')
  })
})

describe('ics', () => {
  it('escapes and folds', () => {
    expect(icsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne')
    const folded = foldLine(`SUMMARY:${'é'.repeat(60)}`)
    expect(folded.split('\r\n ').every(line => new TextEncoder().encode(line).length <= 75)).toBe(true)
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(60)}`)
  })

  it('writes timed and all-day events', () => {
    const text = icsCalendar('Jadwal Rina', [
      { uid: 'e1-1@ruangtim', start: Date.UTC(2026, 10, 19, 3), end: Date.UTC(2026, 10, 19, 4), allDay: false, title: 'Rapat', description: '', location: 'https://meet', url: 'https://x/app', updatedAt: 0 },
      { uid: 'e2-1@ruangtim', start: at('2026-12-25', '00:00'), end: at('2026-12-26', '00:00'), allDay: true, title: 'Libur', description: 'Kantor tutup', location: '', url: 'https://x/app', updatedAt: 0 },
    ], TZ, 0)
    expect(text).toContain('DTSTART:20261119T030000Z')
    expect(text).toContain('DTSTART;VALUE=DATE:20261225\r\nDTEND;VALUE=DATE:20261226')
    expect(text).toContain('LOCATION:https://meet')
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })
})
