// Seeds demo data into a running Worker (local or deployed) through its HTTP API. Run `bun run seed` and answer the
// questions, or give every answer as an option (`bun run seed -- --help`) to run without questions (CI, scripts).
// The data itself is made in src/features/demo/seed.ts; this file only asks, signs in, and sends the requests.
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { parseArgs } from 'node:util'
import { seedDemo, type Send } from '../src/features/demo/seed'
import { BUSINESSES, type BusinessKey } from '../src/features/demo/catalog'

const HELP = `Pemakaian: bun run seed [-- opsi]

Mengisi database yang masih kosong (pembukuan belum disiapkan) dengan data usaha fiktif selama setahun:
kontak, barang, saldo awal, lalu setiap hari secara berurutan: faktur, penjualan tunai, penawaran,
pembayaran, tagihan, pengeluaran, retur, stok opname, PPN, penyusutan, transfer bank, rekonsiliasi,
dan mutasi bank bulan lalu.

Tanpa opsi, skrip bertanya satu per satu. Opsi yang diberikan tidak ditanyakan lagi.

  --business <jenis>   dagang, jasa, atau manufaktur
  --url <url>          alamat Worker (contoh http://localhost:5173 atau https://demo.example.com)
  --months <n>         jumlah bulan ke belakang, 1 sampai 36
  --username <nama>    admin yang dipakai login, atau dibuat bila database belum punya akun
  --today <tanggal>    hari terakhir data, YYYY-MM-DD (default hari ini, Asia/Jakarta)
  --seed <n>           seed dan tanggal yang sama menghasilkan data yang sama (default 1)
  --yes, -y            tidak bertanya sama sekali: yang tidak diberikan memakai default

Password dari SEED_PASSWORD (bila tidak ada, ditanyakan; di localhost default uji-coba-lokal-123).
Kode setup admin pertama dari SEED_SETUP_CODE (ditanyakan bila Worker memintanya).`

const { values } = parseArgs({
  options: {
    business: { type: 'string' },
    url: { type: 'string' },
    months: { type: 'string' },
    username: { type: 'string' },
    today: { type: 'string' },
    seed: { type: 'string', default: '1' },
    yes: { type: 'boolean', short: 'y' },
    help: { type: 'boolean', short: 'h' },
  },
})
if (values.help) { console.log(HELP); process.exit(0) }

const fail = (message: string): never => { console.error(`\n✗ ${message}`); process.exit(1) }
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
  // The reader turns the terminal's echo off; the prompt is written only after that.
  const quiet = createInterface({ input: process.stdin, output: new Writable({ write: (_chunk, _encoding, done) => done() }), terminal: true })
  process.stdout.write(`${question}: `)
  quiet.on('SIGINT', () => { process.stdout.write('\n'); process.exit(130) })
  const answer = await quiet.question('')
  quiet.close()
  process.stdout.write('\n')
  input = createInterface({ input: process.stdin, output: process.stdout })
  return answer.trim()
}

const KEYS = Object.keys(BUSINESSES) as BusinessKey[]
const DESCRIPTIONS: Record<BusinessKey, string> = {
  dagang: 'distributor kopi dan bahan minuman, dengan stok',
  jasa: 'agensi digital, tanpa stok',
  manufaktur: 'konveksi, bahan baku dan barang jadi',
}

// ---- Answers: from the options, else asked, else the defaults ----

let business = values.business as BusinessKey | undefined
if (business && !KEYS.includes(business)) fail(`--business harus salah satu dari: ${KEYS.join(', ')}`)
if (!business && interactive) {
  console.log('Jenis usaha:')
  KEYS.forEach((key, index) => console.log(`  ${index + 1}. ${key.padEnd(11)} ${BUSINESSES[key].name} (${DESCRIPTIONS[key]})`))
  const answer = await ask('Pilih', '1', (a) => (KEYS[Number(a) - 1] || KEYS.includes(a as BusinessKey) ? null : `Ketik 1 sampai ${KEYS.length}.`))
  business = KEYS.includes(answer as BusinessKey) ? (answer as BusinessKey) : KEYS[Number(answer) - 1]!
}
business ??= 'dagang'

const validUrl = (text: string) => { try { return /^https?:$/.test(new URL(text).protocol) ? null : 'Harus http:// atau https://.' } catch { return 'Alamat tidak valid.' } }
let url = values.url
if (url && validUrl(url)) fail(`--url: ${validUrl(url)}`)
if (!url && interactive) url = await ask('Alamat Worker', 'http://localhost:5173', validUrl)
url ??= 'http://localhost:5173'

const validMonths = (text: string) => (/^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 36 ? null : 'Isi angka 1 sampai 36.')
let monthsText = values.months
if (monthsText && validMonths(monthsText)) fail(`--months: ${validMonths(monthsText)}`)
if (!monthsText && interactive) monthsText = await ask('Berapa bulan ke belakang', '12', validMonths)
const months = Number(monthsText ?? '12')

const seed = Number(values.seed)
if (!Number.isInteger(seed)) fail('--seed harus bilangan bulat.')
const today = values.today ?? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date())
if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) fail('--today harus YYYY-MM-DD.')

// ---- The Worker: is it there, and does it have an account yet ----

const base = new URL(url)
const local = base.hostname === 'localhost' || base.hostname === '127.0.0.1'
let cookie = ''
const send: Send = async (path, method = 'GET', body) => {
  const response = await fetch(new URL(path, base), {
    method,
    headers: { Origin: base.origin, Cookie: cookie, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const session = response.headers.getSetCookie().map((line) => line.split(';')[0]!).filter((pair) => !pair.endsWith('='))
  if (session.length) cookie = session.join('; ')
  const text = await response.text()
  let parsed: unknown = text
  try { parsed = JSON.parse(text) } catch { /* not JSON: keep the text for the error */ }
  return { status: response.status, body: parsed }
}

const status = await send('/api/auth/me').catch(() => ({ status: 0, body: null }))
if (status.status !== 200) fail(`${base.origin} tidak menjawab${status.status ? ` (${status.status})` : ''}. Worker-nya sudah jalan?${local ? ' Jalankan bun run dev dulu.' : ''}`)
const me = status.body as { setup?: boolean; setupCode?: boolean }
const fresh = me.setup === true

let username = values.username
if (!username && interactive) username = await ask(fresh ? 'Database belum punya akun. Nama admin yang dibuat' : 'Login sebagai admin', 'pemilik')
username ??= 'pemilik'

let password = process.env.SEED_PASSWORD
if (!password && interactive) password = (await secret(`Password${local ? ' (Enter = uji-coba-lokal-123)' : ''}`)) || (local ? 'uji-coba-lokal-123' : '')
if (!password && local) password = 'uji-coba-lokal-123'
if (!password) fail('Password kosong. Isi saat ditanya, atau lewat SEED_PASSWORD.')

let setupCode = process.env.SEED_SETUP_CODE
if (fresh && me.setupCode && !setupCode && interactive) setupCode = await secret('Kode setup (SETUP_CODE Worker)')

const signIn = fresh
  ? await send('/api/auth/register', 'POST', { username, password, setupCode })
  : await send('/api/auth/login', 'POST', { username, password })
if (signIn.status !== 200) fail(`${fresh ? 'Membuat akun' : 'Login sebagai'} ${username} gagal (${signIn.status}): ${(signIn.body as { error?: string }).error ?? ''}`)
console.log(`✓ ${fresh ? 'Akun dibuat, login' : 'Login'} sebagai ${username} di ${base.origin}.`)

const books = await send('/api/ledger/books')
if ((books.body as { books?: unknown }).books) fail('Pembukuan di database ini sudah disiapkan. Seed hanya untuk database yang masih kosong.')

// ---- Confirm, then seed ----

console.log(`\nAkan mengisi ${base.origin} dengan ${BUSINESSES[business].name} (${business}), ${months} bulan sampai ${today}.`)
if (interactive) {
  const go = await ask('Lanjut? (y/n)', 'y', (a) => (/^[yn]/i.test(a) ? null : 'Ketik y atau n.'))
  if (/^n/i.test(go)) { console.log('Dibatalkan.'); process.exit(0) }
}
input.close()

const started = Date.now()
try {
  const summary = await seedDemo(send, { business, months, today, seed, log: (message) => console.log(message) })
  console.log(`\n✓ ${BUSINESSES[business].name}, ${summary.from} sampai ${summary.to}: ${summary.requests} permintaan dalam ${Math.round((Date.now() - started) / 1000)} detik.`)
  for (const [what, n] of Object.entries(summary.counts)) console.log(`  ${what}: ${n}`)
  console.log(`\nBuka ${new URL('/app', base).href} dan login sebagai ${username}.`)
} catch (error) {
  fail(`Seed berhenti: ${error instanceof Error ? error.message : String(error)}`)
}
