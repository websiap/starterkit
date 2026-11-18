// Demo data for the event plugin (usecase/event): a Yogyakarta learning community with eight events in every state
// and about ninety orders. Goes through the app's own API, so stock, timelines, and counts stay consistent.
//
//   SEED_USER=admin SEED_PASSWORD=... bun run seed:demo [http://localhost:5173]
//
// For local development only: buyers are spread over fake CF-Connecting-IP addresses to stay under the public rate
// limits. Safe to run again: an event that already has orders is skipped, and a half-made one (no orders) from an
// interrupted run is deleted and made again. All orders are created now; past events get their dates moved back after.
const B = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '')
const USER = process.env.SEED_USER
const PASSWORD = process.env.SEED_PASSWORD
if (!USER || !PASSWORD) { console.error('Set SEED_USER and SEED_PASSWORD (an admin account).'); process.exit(1) }
let admin = ''
let ipSeq = 1

async function call<T = any>(path: string, method = 'GET', body?: unknown, cookie = admin, ip?: string): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: B }
  if (cookie) headers.Cookie = cookie
  if (ip) headers['CF-Connecting-IP'] = ip
  const r = await fetch(B + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  if (path === '/api/auth/login') admin = r.headers.get('set-cookie')!.split(';')[0]!
  const text = await r.text()
  let data: any = text
  try { data = JSON.parse(text) } catch { /* text */ }
  return { status: r.status, data }
}
async function ok<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const { status, data } = await call<T>(path, method, body)
  if (status >= 300) throw new Error(`${method} ${path} → ${status} ${JSON.stringify(data)}`)
  return data
}

const login = await call('/api/auth/login', 'POST', { username: USER, password: PASSWORD }, '')
if (login.status !== 200 || !admin) throw new Error(`Login gagal: ${JSON.stringify(login.data)}`)

// ---- Organizer settings and saved venues ----
await ok('/api/admin/settings/event-organizer', 'PUT', { changes: {
  'event.organizerAbout': 'Ruang Tumbuh adalah komunitas belajar di Yogyakarta yang sejak 2019 rutin mengadakan kelas keterampilan, kajian, dan temu komunitas. Semua kegiatan terbuka untuk umum, dengan harga yang terjangkau untuk pelajar dan pelaku UMKM.',
  'event.organizerContact': 'WhatsApp 0812-2777-4410 · halo@ruangtumbuh.id',
} })
await ok('/api/admin/settings/event-payments', 'PUT', { changes: {
  'event.transferInstructions': 'Bank Syariah Indonesia (BSI)\nNo. rekening 7182 0093 41\na.n. Yayasan Ruang Tumbuh Nusantara\n\nKirim bukti transfer ke WhatsApp 0812-2777-4410.',
} })

const VENUES = {
  hub: { name: 'Kolektif Hub Coworking', address: 'Jl. Kaliurang Km 5,6 No. 12, Caturtunggal, Depok, Sleman, DIY 55281', maps_url: 'https://maps.google.com/?q=Jl.+Kaliurang+Km+5,6+Sleman' },
  kotabaru: { name: 'Gedung Serbaguna Kotabaru', address: 'Jl. Suroto No. 7, Kotabaru, Gondokusuman, Yogyakarta 55224', maps_url: 'https://maps.google.com/?q=Jl.+Suroto+No.+7+Kotabaru+Yogyakarta' },
  masjid: { name: 'Aula Masjid Al-Ikhlas Lt. 2', address: 'Jl. Parangtritis No. 88, Mantrijeron, Yogyakarta 55143', maps_url: 'https://maps.google.com/?q=Jl.+Parangtritis+No.+88+Yogyakarta' },
  alkid: { name: 'Alun-Alun Kidul Yogyakarta', address: 'Patehan, Kraton, Yogyakarta 55133', maps_url: 'https://maps.google.com/?q=Alun-Alun+Kidul+Yogyakarta' },
}
const saved = new Set((await ok<{ name: string }[]>('/api/lokasi')).map((v) => v.name))
for (const venue of Object.values(VENUES)) if (!saved.has(venue.name)) await ok('/api/admin/lokasi', 'POST', venue)
const TITLES = ['Workshop Foto Produk dengan Smartphone untuk UMKM', 'Kajian Ahad Pagi: Fikih Muamalah Sehari-hari', 'Kelas Public Speaking: Berani Bicara (Batch 7)',
  'Fun Run Ruang Tumbuh 5K 2027', 'Webinar: Mengatur Keuangan Keluarga Muda', 'Meetup Developer Jogja #12: AI di Produk Lokal', 'Bazar UMKM Kuliner Akhir Tahun', 'Pelatihan Excel untuk Admin Kantor']
/** Titles this script already finished (the event has orders, or it is the draft bazaar, which never gets any). */
const done = new Set<string>()
for (const tab of ['mendatang', 'berakhir', 'arsip']) for (const e of await ok<{ id: number; title: string }[]>(`/api/acara?tab=${tab}`)) {
  if (!TITLES.includes(e.title)) continue
  const detail = await ok<{ orders: number; status: string }>(`/api/acara/${e.id}`)
  if (detail.orders > 0 || e.title === 'Bazar UMKM Kuliner Akhir Tahun') done.add(e.title)
  else await ok(`/api/admin/acara/${e.id}`, 'DELETE')
}

// ---- Helpers ----
const TICKET = { description: '', kind: 'ticket', price_type: 'paid', price: 0, min_donation: 0, quantity: null, quantity_scope: 'per_date', min_per_order: 1, max_per_order: 5,
  sale_starts_at: null, sale_ends_at: null, hide_before_sale: false, hide_after_sale: false, hide_when_sold_out: false, show_remaining: false, collapsed: false,
  highlighted: false, highlight_note: '', hidden: false, requires_promo: false, paused: false, release_tiers_in_order: false, tiers: [] }

type Ev = { id: number; slug: string; settings: Record<string, unknown>; single_date: { id: number } | null }
async function createEvent(input: Record<string, unknown>, place: { venue?: keyof typeof VENUES; online?: { url: string; note: string } }, settings: Record<string, unknown> = {}) {
  const event = await ok<Ev>('/api/admin/acara', 'POST', { timezone: 'Asia/Jakarta', category: '', description: '', ...input })
  const venue = place.venue ? VENUES[place.venue] : null
  await ok(`/api/admin/acara/${event.id}`, 'PATCH', {
    ...(venue ? { location_type: 'venue', venue_name: venue.name, venue_address: venue.address, maps_url: venue.maps_url } : {}),
    ...(place.online ? { location_type: 'online', online_url: place.online.url, online_note: place.online.note } : {}),
    settings: { ...event.settings, ...settings },
  })
  return event
}
async function categories(eventId: number) { return ok<{ id: number; name: string }[]>(`/api/acara/${eventId}/tiket`) }
async function addCategory(eventId: number, name: string, description = '') {
  await ok(`/api/admin/acara/${eventId}/kategori`, 'POST', { name, description, hidden: false })
  return (await categories(eventId)).find((c) => c.name === name)!
}
async function addTicket(eventId: number, categoryId: number, ticket: Record<string, unknown>) {
  return ok<{ id: number; name: string; tiers: { id: number }[] }>(`/api/admin/acara/${eventId}/tiket`, 'POST', { ...TICKET, category_id: categoryId, ...ticket })
}
const publish = (id: number) => ok(`/api/admin/acara/${id}/status`, 'POST', { status: 'live' })

const FIRST = ['Budi', 'Siti', 'Andi', 'Dewi', 'Rizky', 'Putri', 'Agus', 'Rina', 'Fajar', 'Nurul', 'Hendra', 'Ayu', 'Dimas', 'Lestari', 'Yusuf', 'Indah', 'Bayu', 'Wulan', 'Arif', 'Fitri',
  'Galih', 'Maya', 'Teguh', 'Sekar', 'Ilham', 'Rahma', 'Wahyu', 'Citra', 'Eko', 'Anisa', 'Reza', 'Laras', 'Hafiz', 'Novi', 'Kurniawan', 'Dian', 'Satria', 'Zahra', 'Prasetyo', 'Melati']
const LAST = ['Santoso', 'Rahmawati', 'Wijaya', 'Lestari', 'Pratama', 'Handayani', 'Saputra', 'Kusuma', 'Nugroho', 'Hidayat', 'Setiawan', 'Purnomo', 'Ramadhan', 'Anggraini', 'Firmansyah',
  'Utami', 'Hakim', 'Permatasari', 'Susanto', 'Maharani']
let personSeq = 0
function person() {
  const i = personSeq++
  const first = FIRST[(i * 7) % FIRST.length]!
  const last = LAST[(i * 11) % LAST.length]!
  const domain = ['gmail.com', 'gmail.com', 'yahoo.co.id', 'gmail.com', 'outlook.com'][i % 5]
  const phone = `08${['12', '13', '21', '57', '78', '56', '95'][i % 7]}${String(10_000_000 + ((i * 7_919_311) % 89_999_999)).slice(0, 8)}`
  return { name: `${first} ${last}`, email: `${first}.${last}${i % 3 === 0 ? i + 7 : ''}@${domain}`.toLowerCase(), phone }
}
const COMPANIONS = ['Ahmad Fauzi', 'Sri Wahyuni', 'Muhammad Iqbal', 'Ratna Sari', 'Joko Susilo', 'Nadia Putri', 'Bagus Prakoso', 'Intan Permata', 'Rudi Hartono', 'Yuliana']

type Item = { ticket_type_id: number; quantity: number; tier_id?: number; amount?: number }
type Placed = { code: string; token: string; buyer: ReturnType<typeof person> }

/** A buyer goes through checkout. `pay`: 'transfer', 'free' (no step 3), or 'leave' (reserve, then leave). */
async function buy(slug: string, dateId: number, items: Item[], pay: 'transfer' | 'free' | 'leave' | 'stop-at-payment' = 'transfer'): Promise<Placed> {
  const ip = `10.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250}.7`
  const reserved = await call<{ code: string; token: string; error?: string }>(`/api/publik/acara/${slug}/pesan`, 'POST', { date_id: dateId, items }, '', ip)
  if (reserved.status !== 201) throw new Error(`reserve ${slug}: ${JSON.stringify(reserved.data)}`)
  const { code, token } = reserved.data
  const buyer = person()
  if (pay === 'leave') { await call(`/api/publik/pesanan/${code}/batal?t=${token}`, 'POST', undefined, '', ip); return { code, token, buyer } }
  const order = await call<{ slots: unknown[] }>(`/api/publik/pesanan/${code}?t=${token}`, 'GET', undefined, '', ip)
  const slots = order.data.slots.length
  const attendees = Array.from({ length: slots }, (_, i) => i === 0 ? { name: buyer.name, email: buyer.email, phone: buyer.phone } : { name: COMPANIONS[(personSeq + i) % COMPANIONS.length]!, email: '', phone: '' })
  const details = await call(`/api/publik/pesanan/${code}/data?t=${token}`, 'PUT', { ...buyer, attendees }, '', ip)
  if (details.status !== 200) throw new Error(`details ${code}: ${JSON.stringify(details.data)}`)
  if (pay === 'transfer') {
    const paid = await call(`/api/publik/pesanan/${code}/bayar?t=${token}`, 'POST', { method: 'transfer' }, '', ip)
    if (paid.status !== 200) throw new Error(`pay ${code}: ${JSON.stringify(paid.data)}`)
  }
  return { code, token, buyer }
}
const reported = (o: Placed) => call(`/api/publik/pesanan/${o.code}/sudah-bayar?t=${o.token}`, 'POST', undefined, '')
async function orderId(eventId: number, code: string) { return (await ok<{ items: { id: number }[] }>(`/api/acara/${eventId}/pesanan?q=${code.slice(3)}`)).items[0]!.id }
const markPaid = async (eventId: number, o: Placed) => ok(`/api/admin/acara/${eventId}/pesanan/${await orderId(eventId, o.code)}/lunas`, 'POST')
const note = async (eventId: number, o: Placed, notes: string) => ok(`/api/admin/acara/${eventId}/pesanan/${await orderId(eventId, o.code)}`, 'PATCH', { notes })
const manual = (eventId: number, body: Record<string, unknown>) => ok<{ id: number; code: string }>(`/api/admin/acara/${eventId}/pesanan`, 'POST', { email: '', phone: '', ...body })

// Each finished event used some buyers already: carry on after them so names do not repeat.
personSeq = 17 * done.size

const transferOn = { duitku: false, transfer: true, transfer_hold_hours: 48 }

// ---- 1. Workshop (single, paid, transfer) ----
if (!done.has('Workshop Foto Produk dengan Smartphone untuk UMKM')) {
  const event = await createEvent({
    title: 'Workshop Foto Produk dengan Smartphone untuk UMKM', category: 'Workshop', kind: 'single', starts_at: '2026-12-06T09:00', ends_at: '2026-12-06T15:00',
    description: 'Belajar memotret produk jualan hanya dengan ponsel: mengatur cahaya alami, menyusun komposisi, memakai latar sederhana, sampai menyunting foto agar siap diunggah ke marketplace.\n\nPeserta membawa ponsel dan 2–3 produk sendiri. Mentor: Dimas Arya (fotografer produk, 8 tahun).\n\nTermasuk modul PDF, sertifikat, dan rehat kopi.',
  }, { venue: 'hub' }, transferOn)
  const [cat] = await categories(event.id)
  const early = await addTicket(event.id, cat!.id, { name: 'Early Bird', price: 125_000, quantity: 10, highlighted: true, highlight_note: 'Hemat Rp50.000', show_remaining: true, max_per_order: 2 })
  const regular = await addTicket(event.id, cat!.id, { name: 'Reguler', price: 175_000, quantity: 25 })
  const extra = await addCategory(event.id, 'Tambahan', 'Opsional, dipesan bersama tiket.')
  const lunch = await addTicket(event.id, extra.id, { name: 'Makan siang (nasi box)', kind: 'product', price: 35_000, max_per_order: 5 })
  await publish(event.id)
  const d = event.single_date!.id
  const orders: Placed[] = []
  for (const items of [
    [{ ticket_type_id: early.id, quantity: 1 }], [{ ticket_type_id: early.id, quantity: 2 }, { ticket_type_id: lunch.id, quantity: 2 }], [{ ticket_type_id: early.id, quantity: 1 }, { ticket_type_id: lunch.id, quantity: 1 }],
    [{ ticket_type_id: early.id, quantity: 2 }], [{ ticket_type_id: early.id, quantity: 1 }], [{ ticket_type_id: regular.id, quantity: 1 }, { ticket_type_id: lunch.id, quantity: 1 }],
    [{ ticket_type_id: regular.id, quantity: 2 }], [{ ticket_type_id: regular.id, quantity: 1 }], [{ ticket_type_id: regular.id, quantity: 3 }, { ticket_type_id: lunch.id, quantity: 3 }],
    [{ ticket_type_id: regular.id, quantity: 1 }], [{ ticket_type_id: regular.id, quantity: 1 }, { ticket_type_id: lunch.id, quantity: 1 }], [{ ticket_type_id: regular.id, quantity: 2 }],
  ]) orders.push(await buy(event.slug, d, items))
  for (const o of orders.slice(0, 8)) { await reported(o); await markPaid(event.id, o) }
  await reported(orders[8]!); await reported(orders[9]!)
  await note(event.id, orders[1]!, 'Minta kuitansi atas nama CV Batik Sekar Jagad.')
  await note(event.id, orders[8]!, 'Rombongan dari Koperasi Wanita Sleman. Sudah konfirmasi via WA, transfer menyusul sore ini.')
  // Cancelled by the organizer with a full refund (couldn't attend), and a partial refund for an unused lunch.
  await ok(`/api/admin/acara/${event.id}/pesanan/${await orderId(event.id, orders[3]!.code)}/batal`, 'POST', { refund: true })
  await ok(`/api/admin/acara/${event.id}/pesanan/${await orderId(event.id, orders[2]!.code)}/refund`, 'POST', { amount: 35_000 })
  await manual(event.id, { date_id: d, items: [{ ticket_type_id: regular.id, quantity: 1 }], name: 'Sumarni (Warung Bu Marni)', phone: '081328774102', payment: 'cash' })
  await manual(event.id, { date_id: d, items: [{ ticket_type_id: regular.id, quantity: 2 }], name: 'Dinas Koperasi & UKM Sleman', email: 'dinkop@slemankab.go.id', payment: 'unpaid' })
  await manual(event.id, { date_id: d, items: [{ ticket_type_id: regular.id, quantity: 1 }], name: 'Rahmat Hidayat (media partner)', email: 'rahmat@jogjaupdate.id', payment: 'free' })
  await buy(event.slug, d, [{ ticket_type_id: regular.id, quantity: 1 }], 'leave')
  await buy(event.slug, d, [{ ticket_type_id: regular.id, quantity: 2 }], 'stop-at-payment')
  console.log('1 workshop', event.id)
}

// ---- 2. Weekly study circle (recurring, free + infaq) ----
if (!done.has('Kajian Ahad Pagi: Fikih Muamalah Sehari-hari')) {
  const event = await createEvent({
    title: 'Kajian Ahad Pagi: Fikih Muamalah Sehari-hari', category: 'Kajian', kind: 'recurring',
    description: 'Kajian rutin setiap Ahad pagi membahas fikih jual beli, utang piutang, dan akad-akad yang kita temui sehari-hari, bersama Ustadz Hanif Mubarok, Lc.\n\nTerbuka untuk umum, laki-laki dan perempuan (tempat terpisah). Daftar agar panitia bisa menyiapkan tempat dan konsumsi.',
  }, { venue: 'masjid' })
  await ok(`/api/admin/acara/${event.id}/jadwal/aturan`, 'PUT', { frequency: 'weekly', interval: 1, days_of_week: ['sun'], times: [{ time: '06:30', duration_minutes: 120 }],
    start: '2026-11-22', until: '2027-02-28', excluded_dates: ['2026-12-28'], default_capacity: 150 })
  const [cat] = await categories(event.id)
  const free = await addTicket(event.id, cat!.id, { name: 'Peserta umum', price_type: 'free', max_per_order: 4 })
  const infaq = await addTicket(event.id, cat!.id, { name: 'Infaq konsumsi kajian', kind: 'product', price_type: 'donation', min_donation: 10_000, max_per_order: 1, description: 'Seikhlasnya, untuk konsumsi dan operasional kajian.' })
  await ok(`/api/admin/acara/${event.id}`, 'PATCH', { settings: { ...event.settings, ...transferOn } })
  await publish(event.id)
  const dates = (await ok<{ id: number; starts_at: string }[]>(`/api/acara/${event.id}/jadwal`)).filter((x) => x.starts_at > new Date().toISOString())
  for (const [n, date] of dates.slice(0, 3).entries()) {
    for (let i = 0; i < [9, 6, 3][n]!; i++) await buy(event.slug, date.id, [{ ticket_type_id: free.id, quantity: 1 + (i % 3 === 0 ? 1 : 0) }], 'free')
  }
  const giver = await buy(event.slug, dates[0]!.id, [{ ticket_type_id: free.id, quantity: 1 }, { ticket_type_id: infaq.id, quantity: 1, amount: 50_000 }])
  await markPaid(event.id, giver)
  const giver2 = await buy(event.slug, dates[1]!.id, [{ ticket_type_id: free.id, quantity: 2 }, { ticket_type_id: infaq.id, quantity: 1, amount: 100_000 }])
  await reported(giver2)
  console.log('2 kajian', event.id)
}

// ---- 3. Public speaking class (single, tiered) ----
if (!done.has('Kelas Public Speaking: Berani Bicara (Batch 7)')) {
  const event = await createEvent({
    title: 'Kelas Public Speaking: Berani Bicara (Batch 7)', category: 'Pelatihan', kind: 'single', starts_at: '2026-12-13T08:30', ends_at: '2026-12-13T16:00',
    description: 'Kelas satu hari untuk mengatasi gugup, menyusun materi yang runtut, dan tampil percaya diri di depan umum. Banyak latihan, kelompok kecil maksimal 30 orang, dengan umpan balik langsung dari trainer.\n\nTrainer: Laras Kinanti, M.I.Kom. Termasuk makan siang, modul, dan sertifikat.',
  }, { venue: 'kotabaru' }, transferOn)
  const [cat] = await categories(event.id)
  const ticket = await addTicket(event.id, cat!.id, { name: 'Tiket kelas', price_type: 'tiered', quantity: 30, release_tiers_in_order: true, show_remaining: true, max_per_order: 3,
    tiers: [{ name: 'Early bird', price: 250_000, quantity: 8, hidden: false }, { name: 'Reguler', price: 350_000, quantity: 22, hidden: false }] })
  await publish(event.id)
  const d = event.single_date!.id
  const [earlyTier, regularTier] = ticket.tiers
  const orders: Placed[] = []
  for (const q of [2, 1, 3, 1, 1]) orders.push(await buy(event.slug, d, [{ ticket_type_id: ticket.id, tier_id: earlyTier!.id, quantity: q }]))
  for (const q of [1, 2, 1]) orders.push(await buy(event.slug, d, [{ ticket_type_id: ticket.id, tier_id: regularTier!.id, quantity: q }]))
  for (const o of orders.slice(0, 6)) await markPaid(event.id, o)
  await reported(orders[6]!)
  await ok(`/api/admin/acara/${event.id}/pesanan/${await orderId(event.id, orders[4]!.code)}/batal`, 'POST', { refund: true })
  console.log('3 public speaking', event.id)
}

// ---- 4. Fun run (single, large, products) ----
if (!done.has('Fun Run Ruang Tumbuh 5K 2027')) {
  const event = await createEvent({
    title: 'Fun Run Ruang Tumbuh 5K 2027', category: 'Olahraga', kind: 'single', starts_at: '2027-01-17T05:30', ends_at: '2027-01-17T09:00',
    description: 'Lari santai 5 km mengelilingi kawasan Kraton, start dan finis di Alun-Alun Kidul. Cocok untuk pemula dan keluarga.\n\nRace pack: kaos, nomor dada, medali finisher, air mineral, dan snack. Pengambilan race pack 15–16 Januari di Kolektif Hub.',
  }, { venue: 'alkid' }, transferOn)
  const [cat] = await categories(event.id)
  const umum = await addTicket(event.id, cat!.id, { name: 'Kategori 5K Umum', price: 150_000, quantity: 300, highlighted: true, highlight_note: 'Terlaris' })
  const pelajar = await addTicket(event.id, cat!.id, { name: 'Kategori 5K Pelajar/Mahasiswa', price: 100_000, quantity: 100, description: 'Tunjukkan kartu pelajar atau KTM saat pengambilan race pack.' })
  const merch = await addCategory(event.id, 'Merchandise')
  const kaos = await addTicket(event.id, merch.id, { name: 'Kaos tambahan', kind: 'product', price: 85_000, max_per_order: 4 })
  const topi = await addTicket(event.id, merch.id, { name: 'Topi lari', kind: 'product', price: 60_000, max_per_order: 4 })
  await publish(event.id)
  const d = event.single_date!.id
  const orders: Placed[] = []
  const baskets: Item[][] = [
    [{ ticket_type_id: umum.id, quantity: 1 }], [{ ticket_type_id: umum.id, quantity: 2 }, { ticket_type_id: kaos.id, quantity: 1 }], [{ ticket_type_id: pelajar.id, quantity: 1 }],
    [{ ticket_type_id: umum.id, quantity: 4 }, { ticket_type_id: topi.id, quantity: 2 }], [{ ticket_type_id: pelajar.id, quantity: 3 }], [{ ticket_type_id: umum.id, quantity: 1 }, { ticket_type_id: kaos.id, quantity: 2 }],
    [{ ticket_type_id: umum.id, quantity: 2 }], [{ ticket_type_id: pelajar.id, quantity: 2 }], [{ ticket_type_id: umum.id, quantity: 1 }, { ticket_type_id: topi.id, quantity: 1 }],
    [{ ticket_type_id: umum.id, quantity: 3 }], [{ ticket_type_id: umum.id, quantity: 1 }], [{ ticket_type_id: pelajar.id, quantity: 1 }],
  ]
  for (const items of baskets) orders.push(await buy(event.slug, d, items))
  for (const o of orders.slice(0, 9)) await markPaid(event.id, o)
  await reported(orders[9]!)
  await manual(event.id, { date_id: d, items: [{ ticket_type_id: umum.id, quantity: 10 }], name: 'Komunitas Jogja Runners', email: 'jogjarunners@gmail.com', phone: '085643120987', payment: 'transfer' })
  await manual(event.id, { date_id: d, items: [{ ticket_type_id: umum.id, quantity: 5 }], name: 'Sponsor: Apotek Sehat Sentosa', payment: 'free' })
  // A runner swaps to the student category.
  const attendees = await ok<{ items: { id: number; ticket_type_id: number }[] }>(`/api/acara/${event.id}/peserta?tiket=${umum.id}&size=50`)
  await ok(`/api/admin/acara/${event.id}/peserta/${attendees.items.at(-1)!.id}/tiket`, 'POST', { ticket_type_id: pelajar.id })
  console.log('4 fun run', event.id)
}

// ---- 5. Online webinar (single, free + donation) ----
if (!done.has('Webinar: Mengatur Keuangan Keluarga Muda')) {
  const event = await createEvent({
    title: 'Webinar: Mengatur Keuangan Keluarga Muda', category: 'Seminar', kind: 'single', starts_at: '2026-11-28T19:30', ends_at: '2026-11-28T21:00',
    description: 'Webinar santai tentang anggaran rumah tangga, dana darurat, dan menghindari pinjol, bersama perencana keuangan Anisa Rahma, CFP.\n\nTautan Zoom muncul di halaman pesanan setelah mendaftar.',
  }, { online: { url: 'https://us02web.zoom.us/j/84512093377?pwd=demo', note: 'Meeting ID 845 1209 3377 · Passcode: tumbuh. Ruang dibuka 19.15 WIB.' } }, transferOn)
  const [cat] = await categories(event.id)
  const free = await addTicket(event.id, cat!.id, { name: 'Peserta webinar', price_type: 'free', quantity: 300, max_per_order: 1 })
  const donate = await addTicket(event.id, cat!.id, { name: 'Dukung kegiatan (donasi)', kind: 'product', price_type: 'donation', min_donation: 20_000, max_per_order: 1 })
  await publish(event.id)
  const d = event.single_date!.id
  for (let i = 0; i < 16; i++) await buy(event.slug, d, [{ ticket_type_id: free.id, quantity: 1 }], 'free')
  const donor = await buy(event.slug, d, [{ ticket_type_id: free.id, quantity: 1 }, { ticket_type_id: donate.id, quantity: 1, amount: 75_000 }])
  await markPaid(event.id, donor)
  console.log('5 webinar', event.id)
}

// ---- 6. Past meetup (ended): orders placed, then the date moved into the past ----
if (!done.has('Meetup Developer Jogja #12: AI di Produk Lokal')) {
  const event = await createEvent({
    title: 'Meetup Developer Jogja #12: AI di Produk Lokal', category: 'Komunitas', kind: 'single', starts_at: '2026-12-20T13:00', ends_at: '2026-12-20T17:00',
    description: 'Tiga pembicara dari startup Jogja berbagi cara mereka memakai AI di produk sehari-hari, dilanjutkan diskusi dan networking.',
  }, { venue: 'hub' })
  const [cat] = await categories(event.id)
  const free = await addTicket(event.id, cat!.id, { name: 'Tiket gratis', price_type: 'free', quantity: 60, max_per_order: 2 })
  await publish(event.id)
  for (let i = 0; i < 14; i++) await buy(event.slug, event.single_date!.id, [{ ticket_type_id: free.id, quantity: 1 + (i % 4 === 0 ? 1 : 0) }], 'free')
  await ok(`/api/admin/acara/${event.id}`, 'PATCH', { starts_at: '2026-10-25T13:00', ends_at: '2026-10-25T17:00' })
  console.log('6 meetup (ended)', event.id)
}

// ---- 7. Draft bazaar ----
if (!done.has('Bazar UMKM Kuliner Akhir Tahun')) {
  const event = await createEvent({
    title: 'Bazar UMKM Kuliner Akhir Tahun', category: 'Pameran', kind: 'single', starts_at: '2026-12-27T10:00', ends_at: '2026-12-27T21:00',
    description: 'Lebih dari 40 tenant kuliner rumahan, panggung musik akustik, dan lomba mewarnai anak. Draf: daftar tenant masih disusun.',
  }, { venue: 'kotabaru' })
  const [cat] = await categories(event.id)
  await addTicket(event.id, cat!.id, { name: 'Tiket masuk', price: 10_000, quantity: 1000, max_per_order: 10 })
  await addTicket(event.id, cat!.id, { name: 'Tiket masuk anak (di bawah 12 tahun)', price_type: 'free', max_per_order: 5 })
  console.log('7 bazar (draft)', event.id)
}

// ---- 8. Archived training ----
if (!done.has('Pelatihan Excel untuk Admin Kantor')) {
  const event = await createEvent({
    title: 'Pelatihan Excel untuk Admin Kantor', category: 'Pelatihan', kind: 'single', starts_at: '2026-12-21T09:00', ends_at: '2026-12-21T15:00',
    description: 'Rumus, tabel pivot, dan dashboard sederhana untuk pekerjaan administrasi.',
  }, { venue: 'hub' }, transferOn)
  const [cat] = await categories(event.id)
  const t = await addTicket(event.id, cat!.id, { name: 'Tiket pelatihan', price: 200_000, quantity: 20 })
  await publish(event.id)
  for (const q of [1, 2, 1, 1]) await markPaid(event.id, await buy(event.slug, event.single_date!.id, [{ ticket_type_id: t.id, quantity: q }]))
  await ok(`/api/admin/acara/${event.id}`, 'PATCH', { starts_at: '2026-09-20T09:00', ends_at: '2026-09-20T15:00' })
  await ok(`/api/admin/acara/${event.id}/status`, 'POST', { status: 'archived' })
  console.log('8 excel (archived)', event.id)
}

console.log('selesai')

export {}
