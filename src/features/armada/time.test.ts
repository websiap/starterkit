import { describe, expect, it } from 'vitest'
import { addDays, addMonths, dayOf, dayStart, instantOf, isDay, isMonth, monthRange, wallOf } from './time'

const WIB = 'Asia/Jakarta', WITA = 'Asia/Makassar', WIT = 'Asia/Jayapura'

describe('office time (SPEC 4)', () => {
  it('reads one wall clock as instants an hour apart in each zone', () => {
    expect(instantOf('2027-03-10T09:00', WIB)).toBe(Date.parse('2027-03-10T02:00:00Z'))
    expect(instantOf('2027-03-10T09:00', WITA)).toBe(Date.parse('2027-03-10T01:00:00Z'))
    expect(instantOf('2027-03-10T09:00', WIT)).toBe(Date.parse('2027-03-10T00:00:00Z'))
  })
  it('knows the office day while UTC is still on the day before', () => {
    const early = Date.parse('2027-03-09T17:30:00Z')
    expect(wallOf(early, WIB)).toBe('2027-03-10T00:30')
    expect(dayOf(early, WIB)).toBe('2027-03-10')
    expect(dayStart('2027-03-10', WIB)).toBe(Date.parse('2027-03-09T17:00:00Z'))
  })
  it('refuses what is not a real date or time', () => {
    for (const wall of ['2027-02-30T09:00', '2027-03-10T24:00', '2027-03-10 09:00', '2027-3-10T09:00', '', null, 5]) expect(instantOf(wall, WIB)).toBeNull()
    expect(isDay('2028-02-29')).toBe(true)
    expect(isDay('2027-02-29')).toBe(false)
    expect(isMonth('2027-13')).toBe(false)
  })
  it('steps over months and years', () => {
    expect(addDays('2027-12-31', 1)).toBe('2028-01-01')
    expect(addMonths('2027-12', 1)).toBe('2028-01')
    expect(monthRange('2027-12', WIB)).toEqual({ start: Date.parse('2027-11-30T17:00:00Z'), end: Date.parse('2027-12-31T17:00:00Z') })
  })
})
