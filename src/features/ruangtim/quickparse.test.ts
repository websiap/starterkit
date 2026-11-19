// Quick create's free text (quickparse.ts): dates, times, people, labels, and the name that is left.
import { describe, expect, it } from 'vitest'
import { quickParse, type QuickContext } from './quickparse'

// Thursday 19 November 2026, 08.00.
const context: QuickContext = {
  today: '2026-11-19',
  now: '08:00',
  people: [{ id: 1, fullName: 'Budi Santoso' }, { id: 2, fullName: 'Budiman Hakim' }, { id: 3, fullName: 'Rina Hartono' }, { id: 4, fullName: 'Dewi Anggraini' }],
  labels: [{ id: 10, name: 'RAB' }, { id: 11, name: 'Ruang keluarga' }],
}
const parse = (text: string, dismissed: string[] = []) => quickParse(text, context, new Set(dismissed))
const dueOf = (text: string) => parse(text).due

describe('quickParse', () => {
  it('reads the example of SPEC', () => {
    const result = parse('Kirim RAB ke Bu Sari besok 17.00 @rina #RAB')
    expect(result.name).toBe('Kirim RAB ke Bu Sari')
    expect(result.due).toEqual({ day: '2026-11-20', time: '17:00' })
    expect(result.memberIds).toEqual([3])
    expect(result.labels).toEqual([{ id: 10, name: 'RAB' }])
    expect(result.tokens.map(token => token.kind)).toEqual(['date', 'time', 'member', 'label'])
  })

  it('knows relative days, weekdays, and next week', () => {
    expect(dueOf('a hari ini')).toEqual({ day: '2026-11-19', time: null })
    expect(dueOf('a lusa')).toEqual({ day: '2026-11-21', time: null })
    expect(dueOf('a Jumat')).toEqual({ day: '2026-11-20', time: null })
    expect(dueOf("a jum'at")).toEqual({ day: '2026-11-20', time: null })
    expect(dueOf('a hari Kamis')).toEqual({ day: '2026-11-19', time: null }) // today counts
    expect(dueOf('a Senin')).toEqual({ day: '2026-11-23', time: null })
    expect(dueOf('a Rabu depan')).toEqual({ day: '2026-11-25', time: null })
    expect(dueOf('a minggu depan')).toEqual({ day: '2026-11-23', time: null }) // next week's Monday
    expect(dueOf('a Minggu')).toEqual({ day: '2026-11-22', time: null }) // Sunday
    expect(dueOf('laporan minggu ini')).toBeNull() // "this week", not Sunday
  })

  it('knows calendar dates', () => {
    expect(dueOf('a 25 Des')).toEqual({ day: '2026-12-25', time: null })
    expect(dueOf('a 3 Januari')).toEqual({ day: '2027-01-03', time: null }) // passed this year: next year
    expect(dueOf('a 17 agustus 2027')).toEqual({ day: '2027-08-17', time: null })
    expect(dueOf('a tgl 25')).toEqual({ day: '2026-11-25', time: null })
    expect(dueOf('a tanggal 5')).toEqual({ day: '2026-12-05', time: null })
    expect(dueOf('a 25/12')).toEqual({ day: '2026-12-25', time: null })
    expect(dueOf('a 1/2/27')).toEqual({ day: '2027-02-01', time: null })
    expect(dueOf('a 31 Nov')).toBeNull()
    expect(dueOf('lantai 1-2')).toBeNull()
  })

  it('knows times, with or without a day', () => {
    expect(dueOf('a besok jam 9')).toEqual({ day: '2026-11-20', time: '09:00' })
    expect(dueOf('a besok jam 3')).toEqual({ day: '2026-11-20', time: '15:00' }) // working hours
    expect(dueOf('a besok jam 3 pagi')).toEqual({ day: '2026-11-20', time: '03:00' })
    expect(dueOf('a besok pukul 14.30')).toEqual({ day: '2026-11-20', time: '14:30' })
    expect(dueOf('a besok 7 malam')).toEqual({ day: '2026-11-20', time: '19:00' })
    expect(dueOf('a besok 1 siang')).toEqual({ day: '2026-11-20', time: '13:00' })
    expect(dueOf('a 16:00')).toEqual({ day: '2026-11-19', time: '16:00' }) // a time alone: today…
    expect(dueOf('a 07.30')).toEqual({ day: '2026-11-20', time: '07:30' }) // …or tomorrow once passed
    expect(dueOf('beli Rp 18.400 semen')).toBeNull()
    expect(dueOf('a 25.70')).toBeNull()
  })

  it('takes the first date and the first time, leaving later ones in the name', () => {
    const result = parse('rapat besok 10.00 bahas jadwal Jumat 15.00')
    expect(result.due).toEqual({ day: '2026-11-20', time: '10:00' })
    expect(result.name).toBe('rapat bahas jadwal Jumat 15.00')
  })

  it('finds people by a word of their name, and leaves unclear ones', () => {
    expect(parse('a @dewi').memberIds).toEqual([4])
    expect(parse('a @budi').memberIds).toEqual([1]) // first name exactly "Budi"
    expect(parse('a @bud').tokens[0]).toMatchObject({ kind: 'member', person: null, matches: 2 })
    expect(parse('a @bud').name).toBe('a @bud') // unclear: stays in the name
    expect(parse('a @santo').memberIds).toEqual([1])
    expect(parse('a @siapa').tokens[0]).toMatchObject({ person: null, matches: 0 })
    expect(parse('email budi@contoh.test').tokens).toEqual([]) // not after a space
  })

  it('matches labels by name and offers new ones', () => {
    expect(parse('a #rab #ruang_keluarga #Darurat').labels).toEqual([{ id: 10, name: 'RAB' }, { id: 11, name: 'Ruang keluarga' }, { id: null, name: 'Darurat' }])
    expect(parse('a #RAB #rab').labels).toHaveLength(1)
  })

  it('a dismissed chip keeps its words in the name and sets nothing', () => {
    const result = parse('Rapat Jumat @dewi', ['date:jumat'])
    expect(result.due).toBeNull()
    expect(result.name).toBe('Rapat Jumat')
    expect(result.memberIds).toEqual([4])
    expect(result.tokens.map(token => token.key)).toEqual(['date:jumat', 'member:dewi'])
  })
})
