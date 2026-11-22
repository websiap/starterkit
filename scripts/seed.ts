// `bun run seed`: fills a running Worker (local or deployed) with realistic sample data, only through the app's own
// HTTP API, so every rule (settlement, unique codes, CS assignment, snapshots) holds for the sample as for real data.
// Run it and answer the questions, or give every answer as an option (`bun run seed -- --help`) to run without
// questions (CI, scripts).
//
// What it makes: the standard dev accounts (AGENTS.project.md), a handful of donor accounts, bank accounts,
// categories, 15 campaigns that use all eight form variants and every lifecycle state, a backdated paid/waiting
// history (through the paste import, the only door that accepts past dates), and recent live checkouts that stay
// pending, get reported, get proof, are confirmed or are reversed. Re-running is safe: it stops when the first
// campaign already exists. To start over locally, stop the server and delete `.wrangler/state`.
//
// The sample accounts get a password you choose: use a real secret on anything that is not your machine.
import { deflateSync } from 'node:zlib'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { parseArgs } from 'node:util'
import { fieldKey, DEFAULT_DONOR, DEFAULT_TEXTS, FORM_DEFAULTS, type FormConfig, type FormDonor, type FormField, type FormTexts, type FormType } from '../src/features/donations/form-meta'

// Set once, from the answers, before the first request.
let BASE = ''
let PASSWORD = ''
const LOCAL_PASSWORD = 'Initial-password-123!'

// ---------------------------------------------------------------------------------------------------------------
// HTTP

type Reply = { status: number; json: any; cookie: string; text: string }
let ipCounter = 10

async function api(path: string, opts: { method?: string; body?: unknown; form?: FormData; cookie?: string; ua?: string; ip?: string } = {}): Promise<Reply> {
  const headers: Record<string, string> = {
    Origin: BASE,
    'CF-Connecting-IP': opts.ip ?? `100.64.${(ipCounter >> 8) & 255}.${ipCounter++ & 255}`,
    'User-Agent': opts.ua ?? DESKTOP_UA,
  }
  if (opts.cookie) headers.Cookie = opts.cookie
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(BASE + path, {
    method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
    headers,
    body: opts.form ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    redirect: 'manual',
  })
  const text = await response.text()
  let json: any = null
  try { json = JSON.parse(text) } catch { /* not JSON */ }
  const session = response.headers.getSetCookie().map(line => line.split(';')[0]!).filter(pair => !pair.endsWith('='))
  return { status: response.status, json, text, cookie: session.join('; ') }
}

/** An API call that must succeed: a failure stops the seed with what the server said. */
async function must(label: string, call: Promise<Reply>): Promise<any> {
  const reply = await call
  if (reply.status >= 300) throw new Error(`${label}: HTTP ${reply.status} ${reply.text.slice(0, 300)}`)
  return reply.json
}

const DESKTOP_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

// ---------------------------------------------------------------------------------------------------------------
// Deterministic randomness (the same sample every run) and small helpers

let state = 20261122
function random(): number {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const int = (min: number, max: number) => Math.floor(random() * (max - min + 1)) + min
const chance = (p: number) => random() < p
const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!
const weighted = <T,>(items: readonly T[], weights: readonly number[]): T => {
  let roll = random() * weights.reduce((a, b) => a + b, 0)
  for (let i = 0; i < items.length; i++) { roll -= weights[i]!; if (roll < 0) return items[i]! }
  return items[items.length - 1]!
}

const DAY = 86_400_000
const dateOnly = (at: number) => new Date(at).toISOString().slice(0, 10)
const pad = (n: number) => String(n).padStart(2, '0')
/** `2026-11-01 08:12` in the organization's zone (UTC+7), the import's date format. */
const importStamp = (at: number) => {
  const d = new Date(at + 7 * 3_600_000)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`
}

// ---------------------------------------------------------------------------------------------------------------
// People

const MALE = ['Ahmad', 'Budi', 'Cahyo', 'Dimas', 'Eko', 'Fajar', 'Gunawan', 'Hendra', 'Irfan', 'Joko', 'Kurniawan', 'Lukman', 'Muhammad', 'Nugroho', 'Oky', 'Prasetyo', 'Qodir', 'Rizky', 'Slamet', 'Taufik', 'Umar', 'Vino', 'Wahyu', 'Yusuf', 'Zainal', 'Bagus', 'Agus', 'Dedi', 'Hasan', 'Ilham']
const FEMALE = ['Aisyah', 'Bunga', 'Citra', 'Dewi', 'Endang', 'Fitri', 'Gita', 'Hana', 'Indah', 'Jihan', 'Kartika', 'Lestari', 'Maya', 'Nur', 'Putri', 'Rina', 'Sari', 'Tika', 'Umi', 'Vina', 'Wulan', 'Yuni', 'Zahra', 'Ayu', 'Dian', 'Intan', 'Laila', 'Mega', 'Nabila', 'Salsa']
const LAST = ['Santoso', 'Wijaya', 'Rahman', 'Hidayat', 'Saputra', 'Lestari', 'Pratama', 'Kusuma', 'Nugraha', 'Wibowo', 'Setiawan', 'Maulana', 'Hakim', 'Ramadhan', 'Yulianto', 'Purnomo', 'Firmansyah', 'Anggraini', 'Utami', 'Susanti', 'Permana', 'Fauzi', 'Siregar', 'Nasution', 'Lubis', 'Harahap', 'Hutapea', 'Siahaan', 'Suryani', 'Mahendra']
const PREFIXES = ['0811', '0812', '0813', '0821', '0822', '0852', '0857', '0878', '0881', '0895', '0896', '0877']
const PRAYERS = [
  'Semoga lekas sembuh dan diberi kekuatan. Aamiin.',
  'Semoga menjadi amal jariyah bagi semua yang terlibat. Aamiin.',
  'Barakallah untuk para pengurus. Semoga amanah.',
  'Semoga Allah lipat gandakan rezeki kita semua.',
  'Titip doa untuk keluarga di rumah. Semoga sehat selalu.',
  'Semoga bermanfaat dan berkah.',
  'Untuk almarhum ayah kami, semoga lapang kuburnya.',
  'Bismillah, semoga dimudahkan segala urusannya.',
  'Sedikit dari kami, semoga bisa meringankan beban.',
  'Aamiin ya Rabbal alamin.',
  'Semoga Allah menjaga adik-adik di sana. Kuat ya.',
  'Mohon doanya juga untuk usaha kami yang baru dirintis.',
]
const EMAIL_HOSTS = ['gmail.com', 'yahoo.co.id', 'outlook.com', 'proton.me']

type Donor = { name: string; whatsapp: string; email: string }
const usedNumbers = new Set<string>()
function makeDonor(): Donor {
  const female = chance(0.5)
  const name = `${pick(female ? FEMALE : MALE)} ${pick(LAST)}`
  let whatsapp = ''
  do { whatsapp = pick(PREFIXES) + String(int(1_000_000, 99_999_999)) } while (usedNumbers.has(whatsapp) || whatsapp.length < 11 || whatsapp.length > 13)
  usedNumbers.add(whatsapp)
  const email = chance(0.35) ? `${name.toLowerCase().replace(/[^a-z]+/g, '.')}${int(1, 99)}@${pick(EMAIL_HOSTS)}` : ''
  return { name, whatsapp, email }
}

// The people with accounts. The first three are the standard dev logins in AGENTS.project.md.
const ADMIN = { name: 'Admin Donasi', whatsapp: '6281100000001' }
const STAFF = [
  { name: 'Siti Rahmawati', whatsapp: '6281200000002', canMarkPaid: true },
  { name: 'Dimas Prasetyo', whatsapp: '6281200000004', canMarkPaid: false },
]
const MEMBERS = [
  { name: 'Andi Wijaya', whatsapp: '6281200000003' },
  { name: 'Rina Marlina', whatsapp: '6281200000005' },
  { name: 'Bambang Hartono', whatsapp: '6281200000006' },
  { name: 'Nurul Hidayah', whatsapp: '6281200000007' },
]

// ---------------------------------------------------------------------------------------------------------------
// Images: a plain gradient PNG, built with zlib, so the campaigns have covers without any asset file

const CRC = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0 }
  return table
})()
const crc32 = (bytes: Uint8Array) => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** A `width`×`height` PNG: a diagonal gradient between two colours with a soft light circle. */
function png(from: [number, number, number], to: [number, number, number], width = 800, height = 420): Uint8Array {
  const raw = new Uint8Array((width * 3 + 1) * height)
  const cx = width * 0.78, cy = height * 0.3, radius = height * 0.32
  for (let y = 0; y < height; y++) {
    raw[y * (width * 3 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const t = (x / width + y / height) / 2
      const glow = Math.max(0, 1 - Math.hypot(x - cx, y - cy) / radius) * 0.28
      for (let c = 0; c < 3; c++) {
        const value = from[c]! + (to[c]! - from[c]!) * t
        raw[y * (width * 3 + 1) + 1 + x * 3 + c] = Math.min(255, Math.round(value + (255 - value) * glow))
      }
    }
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width); view.setUint32(4, height); header[8] = 8; header[9] = 2
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array())]
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let offset = 0
  for (const part of parts) { out.set(part, offset); offset += part.length }
  return out
}

const hex = (value: string): [number, number, number] => [parseInt(value.slice(1, 3), 16), parseInt(value.slice(3, 5), 16), parseInt(value.slice(5, 7), 16)]
const imageForm = (bytes: Uint8Array, name: string, note?: string) => {
  const form = new FormData()
  form.set('file', new Blob([bytes as BlobPart], { type: 'image/png' }), name)
  if (note) form.set('note', note)
  return form
}

// ---------------------------------------------------------------------------------------------------------------
// Campaigns

type FormSpec = { type: FormType; config: FormConfig; donor?: Partial<FormDonor>; fields?: FormField[]; texts?: Partial<FormTexts> }
type History = { count: number; daysBack: number; amount: () => number; waiting: number }
type Spec = {
  slug: string
  title: string
  category: string
  currency: 'IDR' | 'MYR'
  target: string | null
  /** Days from today; negative for a deadline already past. */
  deadlineDays: number | null
  location: string
  form: FormSpec
  status: 'draft' | 'review' | 'published' | 'archived'
  listed?: boolean
  uniqueCode?: boolean
  paragraphs: string[]
  bullets?: string[]
  updates?: { title: string; body: string; daysAgo: number }[]
  colors: [string, string]
  cs?: string[]
  history?: History
  /** Live checkouts to make (needs the campaign open). */
  live?: number
}

const preset = (amounts: number[], popular: number, extra: Partial<Extract<FormConfig, { kind: 'preset-card' }>> = {}): FormConfig =>
  ({ kind: 'preset-card', amounts: amounts.map((n, i) => ({ n, pop: i === popular })), other: true, min: 10_000, max: 100_000_000, ...extra })

const money = (spread: [number, number][]) => () => { const [lo, hi] = pick(spread); return Math.round(int(lo, hi) / 5000) * 5000 }
const fixed = (values: number[], weights: number[]) => () => weighted(values, weights)

const SPECS: Spec[] = [
  {
    slug: 'bantu-operasi-jantung-adik-rafa', title: 'Bantu Operasi Jantung Adik Rafa', category: 'Kesehatan', currency: 'IDR',
    target: '150000000', deadlineDays: 45, location: 'Semarang, Jawa Tengah', status: 'published', uniqueCode: true, colors: ['#be123c', '#fb7185'],
    cs: ['Siti Rahmawati', 'Dimas Prasetyo'],
    form: { type: 'preset-card', config: preset([25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000], 2), donor: { email: true }, texts: { title: 'Pilih nominal bantuan', alloc: 'Donasi', button: 'Bantu Rafa sekarang' } },
    paragraphs: [
      'Rafa baru berusia 4 tahun, tetapi sejak lahir ia hidup dengan kebocoran pada dinding jantungnya. Napasnya mudah tersengal, dan badannya lebih kecil dari anak seusianya.',
      'Dokter menyarankan operasi di rumah sakit rujukan di Semarang dalam waktu dekat. Ayah Rafa bekerja sebagai buruh bangunan dengan penghasilan tidak tetap, sementara biaya operasi dan perawatan pascabedah jauh di luar jangkauan keluarga.',
    ],
    bullets: ['Biaya operasi dan rawat inap anak', 'Obat dan kontrol selama 6 bulan pascaoperasi', 'Transportasi dan akomodasi keluarga selama perawatan'],
    updates: [
      { title: 'Rafa sudah dijadwalkan operasi', body: 'Alhamdulillah, rumah sakit menetapkan jadwal operasi Rafa bulan depan. Terima kasih untuk semua yang sudah membantu.', daysAgo: 12 },
      { title: 'Hasil pemeriksaan lanjutan', body: 'Pemeriksaan ekokardiografi terbaru menunjukkan kondisi Rafa stabil. Tim dokter meminta Rafa tetap dijaga dari kelelahan.', daysAgo: 4 },
    ],
    history: { count: 96, daysBack: 58, amount: fixed([25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000], [14, 24, 28, 18, 9, 4]), waiting: 0.12 },
    live: 14,
  },
  {
    slug: 'banjir-demak-dapur-umum-pengungsi', title: 'Banjir Demak: Dapur Umum untuk Pengungsi', category: 'Bencana Alam', currency: 'IDR',
    target: '200000000', deadlineDays: 10, location: 'Demak, Jawa Tengah', status: 'published', uniqueCode: true, colors: ['#0369a1', '#38bdf8'],
    cs: ['Siti Rahmawati'],
    form: { type: 'bebas', config: { kind: 'bebas', min: 10_000, max: 100_000_000, suggest: 100_000 }, texts: { title: 'Tulis nominal bantuan', alloc: 'Sedekah', button: 'Kirim bantuan' } },
    paragraphs: [
      'Hujan deras tiga hari terakhir membuat tanggul sungai di beberapa kecamatan di Demak jebol. Ribuan warga mengungsi ke balai desa dan masjid, banyak di antaranya anak-anak dan lansia.',
      'Dapur umum kami menyiapkan makanan hangat tiga kali sehari. Setiap Rp15.000 bisa menjadi satu porsi makan untuk satu pengungsi.',
    ],
    bullets: ['Makanan siap santap tiga kali sehari', 'Air bersih dan perlengkapan bayi', 'Selimut, tikar dan obat-obatan dasar'],
    updates: [
      { title: 'Hari ke-3: 1.200 porsi tersalurkan', body: 'Dapur umum di dua titik mulai berjalan. Relawan memasak sejak subuh dan membagikan makanan sebelum zuhur.', daysAgo: 3 },
      { title: 'Kebutuhan mendesak: selimut dan popok', body: 'Air mulai surut, tetapi cuaca dingin. Kami membutuhkan selimut dan popok bayi untuk posko Kecamatan Sayung.', daysAgo: 1 },
    ],
    history: { count: 120, daysBack: 9, amount: money([[10_000, 50_000], [50_000, 150_000], [100_000, 500_000], [500_000, 2_000_000]]), waiting: 0.1 },
    live: 18,
  },
  {
    slug: 'beasiswa-santri-penghafal-quran', title: 'Beasiswa Santri Penghafal Qur’an 2026', category: 'Pendidikan', currency: 'IDR',
    target: '80000000', deadlineDays: null, location: 'Yogyakarta', status: 'published', colors: ['#047857', '#34d399'],
    cs: ['Dimas Prasetyo'],
    form: {
      type: 'preset-list',
      config: { kind: 'preset-list', other: true, min: 10_000, max: 50_000_000, amounts: [
        { n: 50_000, l: 'Buku dan alat tulis satu santri', pop: false }, { n: 150_000, l: 'Uang saku satu bulan', pop: true },
        { n: 350_000, l: 'Biaya asrama satu bulan', pop: false }, { n: 1_200_000, l: 'Beasiswa satu santri satu semester', pop: false }] },
      donor: { login: true }, texts: { title: 'Pilih bentuk beasiswa', alloc: 'Infak', button: 'Dukung santri' },
    },
    paragraphs: [
      'Pesantren Tahfidz di pinggiran Yogyakarta membina 62 santri dari keluarga kurang mampu. Mereka belajar menghafal Al-Qur’an sambil bersekolah formal, tanpa dipungut biaya.',
      'Program beasiswa ini menutup kebutuhan dasar santri: asrama, makan, buku dan uang saku, sehingga mereka bisa fokus belajar. Formulir ini meminta Anda masuk dengan akun supaya laporan beasiswa bisa dikirim ke nomor Anda.',
    ],
    updates: [{ title: 'Wisuda hafalan 30 juz', body: 'Tiga santri putra menyelesaikan hafalan 30 juz bulan ini. Terima kasih atas dukungan para donatur.', daysAgo: 20 }],
    history: { count: 64, daysBack: 85, amount: fixed([50_000, 150_000, 350_000, 1_200_000], [20, 40, 22, 6]), waiting: 0.1 },
    live: 8,
  },
  {
    slug: 'qurban-berbagi-1448-h', title: 'Qurban Berbagi 1448 H', category: 'Keagamaan', currency: 'IDR',
    target: null, deadlineDays: 190, location: 'Wonosobo dan sekitarnya', status: 'published', colors: ['#92400e', '#fbbf24'],
    cs: ['Siti Rahmawati', 'Dimas Prasetyo'],
    form: { type: 'qurban', config: { kind: 'qurban', animals: [{ l: 'Kambing', share: '1', n: 2_900_000 }, { l: 'Domba', share: '1', n: 2_600_000 }, { l: 'Sapi', share: '1/7', n: 3_300_000 }] }, texts: { title: 'Pilih hewan qurban', alloc: 'Qurban', button: 'Tunaikan qurban' } },
    paragraphs: [
      'Daging qurban Anda kami salurkan ke desa-desa di lereng Dieng yang jarang menerima daging sepanjang tahun. Setiap hewan dipotong sesuai syariat dan didokumentasikan.',
      'Tulis nama pequrban dengan benar; nama inilah yang kami bacakan saat penyembelihan.',
    ],
    history: { count: 26, daysBack: 40, amount: fixed([2_900_000, 2_600_000, 3_300_000, 5_800_000, 6_600_000], [30, 20, 28, 8, 8]), waiting: 0.1 },
    live: 8,
  },
  {
    slug: 'zakat-maal-dan-penghasilan', title: 'Zakat Maal dan Penghasilan', category: 'Keagamaan', currency: 'IDR',
    target: null, deadlineDays: null, location: 'Nasional', status: 'published', colors: ['#4338ca', '#818cf8'],
    cs: ['Siti Rahmawati'],
    form: { type: 'zakat', config: { kind: 'zakat', gold: 1_350_000, grain: 6_500, kinds: ['penghasilan', 'maal', 'perdagangan', 'emas', 'pertanian'] }, donor: { email: true }, texts: { title: 'Hitung zakat Anda', alloc: 'Zakat', button: 'Tunaikan zakat' } },
    paragraphs: [
      'Hitung dan tunaikan zakat Anda di sini. Kalkulator mengikuti nisab emas dan hasil bumi yang berlaku, dan hasilnya langsung menjadi nominal donasi.',
      'Zakat disalurkan kepada delapan golongan penerima melalui program pemberdayaan dan bantuan pangan kami.',
    ],
    history: { count: 38, daysBack: 70, amount: money([[250_000, 1_000_000], [1_000_000, 5_000_000], [5_000_000, 20_000_000]]), waiting: 0.08 },
    live: 7,
  },
  {
    slug: 'zakat-fitrah-keluarga-dhuafa', title: 'Zakat Fitrah untuk Keluarga Dhuafa', category: 'Keagamaan', currency: 'IDR',
    target: '60000000', deadlineDays: 120, location: 'Boyolali, Jawa Tengah', status: 'published', colors: ['#7e22ce', '#c084fc'],
    cs: ['Dimas Prasetyo'],
    form: { type: 'fitrah', config: { kind: 'fitrah', price: 45_000, max: 20 }, texts: { title: 'Zakat fitrah per jiwa', alloc: 'Zakat', button: 'Tunaikan fitrah' } },
    paragraphs: ['Zakat fitrah dikumpulkan lebih awal supaya bisa diserahkan kepada keluarga dhuafa sebelum Idulfitri. Satu jiwa Rp45.000, setara dengan beras sekitar 2,5 kg.'],
    history: { count: 20, daysBack: 30, amount: fixed([45_000, 90_000, 135_000, 180_000, 270_000], [10, 30, 25, 20, 15]), waiting: 0.1 },
    live: 5,
  },
  {
    slug: 'sumur-wakaf-desa-kekeringan-ntt', title: 'Sumur Wakaf untuk Desa Kekeringan di NTT', category: 'Sosial & Kemanusiaan', currency: 'IDR',
    target: '120000000', deadlineDays: 60, location: 'Timor Tengah Selatan, NTT', status: 'published', uniqueCode: true, colors: ['#0e7490', '#67e8f9'],
    cs: ['Siti Rahmawati', 'Dimas Prasetyo'],
    form: { type: 'paket', config: { kind: 'paket', name: 'Patungan sumur bor', price: 500_000, unit: 'paket', max: 40 }, donor: { email: true }, texts: { title: 'Berapa paket patungan?', alloc: 'Infak', button: 'Wakafkan air' } },
    paragraphs: [
      'Warga tiga dusun di Timor Tengah Selatan harus berjalan 4 kilometer setiap hari untuk mengambil air. Saat kemarau panjang, sumber air mengering sama sekali.',
      'Satu sumur bor dengan pompa tenaga surya dapat melayani sekitar 150 keluarga. Satu paket patungan Rp500.000.',
    ],
    updates: [{ title: 'Survei titik sumur selesai', body: 'Tim geolog menetapkan dua titik pengeboran dengan potensi air tanah terbaik. Pengeboran dimulai begitu dana terkumpul 60%.', daysAgo: 9 }],
    history: { count: 52, daysBack: 50, amount: fixed([500_000, 1_000_000, 1_500_000, 2_500_000, 5_000_000], [40, 28, 12, 12, 8]), waiting: 0.1 },
    live: 9,
  },
  {
    slug: 'paket-sembako-keluarga-dhuafa', title: 'Paket Sembako Keluarga Dhuafa', category: 'Sosial & Kemanusiaan', currency: 'IDR',
    target: null, deadlineDays: null, location: 'Bekasi dan Bogor', status: 'published', colors: ['#c2410c', '#fdba74'],
    cs: ['Dimas Prasetyo'],
    form: {
      type: 'multi', config: { kind: 'multi', max: 20, items: [{ l: 'Paket sembako (beras 5 kg, minyak, gula)', n: 150_000 }, { l: 'Paket protein (telur dan ikan kaleng)', n: 90_000 }, { l: 'Susu dan makanan bayi', n: 120_000 }] },
      fields: [{ label: 'Titik penyaluran', type: 'pilihan', req: true, options: ['Bekasi', 'Bogor', 'Mana saja yang paling butuh'] }, { label: 'Catatan untuk tim', type: 'teks', req: false, options: [] }],
      texts: { title: 'Pilih paket dan jumlahnya', alloc: 'Sedekah', button: 'Kirim paket' },
    },
    paragraphs: ['Setiap bulan kami menyalurkan paket pangan kepada keluarga dhuafa yang terdata oleh pengurus RW. Pilih satu atau beberapa jenis paket dan tentukan jumlahnya.'],
    history: { count: 60, daysBack: 75, amount: fixed([90_000, 120_000, 150_000, 240_000, 300_000, 450_000], [15, 12, 25, 18, 20, 10]), waiting: 0.1 },
    live: 8,
  },
  {
    slug: 'wakaf-alquran-untuk-pesantren-pelosok', title: 'Wakaf Al-Qur’an untuk Pesantren Pelosok', category: 'Pendidikan', currency: 'IDR',
    target: '45000000', deadlineDays: 75, location: 'Lombok Utara, NTB', status: 'published', colors: ['#115e59', '#5eead4'],
    cs: ['Siti Rahmawati'],
    form: { type: 'paket', config: { kind: 'paket', name: 'Wakaf satu mushaf', price: 125_000, unit: 'porsi', max: 100 }, texts: { title: 'Berapa mushaf yang diwakafkan?', alloc: 'Infak', button: 'Wakafkan' } },
    paragraphs: ['Banyak pesantren di pelosok Lombok Utara belajar dengan mushaf yang lembaran-lembarannya sudah lepas. Satu mushaf Rp125.000 sampai ke tangan santri beserta cap wakaf.'],
    history: { count: 30, daysBack: 40, amount: fixed([125_000, 250_000, 375_000, 625_000, 1_250_000], [25, 30, 15, 20, 10]), waiting: 0.1 },
    live: 5,
  },
  {
    slug: 'gaza-emergency-relief', title: 'Gaza Emergency Relief (MYR)', category: 'Sosial & Kemanusiaan', currency: 'MYR',
    target: '50000.00', deadlineDays: 30, location: 'Kuala Lumpur, Malaysia', status: 'published', colors: ['#1e293b', '#94a3b8'],
    cs: ['Siti Rahmawati'],
    form: { type: 'preset-card', config: preset([2_000, 5_000, 10_000, 25_000, 50_000], 1, { min: 1_000, max: 5_000_000 }), donor: { email: true }, texts: { title: 'Pilih jumlah (MYR)', alloc: 'Donasi', button: 'Donate now' } },
    paragraphs: ['Donasi dalam ringgit untuk donatur di Malaysia. Dana disalurkan melalui mitra lapangan untuk makanan, air bersih dan layanan medis darurat. Pembayaran hanya lewat transfer manual.'],
    history: { count: 22, daysBack: 25, amount: fixed([20, 50, 100, 250, 500], [18, 34, 28, 14, 6]), waiting: 0.1 },
    live: 4,
  },
  {
    slug: 'infak-jumat-berkah', title: 'Infak Jumat Berkah', category: 'Keagamaan', currency: 'IDR',
    target: null, deadlineDays: null, location: 'Masjid Al-Hikmah, Depok', status: 'published', colors: ['#166534', '#86efac'],
    cs: ['Dimas Prasetyo'],
    form: { type: 'preset-card', config: preset([5_000, 10_000, 20_000, 50_000], 1, { min: 1_000 }), donor: { anonim: true }, texts: { title: 'Infak hari ini', alloc: 'Infak', button: 'Berinfak' } },
    paragraphs: ['Setiap Jumat kami membagikan nasi kotak untuk jemaah dan warga sekitar masjid. Infak kecil Anda yang rutin membuat program ini bisa berjalan lebih dari dua tahun.'],
    history: { count: 140, daysBack: 28, amount: fixed([5_000, 10_000, 20_000, 50_000, 75_000, 100_000], [20, 34, 26, 12, 5, 3]), waiting: 0.06 },
    live: 6,
  },
  {
    slug: 'paket-sembako-ramadan-1447', title: 'Paket Sembako Ramadan 1447 H', category: 'Sosial & Kemanusiaan', currency: 'IDR',
    target: '75000000', deadlineDays: -230, location: 'Jakarta Timur', status: 'published', colors: ['#a16207', '#fde047'],
    cs: ['Siti Rahmawati'],
    form: { type: 'preset-list', config: { kind: 'preset-list', other: true, min: 10_000, max: 50_000_000, amounts: [{ n: 150_000, l: 'Satu paket sembako', pop: true }, { n: 450_000, l: 'Tiga paket sembako', pop: false }, { n: 1_500_000, l: 'Sepuluh paket sembako', pop: false }] } },
    paragraphs: ['Program ini sudah berakhir. Terima kasih kepada seluruh donatur: 500 paket sembako sudah sampai kepada keluarga penerima menjelang Idulfitri.'],
    updates: [{ title: 'Laporan akhir: 500 paket tersalurkan', body: 'Seluruh paket dibagikan dalam tiga hari menjelang Idulfitri bersama pengurus RW setempat.', daysAgo: 215 }],
    history: { count: 70, daysBack: 300, amount: fixed([150_000, 450_000, 1_500_000, 300_000, 750_000], [50, 20, 6, 16, 8]), waiting: 0.08 },
  },
  {
    slug: 'santunan-anak-yatim-muharram', title: 'Santunan Anak Yatim Bulan Muharram', category: 'Sosial & Kemanusiaan', currency: 'IDR',
    target: '30000000', deadlineDays: null, location: 'Cirebon, Jawa Barat', status: 'archived', colors: ['#9f1239', '#fda4af'],
    cs: ['Dimas Prasetyo'],
    form: { type: 'preset-card', config: preset([50_000, 100_000, 250_000, 500_000], 1) },
    paragraphs: ['Santunan untuk 120 anak yatim sudah diserahkan dan program ini ditutup. Terima kasih. Program serupa akan dibuka lagi tahun depan, insyaallah.'],
    updates: [{ title: 'Santunan sudah diserahkan', body: 'Sebanyak 120 anak yatim menerima santunan tunai dan perlengkapan sekolah.', daysAgo: 90 }],
    history: { count: 48, daysBack: 150, amount: fixed([50_000, 100_000, 250_000, 500_000], [20, 38, 28, 14]), waiting: 0.08 },
  },
  {
    slug: 'bantuan-alat-sekolah-anak-yatim', title: 'Bantuan Alat Sekolah untuk Anak Yatim', category: 'Pendidikan', currency: 'IDR',
    target: '25000000', deadlineDays: 50, location: 'Sleman, DI Yogyakarta', status: 'review', colors: ['#1d4ed8', '#93c5fd'],
    form: { type: 'preset-card', config: preset([50_000, 100_000, 200_000, 500_000], 1) },
    paragraphs: ['Draf kampanye menunggu persetujuan administrator: tas, seragam dan alat tulis untuk 80 anak yatim menjelang tahun ajaran baru.'],
  },
  {
    slug: 'renovasi-musala-al-ikhlas', title: 'Renovasi Musala Al-Ikhlas', category: 'Keagamaan', currency: 'IDR',
    target: '90000000', deadlineDays: 120, location: 'Tangerang Selatan', status: 'draft', listed: false, colors: ['#334155', '#cbd5e1'],
    form: { type: 'bebas', config: { kind: 'bebas', min: 10_000, max: 100_000_000, suggest: 100_000 } },
    paragraphs: ['Draf: atap musala bocor dan lantainya retak. Rencana anggaran masih disusun bersama pengurus.'],
  },
]

// ---------------------------------------------------------------------------------------------------------------
// Donation answers per form variant (the box's payload)

type Answer = Record<string, unknown>
function answerFor(form: FormSpec): Answer {
  const config = form.config
  switch (config.kind) {
    case 'preset-card': case 'preset-list': {
      if (config.other && chance(0.18)) {
        const min = config.min ?? 1_000
        const value = Math.max(min, Math.round(int(config.amounts[0]!.n, config.amounts.at(-1)!.n) / 5_000) * 5_000)
        return { t: 'preset', preset: null, custom: String(config.min !== null && value < config.min ? config.min : value) }
      }
      const amounts = config.amounts.map(a => a.n)
      return { t: 'preset', preset: weighted(amounts, amounts.map((_, i) => (config.amounts[i]!.pop ? 4 : 2))), custom: '' }
    }
    case 'bebas': return { t: 'bebas', amount: String(Math.round(int(config.suggest ?? 50_000, (config.suggest ?? 50_000) * 3) / 5_000) * 5_000) }
    case 'paket': return { t: 'paket', qty: weighted([1, 2, 3, 5, 10], [38, 28, 16, 12, 6]) }
    case 'multi': {
      const qtys: number[] = config.items.map(() => (chance(0.55) ? int(1, 3) : 0))
      if (!qtys.some(q => q > 0)) qtys[int(0, qtys.length - 1)] = 1
      return { t: 'multi', qtys }
    }
    case 'qurban': {
      const animal = int(0, config.animals.length - 1)
      const qty = weighted([1, 2], [80, 20])
      return { t: 'qurban', animal, qty, names: Array.from({ length: qty }, () => `${pick(chance(0.5) ? MALE : FEMALE)} bin ${pick(MALE)}`) }
    }
    case 'zakat': {
      const kind = weighted(['penghasilan', 'maal', 'emas'] as const, [60, 25, 15])
      if (kind === 'emas') return { t: 'zakat', kind, income: '0', debt: '0', grams: int(90, 220), harvest: 0, irrigation: 10 }
      return { t: 'zakat', kind, income: String(kind === 'maal' ? int(150, 600) * 1_000_000 : int(12, 45) * 1_000_000), debt: '0', grams: 0, harvest: 0, irrigation: 10 }
    }
    case 'fitrah': {
      const qty = weighted([1, 2, 3, 4, 5, 6], [12, 22, 24, 22, 12, 8])
      return { t: 'fitrah', qty, names: Array.from({ length: qty }, () => `${pick(chance(0.5) ? MALE : FEMALE)} ${pick(LAST)}`) }
    }
  }
}

/** A myr campaign's amounts are written in ringgit in a typed amount, and in sen in the form's config. */
const myrAnswer = (answer: Answer): Answer => answer

// ---------------------------------------------------------------------------------------------------------------
// The run

const log = (message: string) => console.log(message)

function html(spec: Spec): string {
  const paragraphs = spec.paragraphs.map(p => `<p>${p}</p>`).join('')
  const bullets = spec.bullets ? `<h3>Dana akan dipakai untuk</h3><ul>${spec.bullets.map(b => `<li>${b}</li>`).join('')}</ul>` : ''
  return `${paragraphs}${bullets}<p><strong>Terima kasih</strong> atas setiap bantuan dan doa Anda.</p>`
}

type Options = {
  url: string
  adminNumber: string
  adminPassword: string
  setupCode: string | undefined
  accountPassword: string
  /** Multiplies the history and live counts: 0.25 small, 1 standard, 3 large. */
  scale: number
  live: boolean
}

/** True when it seeded, false when the data was already there. */
async function main(options: Options): Promise<boolean> {
  BASE = options.url
  PASSWORD = options.accountPassword
  const scaled = (count: number, least: number) => Math.max(least, Math.round(count * options.scale))

  // 1. The administrator: a database without accounts makes the first admin; otherwise sign in.
  const me = await api('/api/auth/me')
  let admin = me.json?.setup === true
    ? await api('/api/auth/register', { method: 'POST', body: { username: options.adminNumber, password: options.adminPassword, setupCode: options.setupCode } })
    : await api('/api/auth/login', { method: 'POST', body: { username: options.adminNumber, password: options.adminPassword } })
  if (admin.status !== 200) throw new Error(`${me.json?.setup === true ? 'Membuat akun admin' : 'Login sebagai admin'} gagal (${admin.status}): ${admin.json?.error ?? admin.text.slice(0, 200)}`)
  const adminCookie = admin.cookie
  const existing = await must('daftar kampanye', api('/api/admin/kampanye', { cookie: adminCookie }))
  const rows: any[] = existing.campaigns ?? existing.rows ?? existing.items ?? []
  if (rows.some(row => row.slug === SPECS[0]!.slug)) { log('Sudah ada data contoh di server ini; tidak ada yang diubah.'); return false }
  log(`✓ ${me.json?.setup === true ? 'akun admin dibuat dan login' : 'login'} sebagai ${options.adminNumber}`)

  // 2. Accounts. Signup is closed by default: open it for the run and close it again at the end.
  const setSignup = (open: boolean) => must('pengaturan pendaftaran', api('/api/admin/settings/donations-accounts', { method: 'PUT', cookie: adminCookie, body: { changes: { 'donations.signupOpen': open, 'donations.csWhatsapp': '0812-0000-0100' } } }))
  await setSignup(true)
  const cookies = new Map<string, string>()
  try {
    for (const person of [...STAFF, ...MEMBERS]) {
      const reply = await api('/api/akun/daftar', { method: 'POST', body: { name: person.name, whatsapp: person.whatsapp, password: PASSWORD, email: `${person.name.toLowerCase().replace(/[^a-z]+/g, '.')}@contoh.id`, consent: true } })
      if (reply.status !== 200) throw new Error(`daftar ${person.name}: ${reply.status} ${reply.text.slice(0, 200)}`)
      cookies.set(person.name, reply.cookie)
    }
  } finally { await setSignup(false) }
  const members = await must('daftar anggota', api('/api/admin/anggota?perPage=100', { cookie: adminCookie }))
  const memberRows: any[] = members.members ?? members.rows ?? members.items ?? []
  const userIdOf = (whatsapp: string): number => {
    const row = memberRows.find(m => m.whatsapp === whatsapp)
    if (!row?.userId) throw new Error(`akun ${whatsapp} tidak ditemukan di daftar anggota`)
    return row.userId
  }
  for (const staff of STAFF) await must(`CS ${staff.name}`, api(`/api/admin/anggota/${userIdOf(staff.whatsapp)}`, { method: 'PUT', cookie: adminCookie, body: { cs: true, canMarkPaid: staff.canMarkPaid } }))
  log(`✓ ${STAFF.length} CS dan ${MEMBERS.length} anggota`)
  const csIds = new Map(STAFF.map(s => [s.name, userIdOf(s.whatsapp)]))

  // 3. Bank accounts and categories
  const banks: number[] = []
  for (const bank of [
    { label: 'BCA', number: '8830123456', holder: 'Yayasan Peduli Berbagi' },
    { label: 'Bank Syariah Indonesia', number: '7141234567', holder: 'Yayasan Peduli Berbagi' },
    { label: 'Bank Mandiri', number: '1370012345678', holder: 'Yayasan Peduli Berbagi' },
  ]) {
    const reply = await must(`rekening ${bank.label}`, api('/api/admin/rekening', { method: 'POST', cookie: adminCookie, body: { ...bank, active: true } }))
    banks.push(...(reply.accounts as any[]).map(a => a.id).filter((id: number) => !banks.includes(id)))
  }
  let categories: any[] = []
  for (const name of ['Kesehatan', 'Pendidikan', 'Bencana Alam', 'Keagamaan', 'Sosial & Kemanusiaan']) {
    categories = (await must(`kategori ${name}`, api('/api/admin/kategori', { method: 'POST', cookie: adminCookie, body: { name } }))).categories
  }
  const categoryId = (name: string) => categories.find(c => c.name === name)?.id as number
  log(`✓ ${banks.length} rekening dan ${categories.length} kategori`)

  // 4. Campaigns
  const today = Date.now()
  const created = new Map<string, number>()
  for (const spec of SPECS) {
    const make = await must(`buat ${spec.slug}`, api('/api/admin/kampanye', { method: 'POST', cookie: adminCookie, body: { title: spec.title, categoryId: categoryId(spec.category), currency: spec.currency } }))
    const id: number = make.campaign.id
    created.set(spec.slug, id)
    const deadline = spec.deadlineDays === null ? null : dateOnly(today + spec.deadlineDays * DAY)
    await must(`dasar ${spec.slug}`, api(`/api/admin/kampanye/${id}`, { method: 'PUT', cookie: adminCookie, body: {
      slug: spec.slug, title: spec.title, categoryId: categoryId(spec.category), currency: spec.currency, target: spec.target, deadline,
      location: spec.location, locationUrl: '', listed: spec.listed !== false,
      uniqueCode: spec.uniqueCode ? { mode: 'random', min: 1, max: 999 } : { mode: 'off' },
    } }))
    const form = spec.form
    await must(`formulir ${spec.slug}`, api(`/api/admin/kampanye/${id}/formulir`, { method: 'PUT', cookie: adminCookie, body: {
      type: form.type, config: form.config ?? FORM_DEFAULTS[form.type], donor: { ...DEFAULT_DONOR, ...form.donor }, fields: form.fields ?? [], formula: null,
      texts: { ...DEFAULT_TEXTS, ...form.texts },
    } }))
    await must(`cerita ${spec.slug}`, api(`/api/admin/kampanye/${id}/cerita`, { method: 'PUT', cookie: adminCookie, body: { html: html(spec) } }))
    const [from, to] = spec.colors
    const cover = await api(`/api/admin/kampanye/${id}/sampul`, { method: 'POST', cookie: adminCookie, form: imageForm(png(hex(from), hex(to)), `${spec.slug}.png`) })
    if (cover.status !== 200) log(`  ! sampul ${spec.slug}: ${cover.status} ${cover.text.slice(0, 120)}`)
    for (const update of spec.updates ?? []) {
      await must(`kabar ${spec.slug}`, api(`/api/admin/kampanye/${id}/kabar`, { method: 'POST', cookie: adminCookie, body: { title: update.title, body: `<p>${update.body}</p>`, shownAt: dateOnly(today - update.daysAgo * DAY) } }))
    }
    for (const name of spec.cs ?? []) {
      await must(`CS ${spec.slug}`, api(`/api/admin/kampanye/${id}/cs`, { method: 'PUT', cookie: adminCookie, body: { userId: csIds.get(name), weight: name === 'Siti Rahmawati' ? 2 : 1 } }))
    }
    const action = (name: string) => must(`${name} ${spec.slug}`, api(`/api/admin/kampanye/${id}`, { method: 'POST', cookie: adminCookie, body: { action: name } }))
    if (spec.status !== 'draft') await action('submit')
    if (spec.status === 'published' || spec.status === 'archived') await action('publish')
  }
  log(`✓ ${SPECS.length} kampanye`)

  // 5. Backdated history through the paste import (the only way to set a past date)
  let imported = 0
  for (const spec of SPECS) {
    if (!spec.history) continue
    const history = spec.history
    const records = Array.from({ length: scaled(history.count, 3) }, () => {
      const donor = makeDonor()
      const age = Math.pow(random(), 1.6) * history.daysBack + 1.5
      const hour = weighted([6, 7, 8, 9, 10, 12, 13, 16, 19, 20, 21, 22], [3, 5, 6, 5, 4, 4, 3, 3, 7, 8, 6, 3])
      const at = today - age * DAY
      const stamp = new Date(at); stamp.setUTCHours(hour - 7, int(0, 59))
      const waiting = chance(history.waiting)
      return {
        name: donor.name, wa: donor.whatsapp, email: donor.email, comment: chance(0.4) ? pick(PRAYERS) : '', anon: chance(0.22) ? '1' : '0',
        amount: String(history.amount()), status: waiting ? 'waiting' : 'success', method: pick(['bca', 'bsi', 'mandiri', 'qris']), date: importStamp(stamp.getTime()),
      }
    })
    const reply = await api('/api/admin/impor/donasi', { method: 'POST', cookie: adminCookie, body: { action: 'save', targetId: created.get(spec.slug), key: `seed-${spec.slug}`, records } })
    if (reply.status !== 200) throw new Error(`impor ${spec.slug}: ${reply.status} ${reply.text.slice(0, 400)}`)
    imported += records.length
  }
  log(`✓ ${imported} donasi riwayat (diimpor)`)

  // 6. Live checkouts: guests and logged-in members, with UTM, several devices, unique codes and CS assignment
  const accountDonors = [...MEMBERS, STAFF[0]!].map(person => ({ name: person.name, whatsapp: person.whatsapp, email: '', cookie: cookies.get(person.name)! }))
  const UTMS = [
    { source: 'whatsapp', medium: 'share', campaign: 'broadcast-pekan-ini', term: '', content: '', id: '' },
    { source: 'instagram', medium: 'story', campaign: 'galang-dana', term: '', content: '', id: '' },
    { source: 'facebook', medium: 'cpc', campaign: 'iklan-nov', term: '', content: 'video-a', id: '' },
    { source: 'tiktok', medium: 'bio', campaign: '', term: '', content: '', id: '' },
    { source: '', medium: '', campaign: '', term: '', content: '', id: '' },
  ]
  type Placed = { invoice: string; token: string; slug: string; name: string }
  const placed: Placed[] = []
  let checkouts = 0
  for (const spec of SPECS) {
    if (!spec.live || !options.live) continue
    const campaignId = created.get(spec.slug)!
    const needsLogin = spec.form.donor?.login === true
    for (let i = 0; i < scaled(spec.live, 2); i++) {
      const loggedIn = needsLogin || chance(0.12)
      const account = loggedIn ? pick(accountDonors) : null
      const donor = account ?? makeDonor()
      const anonim = (spec.form.donor?.anonim ?? true) && chance(0.2)
      const fields = spec.form.fields ?? []
      const answers: Record<string, string> = {}
      for (const field of fields) {
        if (field.type === 'pilihan') answers[fieldKey(field.label)] = pick(field.options)
        else if (field.type === 'teks' && chance(0.3)) answers[fieldKey(field.label)] = pick(['Titip untuk anak yatim', 'Mohon dikabari bila sudah tersalurkan', 'Atas nama keluarga'])
      }
      const ua = weighted([ANDROID_UA, IPHONE_UA, DESKTOP_UA], [58, 22, 20])
      const body = {
        key: crypto.randomUUID().replace(/-/g, '') + String(i),
        campaignId,
        answer: myrAnswer(answerFor(spec.form)),
        donor: needsLogin ? { anonim, prayer: chance(0.5) ? pick(PRAYERS) : '', answers } : {
          salutation: chance(0.4) ? pick(['Bapak', 'Ibu', 'Kak']) : '', name: donor.name, whatsapp: donor.whatsapp, email: spec.form.donor?.email ? donor.email : '', anonim,
          prayer: chance(0.45) ? pick(PRAYERS) : '', answers,
        },
        bankAccountId: pick(banks), referralCode: '', utm: weighted(UTMS, [30, 24, 14, 10, 40]), eventId: '',
      }
      const reply = await api('/api/donasi/checkout', { method: 'POST', body, cookie: account?.cookie, ua })
      if (reply.status !== 200) { log(`  ! checkout ${spec.slug}: ${reply.status} ${reply.text.slice(0, 160)}`); continue }
      placed.push({ invoice: reply.json.donation.invoice, token: reply.json.token, slug: spec.slug, name: donor.name })
      checkouts++
    }
  }
  log(`✓ ${checkouts} checkout langsung`)

  // 7. What happens next to them: a transfer report, proof, confirmation by a CS or the administrator, a few reversals
  const waiting = await must('antrean donasi', api('/api/operasional/donasi?status=pending', { cookie: adminCookie }))
  const idOf = new Map<string, number>((waiting.donations as any[]).map(d => [d.invoice, d.id]))
  const csCookie = cookies.get(STAFF[0]!.name)!
  let reported = 0, proofs = 0, confirmed = 0, reversed = 0
  const confirmedIds: number[] = []
  for (const donation of placed) {
    const fate = weighted(['paid-cs', 'paid-admin', 'report', 'proof', 'idle'] as const, [34, 14, 14, 10, 28])
    if (fate === 'idle') continue
    if (fate === 'report' || fate === 'proof') {
      const exchange = await api('/api/donasi/invoice/tukar', { method: 'POST', body: { token: donation.token } })
      if (exchange.status !== 200) continue
      if (fate === 'proof') {
        const upload = await api(`/api/donasi/invoice/${donation.invoice}/bukti`, { method: 'POST', cookie: exchange.cookie, form: imageForm(png(hex('#f1f5f9'), hex('#94a3b8'), 480, 640), 'bukti-transfer.png', 'Sudah transfer, mohon dicek.') })
        if (upload.status === 200) proofs++
      } else {
        const report = await api(`/api/donasi/invoice/${donation.invoice}/lapor`, { method: 'POST', cookie: exchange.cookie, body: { note: pick(['Sudah transfer dari rekening BCA atas nama saya.', 'Transfer lewat m-banking tadi pagi.', 'Sudah ditransfer, mohon dikonfirmasi.']) } })
        if (report.status === 200) reported++
      }
      continue
    }
    const id = idOf.get(donation.invoice)
    if (!id) continue
    const settle = await api(`/api/operasional/donasi/${id}`, { method: 'POST', cookie: fate === 'paid-cs' ? csCookie : adminCookie, body: { action: 'confirm', reference: `MUT-${int(100000, 999999)}` } })
    if (settle.status === 200) { confirmed++; confirmedIds.push(id) } else if (fate === 'paid-cs') {
      // The CS may only settle donations assigned to them; the administrator can settle anywhere.
      const again = await api(`/api/operasional/donasi/${id}`, { method: 'POST', cookie: adminCookie, body: { action: 'confirm', reference: `MUT-${int(100000, 999999)}` } })
      if (again.status === 200) { confirmed++; confirmedIds.push(id) }
    }
  }
  const reasons = ['Transfer ganda, selisih dikembalikan ke donatur.', 'Donatur salah memilih kampanye dan meminta pembatalan.', 'Bukti transfer tidak sesuai mutasi rekening.']
  for (const id of confirmedIds.slice(0, 3)) {
    const reply = await api(`/api/operasional/donasi/${id}`, { method: 'POST', cookie: adminCookie, body: { action: 'reverse', reason: reasons[reversed] } })
    if (reply.status === 200) reversed++
  }
  log(`✓ ${confirmed} dikonfirmasi (${reversed} dibatalkan), ${reported} laporan transfer, ${proofs} bukti transfer; sisanya menunggu`)

  // 8. Archive the campaign that is meant to be archived last, after its donations
  const archived = SPECS.find(s => s.status === 'archived')
  if (archived) await must('arsip', api(`/api/admin/kampanye/${created.get(archived.slug)}`, { method: 'POST', cookie: adminCookie, body: { action: 'archive' } }))

  log('')
  log('Selesai. Masuk di ' + BASE + '/masuk dengan nomor WhatsApp berikut:')
  log(`  admin   ${options.adminNumber}  (kata sandi yang Anda isi)`)
  for (const staff of STAFF) log(`  CS      ${staff.whatsapp}  (${staff.name}${staff.canMarkPaid ? ', boleh konfirmasi bayar' : ', tidak boleh konfirmasi'})`)
  for (const member of MEMBERS) log(`  member  ${member.whatsapp}  (${member.name})`)
  log(`  kata sandi akun contoh (selain admin): ${PASSWORD}`)
  return true
}

// ---------------------------------------------------------------------------------------------------------------
// Questions and options

const HELP = `Pemakaian: bun run seed [-- opsi]

Mengisi database yang masih kosong dengan data contoh lembaga donasi: akun admin, CS dan member, rekening,
kategori, 15 kampanye (semua varian form dan status), ratusan donasi riwayat bertanggal mundur, lalu
checkout terbaru yang menunggu, dilaporkan, diberi bukti, dikonfirmasi atau dibatalkan.

Tanpa opsi, skrip bertanya satu per satu. Opsi yang diberikan tidak ditanyakan lagi.

  --url <url>          alamat Worker (contoh http://localhost:5173 atau https://demo.example.com)
  --admin <nomor>      nomor WhatsApp admin: dipakai login, atau dibuat bila database belum punya akun
  --size <ukuran>      kecil, standar, atau besar (jumlah donasi riwayat dan checkout terbaru)
  --no-live            lewati checkout terbaru (hanya riwayat impor)
  --seed <n>           seed yang sama menghasilkan data yang sama (default 20261122)
  --yes, -y            tidak bertanya sama sekali: yang tidak diberikan memakai default
  --help, -h           bantuan ini

Kata sandi admin dari SEED_PASSWORD, kata sandi akun contoh dari SEED_ACCOUNT_PASSWORD (bila tidak ada,
ditanyakan; di localhost default ${LOCAL_PASSWORD}). Kode setup admin pertama dari SEED_SETUP_CODE
(ditanyakan bila Worker memintanya).`

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    admin: { type: 'string' },
    size: { type: 'string' },
    'no-live': { type: 'boolean' },
    seed: { type: 'string' },
    yes: { type: 'boolean', short: 'y' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help) { console.log(HELP); process.exit(0) }

function fail(message: string): never { console.error(`\n✗ ${message}`); process.exit(1) }
const interactive = !values.yes && process.stdin.isTTY === true
let input = createInterface({ input: process.stdin, output: process.stdout })

/** Asks until `check` accepts the answer (it returns an error message otherwise); Enter takes the default. */
async function ask(question: string, fallback: string, check: (answer: string) => string | null = () => null): Promise<string> {
  for (;;) {
    const answer = (await input.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim() || fallback
    const problem = check(answer)
    if (!problem) return answer
    console.log(`  ${problem}`)
  }
}

/** Reads a line without showing it (passwords): a second reader whose echo goes nowhere. */
async function secret(question: string): Promise<string> {
  input.close()
  const quiet = createInterface({ input: process.stdin, output: new Writable({ write: (_chunk, _encoding, done) => done() }), terminal: true })
  process.stdout.write(`${question}: `)
  quiet.on('SIGINT', () => { process.stdout.write('\n'); process.exit(130) })
  const answer = await quiet.question('')
  quiet.close()
  process.stdout.write('\n')
  input = createInterface({ input: process.stdin, output: process.stdout })
  return answer.trim()
}

const validUrl = (text: string) => { try { return /^https?:$/.test(new URL(text).protocol) ? null : 'Harus http:// atau https://.' } catch { return 'Alamat tidak valid.' } }
const validNumber = (text: string) => { const digits = text.replace(/\D/g, ''); return digits.length >= 10 && digits.length <= 15 ? null : 'Isi nomor WhatsApp, misalnya 0811-0000-0001.' }
const SIZES = { kecil: 0.25, standar: 1, besar: 3 } as const
type Size = keyof typeof SIZES

async function run() {
  // The address first: everything else depends on whether it is this machine.
  let url = values.url ?? process.env.SEED_URL
  if (url && validUrl(url)) fail(`--url: ${validUrl(url)}`)
  if (!url && interactive) url = await ask('Alamat Worker', 'http://localhost:5173', validUrl)
  const base = new URL(url ?? 'http://localhost:5173')
  const local = base.hostname === 'localhost' || base.hostname === '127.0.0.1'

  let size = values.size as Size | undefined
  if (size && !(size in SIZES)) fail(`--size harus salah satu dari: ${Object.keys(SIZES).join(', ')}`)
  if (!size && interactive) {
    console.log('Ukuran data:')
    console.log('  1. kecil    sekitar 200 donasi riwayat dan 25 checkout terbaru')
    console.log('  2. standar  sekitar 790 donasi riwayat dan 90 checkout terbaru')
    console.log('  3. besar    sekitar 2.400 donasi riwayat dan 270 checkout terbaru')
    const answer = await ask('Pilih', '2', a => (['1', '2', '3', ...Object.keys(SIZES)].includes(a) ? null : 'Ketik 1 sampai 3.'))
    size = (['kecil', 'standar', 'besar'] as const)[Number(answer) - 1] ?? (answer as Size)
  }
  size ??= 'standar'

  let live = !values['no-live']
  if (interactive && values['no-live'] === undefined) live = /^y/i.test(await ask('Buat juga checkout terbaru (menunggu, bukti, konfirmasi)? (y/n)', 'y', a => (/^[yn]/i.test(a) ? null : 'Ketik y atau n.')))

  const seed = values.seed === undefined ? 20261122 : Number(values.seed)
  if (!Number.isInteger(seed)) fail('--seed harus bilangan bulat.')
  state = seed

  // The Worker: is it there, and does it have an account yet?
  BASE = base.origin
  const status = await api('/api/auth/me').catch(() => ({ status: 0, json: null as any }))
  if (status.status !== 200) fail(`${base.origin} tidak menjawab${status.status ? ` (${status.status})` : ''}. Worker-nya sudah jalan?${local ? ' Jalankan bun run dev dulu.' : ''}`)
  const fresh = status.json?.setup === true

  let adminNumber = values.admin
  if (adminNumber && validNumber(adminNumber)) fail(`--admin: ${validNumber(adminNumber)}`)
  if (!adminNumber && interactive) adminNumber = await ask(fresh ? 'Database belum punya akun. Nomor WhatsApp admin yang dibuat' : 'Login sebagai admin (nomor WhatsApp)', '0811-0000-0001', validNumber)
  adminNumber ??= '6281100000001'

  let adminPassword = process.env.SEED_PASSWORD
  if (!adminPassword && interactive) adminPassword = (await secret(`Kata sandi admin${local ? ` (Enter = ${LOCAL_PASSWORD})` : ''}`)) || (local ? LOCAL_PASSWORD : '')
  if (!adminPassword && local) adminPassword = LOCAL_PASSWORD
  if (!adminPassword) fail('Kata sandi admin kosong. Isi saat ditanya, atau lewat SEED_PASSWORD.')

  let accountPassword = process.env.SEED_ACCOUNT_PASSWORD
  if (!accountPassword && interactive) accountPassword = (await secret(`Kata sandi untuk akun contoh (CS dan member)${local ? ` (Enter = ${LOCAL_PASSWORD})` : ''}`)) || (local ? LOCAL_PASSWORD : '')
  if (!accountPassword && local) accountPassword = LOCAL_PASSWORD
  if (!accountPassword) fail('Kata sandi akun contoh kosong. Isi saat ditanya, atau lewat SEED_ACCOUNT_PASSWORD.')

  let setupCode = process.env.SEED_SETUP_CODE
  if (fresh && status.json?.setupCode && !setupCode && interactive) setupCode = await secret('Kode setup (SETUP_CODE Worker)')

  // Confirm, then seed. A remote Worker needs a typed yes: it gets accounts and a lot of fictitious donations.
  console.log(`\nAkan mengisi ${base.origin} dengan data contoh ukuran ${size}${live ? '' : ', tanpa checkout terbaru'}, admin ${adminNumber}${fresh ? ' (dibuat)' : ''}.`)
  if (interactive) {
    if (local) {
      if (/^n/i.test(await ask('Lanjut? (y/n)', 'y', a => (/^[yn]/i.test(a) ? null : 'Ketik y atau n.')))) { console.log('Dibatalkan.'); process.exit(0) }
    } else {
      console.log('  Ini bukan komputer Anda: data fiktif dan akun contoh akan masuk ke database itu.')
      if ((await ask(`Ketik ${base.hostname} untuk melanjutkan`, '')).toLowerCase() !== base.hostname.toLowerCase()) { console.log('Dibatalkan.'); process.exit(0) }
    }
  } else if (!local && !values.yes) fail('Worker bukan localhost: jalankan di terminal interaktif, atau beri --yes untuk memastikan.')
  input.close()

  const started = Date.now()
  const seeded = await main({ url: base.origin, adminNumber, adminPassword, setupCode, accountPassword, scale: SIZES[size], live })
  if (seeded) log(`\nSelesai dalam ${Math.round((Date.now() - started) / 1000)} detik.`)
}

run().catch((error) => { console.error('\nSeed gagal:', error instanceof Error ? error.message : error); process.exit(1) })
