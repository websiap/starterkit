// Fills a throwaway copy of RuangDerma with an invented foundation, for the screenshots of donations.md:
//   bun docs/installer/content/donations/contoh-isi.mjs http://localhost:5181
// The app's own `bun run seed` names real banks and places, so it is not used here. The covers and the proof of
// transfer are drawings, and the phone numbers start with 0800, which no mobile phone has.
import { readFileSync } from 'node:fs'
import { site } from '../contoh.mjs'

const session = site(process.argv[2]), admin = session()
await admin.admin()
if ((await admin.get('/api/admin/kampanye')).total) throw new Error('Sudah ada isinya. Pakai database kosong.')
await admin.put('/api/auth/profile', { display_name: 'Admin Contoh' })
await admin.put('/api/admin/settings/site', { changes: { 'site.title': 'Yayasan Contoh' } })
const { accounts } = await admin.post('/api/admin/rekening', { label: 'Bank Contoh', number: '000-000-0000', holder: 'Yayasan Contoh', active: true })
const day = by => new Date(Date.now() + by * 86_400_000).toISOString().slice(0, 10)
const file = (name, type) => { const form = new FormData(); form.set('file', new File([readFileSync(new URL(name, import.meta.url))], name, { type })); return form }

const CAMPAIGNS = [
  { title: 'Dapur Umum untuk Warga Terdampak Banjir', category: 'Bencana', target: '25000000', days: 21, featured: true, story: ['Banjir membuat ratusan warga mengungsi ke balai desa. Dapur umum kami menyiapkan makanan hangat tiga kali sehari.', 'Rp15.000 menjadi satu porsi makan untuk satu orang.'],
    form: { type: 'preset-card', config: { kind: 'preset-card', amounts: [25000, 50000, 100000, 250000].map(n => ({ n, pop: n === 100000 })), other: true, min: 10000, max: 100000000 }, texts: { title: 'Pilih nominal bantuan', alloc: 'Donasi', intro: '', info: '', button: 'Donasi sekarang' } },
    news: ['Hari ketiga: 450 porsi dibagikan', 'Relawan memasak sejak subuh dan membagikan makanan sebelum zuhur.'], gifts: [250000, 1000000, 500000, 100000, 2500000, 50000, 100000, 250000] },
  { title: 'Buku dan Seragam untuk Anak Yatim', category: 'Pendidikan', target: '12000000', days: 45, featured: true, story: ['Tahun ajaran baru sudah dekat. Bantu 40 anak yatim memiliki buku dan seragam yang layak.'],
    form: { type: 'multi', config: { kind: 'multi', items: [{ l: 'Paket buku tulis', n: 60000 }, { l: 'Seragam sekolah', n: 150000 }, { l: 'Tas dan sepatu', n: 225000 }], max: 20 }, texts: { title: 'Pilih paket dan jumlahnya', alloc: 'Sedekah', intro: '', info: '', button: 'Kirim paket' } }, gifts: [[2, 1, 0], [5, 0, 1], [0, 4, 0], [1, 1, 1], [10, 5, 2]] },
  { title: 'Sumur Bersih untuk Desa Contoh', category: 'Sosial', target: '40000000', days: 60, featured: true, story: ['Setiap kemarau warga berjalan jauh untuk mengambil air. Satu sumur bor cukup untuk 80 keluarga.'],
    form: { type: 'paket', config: { kind: 'paket', name: 'Patungan sumur', price: 500000, unit: 'paket', max: 40 }, texts: { title: 'Berapa paket?', alloc: 'Infak', intro: '', info: '', button: 'Ikut patungan' } }, gifts: [2, 1, 4, 10, 1] },
  { title: 'Zakat Penghasilan dan Zakat Maal', category: 'Zakat', target: null, days: null, featured: false, story: ['Hitung zakat Anda di halaman ini, lalu tunaikan dengan transfer.'],
    form: { type: 'zakat', config: { kind: 'zakat', gold: 1350000, grain: 6500, kinds: ['penghasilan', 'maal', 'emas'] }, texts: { title: 'Hitung zakat Anda', alloc: 'Zakat', intro: '', info: '', button: 'Tunaikan zakat' } }, gifts: ['15000000', '12000000'] },
]
const NAMES = ['Wahyu', 'Siti Aminah', 'Rahmat', 'Dewi', 'Bambang', 'Nur Aini', 'Joko', 'Ratna', 'Agus', 'Lestari']
const PRAYERS = ['Semoga lelahnya para relawan menjadi kebaikan.', '', 'Semoga cepat pulih semuanya.', 'Semoga bermanfaat.', '']
let count = 0, last
const pay = async (id, answer, more = {}) => {
  const n = count++, guest = session()
  const { donation, token } = await guest.post('/api/donasi/checkout', {
    key: crypto.randomUUID(), campaignId: id, answer, bankAccountId: accounts[0].id, referralCode: '', utm: {},
    donor: { salutation: '', name: NAMES[n % NAMES.length], whatsapp: `0800-0000-${String(100 + n).padStart(4, '0')}`, email: '', anonim: n % 4 === 3, prayer: PRAYERS[n % PRAYERS.length], answers: {}, ...more },
  })
  return { guest, token, invoice: donation.invoice, payable: donation.payable }
}
const settle = async ({ invoice }) => {
  const waiting = (await admin.get('/api/operasional/donasi?status=pending')).donations.find(row => row.invoice === invoice)
  await admin.post(`/api/operasional/donasi/${waiting.id}`, { action: 'confirm', reference: `Mutasi ${count}` })
}
const ids = []
for (const [i, spec] of CAMPAIGNS.entries()) {
  const { categories } = await admin.post('/api/admin/kategori', { name: spec.category })
  const categoryId = categories.find(row => row.name === spec.category).id
  const { campaign: { id } } = await admin.post('/api/admin/kampanye', { title: spec.title, categoryId, currency: 'IDR' })
  ids.push(id)
  const at = `/api/admin/kampanye/${id}`
  await admin.put(at, { slug: spec.title.toLowerCase().replace(/[^a-z]+/g, '-'), title: spec.title, categoryId, currency: 'IDR', target: spec.target, deadline: spec.days && day(spec.days), location: 'Kota Contoh', locationUrl: '', listed: true, featured: spec.featured, uniqueCode: i ? { mode: 'off' } : { mode: 'random', min: 1, max: 999 } })
  await admin.put(`${at}/formulir`, { ...spec.form, donor: { sapaan: false, sapaanOptions: 'Bapak, Ibu', anonim: true, anonimLabel: 'Hamba Allah', doa: true, email: false }, fields: [], formula: null })
  await admin.put(`${at}/cerita`, { html: spec.story.map(line => `<p>${line}</p>`).join('') })
  await admin.post(`${at}/sampul`, file(`contoh-sampul-${i + 1}.jpg`, 'image/jpeg'))
  if (spec.news) await admin.post(`${at}/kabar`, { title: spec.news[0], body: `<p>${spec.news[1]}</p>`, shownAt: day(-1) })
  await admin.post(at, { action: 'submit' })
  await admin.post(at, { action: 'publish' })
  for (const gift of spec.gifts) await settle(await pay(id, spec.form.type === 'multi' ? { t: 'multi', qtys: gift } : spec.form.type === 'paket' ? { t: 'paket', qty: gift } : spec.form.type === 'zakat' ? { t: 'zakat', kind: 'penghasilan', income: gift, debt: '0', grams: 0, harvest: 0, irrigation: 5 } : { t: 'preset', preset: null, custom: String(gift) }))
}
/** Still waiting: two without a word, one that says it was transferred, and one with the drawing of a proof. */
await pay(ids[1], { t: 'multi', qtys: [1, 0, 1] }, { name: 'Yuni' })
await pay(ids[2], { t: 'paket', qty: 1 }, { name: 'Hendra' })
const told = await pay(ids[0], { t: 'preset', preset: 50000, custom: '' }, { name: 'Lestari' })
await told.guest.post('/api/donasi/invoice/tukar', { token: told.token })
await told.guest.post(`/api/donasi/invoice/${told.invoice}/lapor`, { note: 'Sudah transfer tadi pagi.' })
const shown = await pay(ids[0], { t: 'preset', preset: 100000, custom: '' }, { name: 'Rahmat', anonim: false })
await shown.guest.post('/api/donasi/invoice/tukar', { token: shown.token })
const proof = file('contoh-bukti.png', 'image/png')
proof.set('note', 'Sudah transfer, mohon dicek.')
await shown.guest.post(`/api/donasi/invoice/${shown.invoice}/bukti`, proof)
last = await pay(ids[0], { t: 'preset', preset: 100000, custom: '' }, { name: 'Dewi' })
console.log(JSON.stringify({ campaigns: ids, proof: shown, invoice: last.invoice, token: last.token }, (key, value) => key === 'guest' ? undefined : value))
