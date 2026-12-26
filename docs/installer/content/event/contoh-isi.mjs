// Fills a throwaway copy of Acara with an invented community, for the screenshots of event.md:
//   bun docs/installer/content/event/contoh-isi.mjs http://localhost:5181
// The app's own `bun run seed:demo` names a real bank, real places, and phone numbers that somebody may have, so it is
// not used here. The covers are drawings, the addresses are example.com, and the phone numbers start with 0800, which
// no mobile phone has.
import { readFileSync } from 'node:fs'
import { site } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session()
await admin.admin()
if ((await admin.get('/api/acara?tab=mendatang')).length) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/auth/profile', { display_name: 'Admin Contoh' })
await admin.put('/api/admin/settings/site', { changes: { 'site.title': 'Komunitas Contoh' } })
await admin.put('/api/admin/settings/event-organizer', { changes: { 'event.organizerAbout': 'Komunitas belajar dan olahraga di Kota Contoh. Semua kegiatan terbuka untuk umum.', 'event.organizerContact': 'halo@example.com' } })
await admin.put('/api/admin/settings/event-payments', { changes: { 'event.transferInstructions': 'Bank Contoh\nNo. rekening 000-000-0000\na.n. Komunitas Contoh' } })

const day = by => new Date(Date.now() + by * 86_400_000).toISOString().slice(0, 10)
/** The first such weekday (0 is Sunday) at least `by` days from now. */
const weekday = (want, by) => { while (new Date(day(by)).getUTCDay() !== want) by++; return day(by) }
const CLASS = weekday(6, 8), RUN = weekday(0, 20)
const TICKET = { description: '', kind: 'ticket', price_type: 'paid', price: 0, min_donation: 0, quantity: null, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5, sale_starts_at: null, sale_ends_at: null, hide_before_sale: false, hide_after_sale: false,
  hide_when_sold_out: false, show_remaining: false, collapsed: false, highlighted: false, highlight_note: '', hidden: false, requires_promo: false, paused: false, release_tiers_in_order: false, tiers: [] }
const make = async (cover, input, place, tickets, settings = {}) => {
  const event = await admin.post('/api/admin/acara', { timezone: 'Asia/Jakarta', ...input }), at = `/api/admin/acara/${event.id}`, form = new FormData()
  await admin.patch(at, { location_type: 'venue', venue_name: place, venue_address: 'Jl. Contoh No. 1, Kota Contoh', settings: { ...event.settings, duitku: false, transfer: true, transfer_hold_hours: 48, ...settings } })
  form.set('file', new File([readFileSync(new URL(`contoh-sampul-${cover}.jpg`, import.meta.url))], 'sampul.jpg', { type: 'image/jpeg' }))
  await admin.post(`${at}/sampul`, form)
  const [{ id: category_id }] = await admin.get(`/api/acara/${event.id}/tiket`), made = []
  for (const ticket of tickets) made.push((await admin.post(`${at}/tiket`, { ...TICKET, category_id, ...ticket })).id)
  return { ...event, at, tickets: made }
}
const NAMES = ['Wahyu', 'Siti Aminah', 'Rahmat', 'Dewi Lestari', 'Bambang', 'Nur Aini', 'Joko', 'Ratna', 'Agus', 'Yuni', 'Hendra', 'Lestari', 'Fajar', 'Maya', 'Teguh', 'Sekar', 'Ilham', 'Citra', 'Bayu', 'Wulan', 'Arif', 'Fitri', 'Galih', 'Rina', 'Dimas', 'Laras']
let people = 0, buyers = 0
const person = () => { const n = people++, name = NAMES[n % NAMES.length]; return { name, email: `${name.toLowerCase().replace(' ', '.')}@example.com`, phone: `08000000${String(100 + n).padStart(4, '0')}` } }
/** What a buyer does on the event's page. `items`: [ticket, how many]. */
const buy = async (event, date_id, items, transfer = true) => {
  const n = ++buyers, headers = { 'CF-Connecting-IP': `10.0.${Math.floor(n / 250)}.${n % 250}` }, guest = session()
  const { code, token } = await guest.call('POST', `/api/publik/acara/${event.slug}/pesan`, { date_id, items: items.map(([t, quantity]) => ({ ticket_type_id: event.tickets[t], quantity })) }, headers)
  const at = `/api/publik/pesanan/${code}`, order = await guest.call('GET', `${at}?t=${token}`, undefined, headers), attendees = order.slots.map(person), buyer = attendees[0] ?? person()
  await guest.call('PUT', `${at}/data?t=${token}`, { ...buyer, attendees }, headers)
  if (transfer) await guest.call('POST', `${at}/bayar?t=${token}`, { method: 'transfer' }, headers)
  return { code, token, buyer, report: () => guest.call('POST', `${at}/sudah-bayar?t=${token}`, {}, headers) }
}
const paid = async (event, { code }) => admin.post(`${event.at}/pesanan/${(await admin.get(`/api/acara/${event.id}/pesanan?q=${code.slice(3)}`)).items[0].id}/lunas`)
const live = event => admin.post(`${event.at}/status`, { status: 'live' })

const bread = await make(1, { title: 'Kelas Membuat Roti untuk Pemula', category: 'Pelatihan', kind: 'single', starts_at: `${CLASS}T09:00`, ends_at: `${CLASS}T13:00`, description: 'Belajar membuat roti dari menakar tepung sampai mengeluarkannya dari oven. Tidak perlu pengalaman.\n\nBahan dan celemek kami siapkan. Peserta membawa pulang roti buatannya sendiri.' }, 'Dapur Contoh', [
  { name: 'Pendaftar awal', price: 125000, quantity: 12, highlighted: true, highlight_note: 'Hemat Rp50.000', show_remaining: true, max_per_order: 3 },
  { name: 'Reguler', price: 175000, quantity: 20 },
  { name: 'Paket alat membuat roti', kind: 'product', price: 185000, description: 'Loyang, spatula, dan celemek. Diambil di tempat.' },
])
await live(bread)
const at = bread.single_date.id, orders = []
for (const items of [[[0, 2], [2, 1]], [[0, 1]], [[0, 3]], [[0, 1], [2, 1]], [[0, 2]], [[1, 1]], [[1, 2], [2, 2]], [[1, 1]], [[1, 1]], [[1, 2]]]) orders.push(await buy(bread, at, items))
for (const order of orders.slice(0, 7)) { await order.report(); await paid(bread, order) }
await orders[7].report(); await orders[8].report()

const run = await make(2, { title: 'Lari Pagi 5K Kota Contoh', category: 'Olahraga', kind: 'single', starts_at: `${RUN}T06:00`, ends_at: `${RUN}T09:00`, description: 'Lari santai 5 km untuk pemula dan keluarga.' }, 'Lapangan Contoh', [{ name: 'Umum', price: 100000, quantity: 200 }, { name: 'Pelajar', price: 60000, quantity: 80 }])
await live(run)
for (const items of [[[0, 2]], [[1, 3]], [[0, 1]], [[0, 4]], [[1, 1]], [[0, 2]]]) await paid(run, await buy(run, run.single_date.id, items))

const read = await make(3, { title: 'Bincang Buku Mingguan', category: 'Komunitas', kind: 'recurring', description: 'Baca satu buku, lalu bahas bersama setiap Sabtu sore.' }, 'Perpustakaan Contoh', [{ name: 'Peserta', price_type: 'free', max_per_order: 2 }])
await admin.put(`${read.at}/jadwal/aturan`, { frequency: 'weekly', interval: 1, days_of_week: ['sat'], times: [{ time: '16:00', duration_minutes: 90 }], start: day(1), until: day(60), excluded_dates: [], default_capacity: 30 })
await live(read)
const dates = (await admin.get(`/api/acara/${read.id}/jadwal`)).filter(row => row.starts_at > new Date().toISOString())
for (const [i, count] of [6, 3].entries()) for (let n = 0; n < count; n++) await buy(read, dates[i].id, [[0, 1 + n % 2]], false)

/** At the door: half of the class is in. */
const [list] = await admin.get(`/api/acara/${bread.id}/checkin`)
const guests = (await admin.get(`/api/acara/${bread.id}/peserta?size=50`)).items.filter(row => row.status === 'active')
for (const guest of guests.slice(0, 7)) await admin.post(`/api/publik/checkin/${list.code}/pindai`, { code: guest.code })
console.log(JSON.stringify({ id: bread.id, slug: bread.slug, date: at, list: list.code, next: guests[8]?.code, paid: { code: orders[0].code, token: orders[0].token }, waiting: { code: orders[9].code, token: orders[9].token }, reported: orders[7].code }))
