// Fills a throwaway copy of the app with an invented mosque, for the screenshots of mizwala.md:
//   bun docs/installer/content/mizwala/contoh-isi.mjs http://localhost:5186
// Every name and number is invented; contoh-gambar.jpg is a drawing. The place is only for the calculation of the
// prayer times, which the app does itself.
import { readFileSync } from 'node:fs'
import { site } from '../contoh.mjs'

const admin = site(process.argv[2])()
await admin.admin()
if ((await admin.get('/api/admin/mizwala/slides')).slides.length) throw new Error('Masjid ini sudah berisi.')
const api = '/api/admin/mizwala'
/** The mosque's date `days` from today (WIB). */
const day = days => new Date(Date.now() + (7 * 60 + days * 1440) * 60_000).toISOString().slice(0, 10)
const weekday = date => new Date(`${date}T00:00:00Z`).getUTCDay()
const next = wanted => { for (let i = 1; ; i++) if (weekday(day(i)) === wanted) return day(i) }

await admin.put('/api/admin/settings/site', { changes: { 'site.title': 'Masjid Contoh', 'mizwala.address': 'Jalan Contoh No. 1' } })

const imams = ['Ust. Hasbi', 'Ust. Zainal', 'Ust. Rafi'], muadzins = ['Fikri', 'Pak Wardi', 'Ilham']
await admin.put(`${api}/info/officers`, { daily: Array.from({ length: 7 }, (_, d) => ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'].map((prayer, i) => ({ weekday: d, prayer, imam: imams[(d + i) % 3], muadzin: muadzins[(d + i) % 3] }))).flat() })
await admin.post(`${api}/info/friday`, { date: next(5), khatib: 'Ust. Zainal', imam: 'Ust. Hasbi', muadzin: 'Fikri' })

const kajian = [['Fikih sehari-hari', 'Ust. Rafi', next(0), '18:30'], ['Belajar tahsin untuk dewasa', 'Ust. Hasbi', next(2), '19:30'], ['Kajian ibu-ibu', 'Ustzh. Salma', next(4), '09:00']]
for (const [title, speaker, date, time] of kajian) await admin.post(`${api}/info/kajian`, { title, speaker, date, time, place: 'Ruang utama', mediaId: null })

await admin.post(`${api}/info/books`, { name: 'Kas masjid', opening: 8_500_000 })
const { books: [book] } = await admin.get(`${api}/info/books`)
const lines = [[-6, 'in', 2_350_000, 'Infaq Jumat'], [-5, 'out', 640_000, 'Listrik dan air'], [-3, 'in', 500_000, 'Infaq hamba Allah'], [-2, 'out', 375_000, 'Perlengkapan kebersihan'], [-1, 'in', 2_715_000, 'Infaq Jumat']]
for (const [ago, kind, amount, note] of lines) await admin.post(`${api}/info/books/${book.id}/lines`, { date: day(ago), kind, amount, note })

const file = readFileSync(new URL('contoh-gambar.jpg', import.meta.url))
const { id } = await admin.post(`${api}/media`, { name: 'Selamat datang.jpg', mime: 'image/jpeg', size: file.length })
const form = new FormData()
form.set('part', '1'); form.set('file', new File([file], 'part'))
const part = await admin.post(`${api}/media/${id}/parts`, form)
await admin.post(`${api}/media/${id}/complete`, { parts: [part] })

const slide = more => admin.post(`${api}/slides`, { title: '', body: '', url: '', durationS: 12, ...more })
await slide({ type: 'kajian', title: 'Jadwal kajian' })
await slide({ type: 'image', mediaId: id, title: 'Selamat datang di Masjid Contoh' })
await slide({ type: 'finance', ref: book.id, title: 'Kas masjid' })
await slide({ type: 'text', title: 'Kerja bakti', body: 'Ahad pagi pukul 07.00. Mari bersihkan masjid bersama. Sapu dan ember sudah disiapkan.' })

await admin.post(`${api}/ticker`, { label: 'Imam', text: '{imam}' })
await admin.post(`${api}/ticker`, { label: 'Saldo kas', text: '{kas}' })
await admin.post(`${api}/ticker`, { label: 'Info', text: 'Mohon matikan nada dering selama di dalam masjid.' })
console.log('Selesai.')
