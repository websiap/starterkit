import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, cookieOf } from '../../../tests/helpers'
import type { Books, Officers, OfficerImport, Snapshot } from './contract'
import { EMPTY_INFO, fridaySlideDue, longDate, officersOn, quoteAt, rupiah, tickerValues, upcomingKajian, type BookSummary, type ScreenInfo } from './lib/info'
import { parseDailyCsv, parseFridayCsv } from './lib/officers-csv'
import { fillTicker } from './lib/ticker'

describe('mosque information rules', () => {
  const info: ScreenInfo = {
    ...EMPTY_INFO,
    officers: [{ weekday: 5, prayer: 'dzuhur', imam: 'Pak Harian', muadzin: 'Mas Harian' }, { weekday: 5, prayer: 'ashar', imam: 'Ust. Ali', muadzin: '' }, { weekday: 5, prayer: 'subuh', imam: '', muadzin: '' }],
    friday: [{ date: '2026-12-25', khatib: 'Ust. B', imam: 'Ust. C', muadzin: '' }, { date: '2026-12-18', khatib: 'Ust. Khatib', imam: 'Ust. Imam', muadzin: 'Mas Adzan' }],
    books: [{ id: 1, name: 'Kas masjid', opening: 1_000_000, income: 250_000, expense: 50_000, balance: 1_200_000, lines: [] }],
    quotes: [{ text: 'Satu', source: 'HR. A' }, { text: 'Dua', source: '' }],
  }

  it('formats rupiah and dates', () => {
    expect([rupiah(1_250_000), rupiah(0), rupiah(-50_000)]).toEqual(['Rp 1.250.000', 'Rp 0', '-Rp 50.000'])
    expect(longDate('2026-12-18')).toBe('Jumat, 18 Desember 2026')
    expect(longDate('2026-12-18', false)).toBe('18 Desember 2026')
  })

  it('fills the shortcodes; on Friday the Jumat officers lead Dzuhur', () => {
    const friday = { date: '2026-12-18', weekday: 5, dayNumber: 3 }
    expect(tickerValues(info, { ...friday, next: 'dzuhur' })).toEqual({
      imam: 'Ust. Imam', muadzin: 'Mas Adzan', jumat: '18 Desember 2026: khatib Ust. Khatib, imam Ust. Imam, muadzin Mas Adzan', kas: 'Rp 1.200.000', quote: 'Dua',
    })
    expect(tickerValues(info, { ...friday, next: 'ashar' })).toMatchObject({ imam: 'Ust. Ali', muadzin: '' })
    expect(tickerValues(info, { ...friday, next: null }).imam).toBeUndefined()
    // The week after, the next Friday row is the 25th; no muadzin there, so it is left out.
    expect(tickerValues(info, { date: '2026-12-19', weekday: 6, next: 'dzuhur', dayNumber: 4 }).jumat).toBe('25 Desember 2026: khatib Ust. B, imam Ust. C')
    // A running-text row whose value is empty is not shown.
    const rows = fillTicker([{ label: 'Muadzin', text: '{muadzin}' }, { label: 'Kas', text: 'Saldo {kas}' }], tickerValues(info, { ...friday, next: 'ashar' }))
    expect(rows).toEqual([{ label: 'Kas', text: 'Saldo Rp 1.200.000' }])
    expect(tickerValues(EMPTY_INFO, { ...friday, next: 'dzuhur' })).toEqual({ imam: '', muadzin: '' })
  })

  it('picks officers, kajian, quotes, and the Friday slide window', () => {
    expect(officersOn(info.officers, 5).map(o => o.prayer)).toEqual(['dzuhur', 'ashar'])
    expect(quoteAt([1, 2, 3], 4)).toBe(2)
    expect(quoteAt([], 4)).toBeNull()
    const k = (id: number, date: string, time = '') => ({ id, title: `K${id}`, speaker: '', date, time, place: '', mediaId: null })
    expect(upcomingKajian([k(1, '2026-12-20', '19:00'), k(2, '2026-12-01'), k(3, '2026-12-20', '05:00')], '2026-12-12').map(x => x.id)).toEqual([3, 1])
    const maghrib = 18 * 60, dzuhur = 12 * 60
    expect([[4, 17 * 60], [4, 18 * 60], [5, 11 * 60], [5, 12 * 60], [3, 20 * 60]].map(([day, minute]) => fridaySlideDue(day, minute, maghrib, dzuhur))).toEqual([false, true, true, false, false])
  })

  it('reads officer spreadsheets and explains bad rows', () => {
    expect(parseDailyCsv('hari;sholat;imam;muadzin\nSenin;Subuh;Ust. A;B\nMinggu;Zuhur;C;\n').rows).toEqual([
      { weekday: 1, prayer: 'subuh', imam: 'Ust. A', muadzin: 'B' }, { weekday: 0, prayer: 'dzuhur', imam: 'C', muadzin: '' },
    ])
    expect(parseDailyCsv('hari,sholat,imam,muadzin\nSenin,Dhuha,A,B\nSenen,Subuh,A,B').errors).toEqual([
      'Baris 2: sholat "Dhuha" tidak dikenali (Subuh, Dzuhur, Ashar, Maghrib, Isya).', 'Baris 3: hari "Senen" tidak dikenali.',
    ])
    expect(parseFridayCsv('tanggal,khatib,imam,muadzin\n18/12/2026,"Ust. A, Lc",B,C').rows).toEqual([{ date: '2026-12-18', khatib: 'Ust. A, Lc', imam: 'B', muadzin: 'C' }])
    expect(parseFridayCsv('tanggal,khatib,imam,muadzin\n2026-12-17,A,B,C\n2026-12-18,,,').errors).toEqual(['Baris 2: 2026-12-17 bukan hari Jumat.', 'Baris 3: isi minimal satu nama.'])
    expect(parseFridayCsv('tanggal,imam\n2026-12-18,B').errors).toEqual(['Kolom wajib tidak ada: khatib, muadzin. Gunakan template.'])
  })
})

describe('mosque information API', () => {
  it('saves the weekly officers and Friday officers, and imports them all or nothing', async () => {
    const { cookie } = await bootstrapAdmin()
    const put = await call('/api/admin/mizwala/info/officers', { method: 'PUT', cookie, body: { daily: [{ weekday: 1, prayer: 'subuh', imam: 'A', muadzin: '' }, { weekday: 1, prayer: 'isya', imam: '', muadzin: '' }] } })
    expect((await put.json<Officers>()).daily).toEqual([{ weekday: 1, prayer: 'subuh', imam: 'A', muadzin: '' }])
    expect((await call('/api/admin/mizwala/info/officers', { method: 'PUT', cookie, body: { daily: [{ weekday: 7, prayer: 'subuh', imam: 'A', muadzin: '' }] } })).status).toBe(400)

    expect(await (await call('/api/admin/mizwala/info/friday', { method: 'POST', cookie, body: { date: '2026-12-17', khatib: 'A' } })).json()).toEqual({ error: 'Tanggal harus hari Jumat.' })
    expect((await call('/api/admin/mizwala/info/friday', { method: 'POST', cookie, body: { date: '2026-12-18', khatib: 'A', imam: 'B', muadzin: '' } })).status).toBe(200)

    const bad = await call('/api/admin/mizwala/info/officers/import', { method: 'POST', cookie, body: { kind: 'daily', csv: 'hari,sholat,imam,muadzin\nSenin,Ashar,X,Y\nSelasa,Dhuha,X,Y' } })
    expect(bad.status).toBe(422)
    expect((await bad.json<{ errors: string[] }>()).errors).toHaveLength(1)
    const good = await call('/api/admin/mizwala/info/officers/import', { method: 'POST', cookie, body: { kind: 'friday', csv: 'tanggal,khatib,imam,muadzin\n2026-12-18,K,I,M\n2026-12-25,K2,,' } })
    expect(await good.json<OfficerImport>()).toEqual({ imported: 2 })
    const all = await (await call('/api/admin/mizwala/info/officers', { cookie })).json<Officers>()
    expect(all.daily).toHaveLength(1) // the failed import changed nothing
    expect(all.friday).toEqual([{ date: '2026-12-18', khatib: 'K', imam: 'I', muadzin: 'M' }, { date: '2026-12-25', khatib: 'K2', imam: '', muadzin: '' }])
    expect((await call('/api/admin/mizwala/info/friday/2026-12-25', { method: 'DELETE', cookie })).status).toBe(200)
    expect((await call('/api/admin/mizwala/info/friday/2026-12-25', { method: 'DELETE', cookie })).status).toBe(404)
  })

  it('keeps cash books with totals, and refuses to delete a book a slide shows', async () => {
    const { cookie } = await bootstrapAdmin()
    const created = await call('/api/admin/mizwala/info/books', { method: 'POST', cookie, body: { name: 'Kas masjid', opening: 500_000 } })
    expect(created.status).toBe(201)
    const { id } = await created.json<BookSummary>()
    const line = (body: object) => call(`/api/admin/mizwala/info/books/${id}/lines`, { method: 'POST', cookie, body })
    await line({ date: '2026-12-01', kind: 'in', amount: 300_000, note: 'Infaq Jumat' })
    const last = await (await line({ date: '2026-12-05', kind: 'out', amount: 75_000, note: 'Listrik' })).json<BookSummary>()
    expect(last).toMatchObject({ opening: 500_000, income: 300_000, expense: 75_000, balance: 725_000 })
    expect(last.lines.map(l => l.note)).toEqual(['Listrik', 'Infaq Jumat'])
    expect(await (await line({ date: '2026-12-05', kind: 'out', amount: 0, note: 'x' })).json()).toEqual({ error: 'Jumlah harus angka rupiah bulat, lebih dari 0.' })
    expect((await call(`/api/admin/mizwala/info/lines/${last.lines[0].id}`, { method: 'DELETE', cookie }).then(r => r.json<BookSummary>())).balance).toBe(800_000)

    expect(await (await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'finance', durationS: 10 } })).json()).toEqual({ error: 'Pilih buku kas.' })
    expect((await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'finance', ref: 999, durationS: 10 } })).status).toBe(400)
    const slide = await call('/api/admin/mizwala/slides', { method: 'POST', cookie, body: { type: 'finance', ref: id, durationS: 10 } })
    expect(slide.status).toBe(201)
    expect((await call(`/api/admin/mizwala/info/books/${id}`, { method: 'DELETE', cookie })).status).toBe(409)
    const { slides } = await slide.json<{ slides: { id: number; ref: number }[] }>()
    expect(slides[0].ref).toBe(id)
    await call(`/api/admin/mizwala/slides/${slides[0].id}`, { method: 'DELETE', cookie })
    expect(await (await call(`/api/admin/mizwala/info/books/${id}`, { method: 'DELETE', cookie })).json<Books>()).toEqual({ books: [] })
  })

  it('keeps kajian and quotes, and sends everything to screens', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await (await call('/api/admin/mizwala/info/kajian', { method: 'POST', cookie, body: { title: 'Tafsir', date: '2026-12-20', time: '25:00' } })).json()).toEqual({ error: 'Jam tidak valid (JJ:MM).' })
    expect(await (await call('/api/admin/mizwala/info/kajian', { method: 'POST', cookie, body: { title: 'Tafsir', date: '2026-12-20', mediaId: 'a'.repeat(24) } })).json()).toEqual({ error: 'Poster harus gambar yang sudah selesai diunggah.' })
    expect((await call('/api/admin/mizwala/info/kajian', { method: 'POST', cookie, body: { title: 'Tafsir Jalalain', speaker: 'Ust. A', date: '2026-12-20', time: '18:30', place: 'Ruang utama' } })).status).toBe(201)
    await call('/api/admin/mizwala/info/quotes', { method: 'POST', cookie, body: { text: 'Sebaik-baik manusia adalah yang paling bermanfaat.', source: 'HR. Ahmad' } })
    await call('/api/admin/mizwala/info/quotes', { method: 'POST', cookie, body: { text: 'Disembunyikan', enabled: false } })
    await call('/api/admin/mizwala/info/books', { method: 'POST', cookie, body: { name: 'Kas', opening: 10_000 } })
    await call('/api/admin/mizwala/info/officers', { method: 'PUT', cookie, body: { daily: [{ weekday: 0, prayer: 'isya', imam: 'A', muadzin: 'B' }] } })

    const pair = await call('/api/tv/pair', { method: 'POST', body: {} })
    const { code } = await pair.json<{ code: string }>()
    await call('/api/admin/mizwala/screens', { method: 'POST', cookie, body: { code, name: 'TV' } })
    const snapshot = await (await call('/api/tv/snapshot', { cookie: cookieOf(pair) })).json<Snapshot>()
    expect(snapshot.info).toMatchObject({
      officers: [{ weekday: 0, prayer: 'isya', imam: 'A', muadzin: 'B' }],
      kajian: [{ title: 'Tafsir Jalalain', speaker: 'Ust. A', date: '2026-12-20', time: '18:30', place: 'Ruang utama', mediaId: null }],
      quotes: [{ text: 'Sebaik-baik manusia adalah yang paling bermanfaat.', source: 'HR. Ahmad' }],
      books: [{ name: 'Kas', balance: 10_000, lines: [] }],
      friday: [],
    })
  })
})
