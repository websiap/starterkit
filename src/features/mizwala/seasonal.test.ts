import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import type { QurbanList, Ramadhan, Snapshot } from './contract'
import { parseQurban } from './contract'
import { EMPTY_INFO, slideHasContent, type BookSummary } from './lib/info'
import { parseRamadhanCsv } from './lib/officers-csv'
import { DEFAULT_PHASES, phaseAt } from './lib/phases'
import type { DayTimes } from './lib/prayer'
import { generateNights, nightFor, openSeats, qurbanPage, tarawihTonight, type QurbanAnimal } from './lib/seasonal'
import { driftPosition, sleeping, type SleepSettings } from './lib/sleep'

// Jakarta, 12 December 2026 (see phases.test.ts). Isya 19:19: adzan to 19:23, iqomah to 19:31, sholat to 19:41.
const TIMES: DayTimes = { imsak: 239, subuh: 249, terbit: 330, dzuhur: 709, ashar: 916, maghrib: 1083, isya: 1159 }
const at = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }

describe('Ramadhan rules', () => {
  it('makes 30 evenings and keeps each night number names when the start moves', () => {
    const nights = generateNights('2027-02-07', [])
    expect(nights).toHaveLength(30)
    expect([nights[0].date, nights[29].date]).toEqual(['2027-02-07', '2027-03-08'])
    const moved = generateNights('2027-02-08', [{ ...nights[0], imam: 'Ust. A' }])
    expect(moved[0]).toEqual({ night: 1, date: '2027-02-08', imam: 'Ust. A', bilal: '', kultum: '', takjil: '' })
  })

  it('shows tonight, else the coming night; tarawih on a listed evening or before a Ramadhan day', () => {
    const nights = generateNights('2027-02-07', [])
    expect(nightFor(nights, '2027-02-01')?.night).toBe(1)
    expect(nightFor(nights, '2027-02-10')?.night).toBe(4)
    expect(nightFor(nights, '2027-03-09')).toBeNull()
    expect(tarawihTonight(nights, '2027-02-10', 9)).toBe(true)
    expect(tarawihTonight([], '2027-02-10', 9)).toBe(true)
    expect(tarawihTonight([], '2027-03-09', 10)).toBe(false)
  })

  it('reads the Ramadhan spreadsheet by night number, all or nothing', () => {
    const made = Array.from({ length: 30 }, (_, i) => i + 1)
    expect(parseRamadhanCsv('malam,imam,bilal,kultum,takjil\n1,Ust. A,B,Ust. C,Keluarga D\n2,,,,', made).rows).toHaveLength(2)
    expect(parseRamadhanCsv('malam;imam;bilal;kultum;takjil\n2;X;;;', made).rows).toEqual([{ night: 2, imam: 'X', bilal: '', kultum: '', takjil: '' }])
    const bad = parseRamadhanCsv('malam,imam,bilal,kultum,takjil\n31,X,,,\n1,X,,,\n1,Y,,,\n5,Z,,,', [1, 2])
    expect(bad).toEqual({ rows: [], errors: ['Baris 2: malam "31" harus angka 1–30.', 'Baris 4: malam ke-1 muncul lebih dari sekali.', 'Baris 5: malam ke-5 belum dibuat. Buat 30 malam dulu.'] })
    expect(parseRamadhanCsv('malam,imam\n1,X', made).errors).toEqual(['Kolom wajib tidak ada: bilal, kultum, takjil. Gunakan template.'])
  })

  it('puts a dark tarawih screen after Isya on a tarawih evening only', () => {
    const phase = (time: string, tarawih: boolean, settings = DEFAULT_PHASES) => phaseAt(TIMES, at(time) * 60, false, settings, tarawih).id
    expect([phase('19:40', true), phase('19:41', true), phase('20:40', true), phase('20:41', true)]).toEqual(['sholat', 'tarawih', 'tarawih', 'normal'])
    expect(phase('19:45', false)).toBe('normal')
    expect(phase('19:45', true, { ...DEFAULT_PHASES, tarawihMin: 0 })).toBe('normal')
    expect(phase('19:45', true, { ...DEFAULT_PHASES, on: false })).toBe('normal')
  })
})

describe('qurban rules', () => {
  const group: QurbanAnimal = { id: 1, kind: 'group', label: 'Sapi 1', shares: [{ name: 'A', paid: true }, { name: 'B', paid: false }, ...Array.from({ length: 5 }, () => ({ name: '', paid: false }))] }

  it('fills open seats, refuses too many participants, and never marks an empty seat paid', () => {
    expect(openSeats(group)).toBe(5)
    const parsed = parseQurban({ kind: 'group', label: '  Sapi   2 ', shares: [{ name: 'A', paid: true }, { name: '', paid: true }] })
    expect(parsed).toEqual({ kind: 'group', label: 'Sapi 2', shares: [{ name: 'A', paid: true }, ...Array.from({ length: 6 }, () => ({ name: '', paid: false }))] })
    expect(parseQurban({ kind: 'goat', label: 'Kambing 1', shares: [{ name: 'A' }, { name: 'B' }] })).toBe('Kambing paling banyak 1 peserta.')
    expect(parseQurban({ kind: 'horse', label: 'X' })).toBe('Pilih jenis hewan.')
    expect(parseQurban({ kind: 'cow', label: '' })).toBe('Isi nama hewan (paling panjang 40 karakter), misalnya "Sapi 1".')
  })

  it('turns pages of animals on the slide', () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...group, id: i + 1 }))
    expect(qurbanPage(many, 0).map(a => a.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(qurbanPage(many, 1).map(a => a.id)).toEqual([7, 8])
    expect(qurbanPage(many, 2).map(a => a.id)).toEqual([1, 2, 3, 4, 5, 6])
    expect(qurbanPage([], 3)).toEqual([])
  })

  it('skips Ramadhan and qurban slides with nothing to show', () => {
    const book: BookSummary = { id: 7, name: 'Infaq Ramadhan', opening: 0, income: 0, expense: 0, balance: 0, lines: [] }
    expect(slideHasContent({ type: 'qurban', ref: null }, EMPTY_INFO, '2027-02-10', 3)).toBe(false)
    expect(slideHasContent({ type: 'qurban', ref: null }, { ...EMPTY_INFO, qurban: [group] }, '2027-02-10', 3)).toBe(true)
    expect(slideHasContent({ type: 'ramadhan', ref: null }, EMPTY_INFO, '2027-02-10', 3)).toBe(false)
    expect(slideHasContent({ type: 'ramadhan', ref: 7 }, { ...EMPTY_INFO, books: [book] }, '2027-02-10', 3)).toBe(true)
    expect(slideHasContent({ type: 'ramadhan', ref: null }, { ...EMPTY_INFO, nights: generateNights('2027-02-07', []) }, '2027-02-10', 3)).toBe(true)
  })
})

describe('sleep schedule', () => {
  const s: SleepSettings = { on: true, fromMin: at('19:45'), untilMin: at('05:00'), wakeMin: 20 }
  const asleep = (time: string, settings = s, phase: Parameters<typeof sleeping>[3] = 'normal') => sleeping(settings, at(time), TIMES, phase)

  it('sleeps in its hours (across midnight), waking before each prayer until 30 minutes after it', () => {
    expect([asleep('19:46'), asleep('19:50'), asleep('23:59'), asleep('00:00'), asleep('03:48'), asleep('03:49'), asleep('04:38'), asleep('04:39'), asleep('05:00')])
      .toEqual([false, true, true, true, true, false, false, true, false])
    expect(asleep('12:00')).toBe(false)
  })

  it('stays awake in any worship phase or tarawih, and when off', () => {
    expect([asleep('20:00', s, 'sholat'), asleep('20:00', s, 'tarawih'), asleep('20:00', s, 'syuruq')]).toEqual([false, false, true])
    expect(asleep('23:00', { ...s, on: false })).toBe(false)
    expect(asleep('23:00', { ...s, untilMin: s.fromMin })).toBe(false)
  })

  it('moves the small clock every minute within the screen', () => {
    const spots = Array.from({ length: 60 }, (_, i) => driftPosition(29_000_000 + i))
    expect(spots.every(p => p.left >= 8 && p.left < 80 && p.top >= 8 && p.top < 80)).toBe(true)
    expect(new Set(spots.map(p => `${p.left},${p.top}`)).size).toBeGreaterThan(50)
  })
})

describe('Ramadhan and qurban admin', () => {
  it('makes nights, saves names, imports a spreadsheet, and clears', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/mizwala/ramadhan')).status).toBe(401)
    expect(await (await call('/api/admin/mizwala/ramadhan', { method: 'PUT', cookie, body: { nights: [{ night: 1, imam: 'A', bilal: '', kultum: '', takjil: '' }] } })).json()).toEqual({ error: 'Buat 30 malam dulu.' })
    expect((await call('/api/admin/mizwala/ramadhan/generate', { method: 'POST', cookie, body: { start: '2027-02-31' } })).status).toBe(400)
    const made = await (await call('/api/admin/mizwala/ramadhan/generate', { method: 'POST', cookie, body: { start: '2027-02-07' } })).json<Ramadhan>()
    expect(made.nights).toHaveLength(30)

    const saved = await (await call('/api/admin/mizwala/ramadhan', { method: 'PUT', cookie, body: { nights: [{ night: 1, imam: ' Ust. A ', bilal: 'B', kultum: 'Ust. C', takjil: 'Keluarga D' }] } })).json<Ramadhan>()
    expect(saved.nights[0]).toEqual({ night: 1, date: '2027-02-07', imam: 'Ust. A', bilal: 'B', kultum: 'Ust. C', takjil: 'Keluarga D' })
    expect((await call('/api/admin/mizwala/ramadhan', { method: 'PUT', cookie, body: { nights: [{ night: 1, imam: 'x'.repeat(61), bilal: '', kultum: '', takjil: '' }] } })).status).toBe(400)

    const bad = await call('/api/admin/mizwala/ramadhan/import', { method: 'POST', cookie, body: { csv: 'malam,imam,bilal,kultum,takjil\n2,X,,,\n40,Y,,,' } })
    expect(bad.status).toBe(422)
    expect((await call('/api/admin/mizwala/ramadhan/import', { method: 'POST', cookie, body: { csv: 'malam,imam,bilal,kultum,takjil\n2,Ust. E,,,' } }).then(r => r.json()))).toEqual({ imported: 1 })

    // The isbat moved the start a day: every night keeps its names.
    const moved = await (await call('/api/admin/mizwala/ramadhan/generate', { method: 'POST', cookie, body: { start: '2027-02-08' } })).json<Ramadhan>()
    expect(moved.nights.slice(0, 2).map(n => [n.date, n.imam])).toEqual([['2027-02-08', 'Ust. A'], ['2027-02-09', 'Ust. E']])
    expect(await (await call('/api/admin/mizwala/ramadhan', { method: 'DELETE', cookie })).json()).toEqual({ nights: [] })
  })

  it('keeps qurban animals, a Ramadhan slide with its infaq book, and sends both to screens', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/admin/mizwala/qurban', { method: 'POST', cookie, body: { kind: 'goat', label: '' } })).status).toBe(400)
    const added = await call('/api/admin/mizwala/qurban', { method: 'POST', cookie, body: { kind: 'goat', label: 'Kambing 1', shares: [] } })
    expect(added.status).toBe(201)
    await call('/api/admin/mizwala/qurban', { method: 'POST', cookie, body: { kind: 'group', label: 'Sapi 1', shares: [{ name: 'A', paid: true }] } })
    const list = await (await call('/api/admin/mizwala/qurban', { cookie })).json<QurbanList>()
    expect(list.animals.map(a => [a.label, a.shares.length])).toEqual([['Sapi 1', 7], ['Kambing 1', 1]]) // groups first
    const goat = list.animals[1]
    const updated = await (await call(`/api/admin/mizwala/qurban/${goat.id}`, { method: 'PUT', cookie, body: { kind: 'goat', label: 'Kambing 1', shares: [{ name: 'Pak Budi', paid: false }] } })).json<QurbanList>()
    expect(updated.animals[1].shares).toEqual([{ name: 'Pak Budi', paid: false }])
    expect((await call('/api/admin/mizwala/qurban/999', { method: 'DELETE', cookie })).status).toBe(404)

    const { id: bookId } = await (await call('/api/admin/mizwala/info/books', { method: 'POST', cookie, body: { name: 'Infaq Ramadhan', opening: 0 } })).json<BookSummary>()
    expect((await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'ramadhan', ref: 999, durationS: 10 } })).status).toBe(400)
    expect((await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'qurban', ref: bookId, durationS: 10 } })).status).toBe(201)
    const slide = await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'ramadhan', ref: bookId, durationS: 10 } })
    expect(slide.status).toBe(201)
    const { slides } = await slide.json<{ slides: { type: string; ref: number | null }[] }>()
    expect(slides.map(s => [s.type, s.ref])).toEqual([['qurban', null], ['ramadhan', bookId]])
    expect((await call(`/api/admin/mizwala/info/books/${bookId}`, { method: 'DELETE', cookie })).status).toBe(409)

    await call('/api/admin/mizwala/ramadhan/generate', { method: 'POST', cookie, body: { start: '2027-02-07' } })
    const pair = await call('/api/tv/pair', { method: 'POST', body: {} })
    const { code } = await pair.json<{ code: string }>()
    await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name: 'TV' } })
    const snapshot = await (await call('/api/tv/snapshot', { cookie: cookieOf(pair) })).json<Snapshot>()
    expect(snapshot.info.nights).toHaveLength(30)
    expect(snapshot.info.qurban.map(a => a.label)).toEqual(['Sapi 1', 'Kambing 1'])
    expect(snapshot.slides.map(s => s.type)).toEqual(['qurban', 'ramadhan'])
  })
})
