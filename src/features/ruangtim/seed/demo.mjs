// Demo data for development: the sample company of sample.ts ("CV Karya Bangun Nusantara", people in every role,
// rooms, cards in every stage with a month of history, chats, announcements, documents, events, check-ins, recurring
// cards), made through the same route the owner's "Isi data contoh" uses. In `bun run dev` the route gives the
// colleagues the demo password below, so every role can be tried in the browser; elsewhere they cannot sign in.
//
// Run it against an EMPTY database:
//
//   bun run dev                       (in one terminal)
//   bun run seed:demo [base-url]      (default http://localhost:5173, or SEED_URL)
//
// To start over: stop the dev server, move or delete .wrangler/state, start it again, and seed. Or, signed in as the
// owner, remove the sample data from the "Data contoh" badge and seed the empty workspace again from Beranda.

const BASE = (process.argv[2] ?? process.env.SEED_URL ?? 'http://localhost:5173').replace(/\/$/, '')
const PASSWORD = 'Demo-2026!'
const DOMAIN = 'karyabangun.test'
const ACCOUNTS = [
  ['rina', 'owner', 'Rina Hartono'], ['ade', 'admin', 'Ade Kurniawan'], ['mira', 'manager', 'Mira Lestari'], ['fajar', 'manager', 'Fajar Nugroho'],
  ['koko', 'contributor', 'Koko Wijaya'], ['sinta', 'contributor', 'Sinta Maharani'], ['budi', 'member', 'Budi Santoso'],
  ['dewi', 'member', 'Dewi Anggraini'], ['yusuf', 'member', 'Yusuf Hidayat'], ['lestari', 'member', 'Lestari Putri'],
]

const cookieOf = response => (response.headers.getSetCookie?.() ?? [response.headers.get('set-cookie') ?? ''])
  .map(line => line.split(';')[0]).filter(Boolean).join('; ')

async function request(cookie, path, method = 'GET', body) {
  const headers = { Origin: BASE }
  if (cookie) headers.Cookie = cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
  const text = await response.text()
  const data = text && response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text
  return { response, status: response.status, data }
}

async function api(cookie, path, method, body) {
  const { status, data } = await request(cookie, path, method, body)
  if (status >= 400) throw new Error(`${method} ${path} → ${status}: ${typeof data === 'object' ? data.error : data}`)
  return data
}

async function main() {
  const reachable = await fetch(BASE).catch(() => null)
  if (!reachable) { console.error(`Dev server tidak bisa dihubungi di ${BASE}. Jalankan \`bun run dev\` dulu.`); process.exit(1) }
  console.log(`Seeding ${BASE} …`)
  const registered = await request(null, '/api/auth/register', 'POST', { username: `rina@${DOMAIN}`, password: PASSWORD })
  if (registered.status !== 200) {
    console.error(`Tidak bisa membuat akun pertama (${registered.status}). Seeder butuh database kosong:`)
    console.error('hentikan dev server, pindahkan atau hapus .wrangler/state, jalankan lagi `bun run dev`, lalu seed ulang.')
    process.exit(1)
  }
  const cookie = cookieOf(registered.response)
  await api(cookie, '/api/ruangtim/me', 'PATCH', { fullName: 'Rina Hartono', status: 'Di kantor Senin–Jumat' })
  await api(cookie, '/api/admin/ruangtim/company', 'POST', { name: 'CV Karya Bangun Nusantara', timeZone: 'Asia/Jakarta' })
  const made = await api(cookie, '/api/admin/ruangtim/sample', 'POST', { demo: true })
  console.log(`  ${made.people} orang, ${made.rooms} ruang, ${made.cards} kartu (riwayat sampai 34 hari ke belakang)`)

  const budi = await request(null, '/api/auth/login', 'POST', { username: `budi@${DOMAIN}`, password: PASSWORD })
  if (budi.status !== 200) console.log('\nCatatan: rekan contoh tidak bisa masuk (server ini bukan `bun run dev`). Masuk sebagai Rina.')
  console.log(`\nSelesai. Masuk dengan salah satu akun ini (kata sandi semua: ${PASSWORD}):`)
  for (const [short, role, name] of ACCOUNTS) console.log(`  ${`${short}@${DOMAIN}`.padEnd(26)} ${role.padEnd(12)} ${name}`)
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1) })
