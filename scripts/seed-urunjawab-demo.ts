// Demo data for UrunJawab (docs/urunjawab/SPEC.md): members, questions with answers, votes, comments, accepted answers,
// posts that wait for review, and a report. Goes through the app's own API, so every number stays right (the approach
// of `usecase/feedback`, scripts/seed-feedback-demo.ts).
//
//   SEED_USER=admin SEED_PASSWORD=... bun scripts/seed-urunjawab-demo.ts [http://localhost:5173]
//
// For local development only: it makes accounts with one known password. Nothing happens when questions exist already.
const BASE = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '')
const { SEED_USER, SEED_PASSWORD } = process.env
if (!SEED_USER || !SEED_PASSWORD) { console.error('Set SEED_USER and SEED_PASSWORD (an admin account).'); process.exit(1) }
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(BASE)) { console.error('Only a local address: this makes accounts with a known password.'); process.exit(1) }
const MEMBER_PASSWORD = 'Anggota123!@#'

type Session = { cookie: string }
async function call<T = any>(who: Session | null, method: string, path: string, body?: unknown): Promise<{ data: T; cookie: string }> {
  const response = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', Origin: BASE, ...(who ? { Cookie: who.cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const data = await response.json() as T
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(data)}`)
  return { data, cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '' }
}
const login = async (username: string, password: string): Promise<Session> => ({ cookie: (await call(null, 'POST', '/api/auth/login', { username, password })).cookie })
const admin = await login(SEED_USER, SEED_PASSWORD)
const api = <T = any>(who: Session, method: string, path: string, body: unknown = {}) => call<T>(who, method, `/api/urunjawab/${path}`, method === 'GET' ? undefined : body).then(result => result.data)

if ((await call(admin, 'GET', '/api/admin/urunjawab/summary')).data.questions > 0) { console.log('Questions exist already; nothing to do.'); process.exit(0) }

const MEMBERS = { budi: 'Budi Santoso', sari: 'Sari Wulandari', agus: 'Agus Prasetyo', rina: 'Rina Hapsari', dewi: 'Dewi Lestari' } as const
type Name = keyof typeof MEMBERS
const members = {} as Record<Name, Session>
for (const [username, display_name] of Object.entries(MEMBERS) as [Name, string][]) {
  const temporary = 'Sementara123!@#'
  await call(admin, 'POST', '/api/admin/users', { username, display_name, password: temporary, role: 'member' })
  await call(await login(username, temporary), 'POST', '/api/auth/password', { currentPassword: temporary, newPassword: MEMBER_PASSWORD })
  members[username] = await login(username, MEMBER_PASSWORD)
}

type Seed = { by: Name; title: string; body: string; tags: string[]; votes?: Name[]; comment?: [Name, string]; answers?: { by: Name; body: string; votes?: Name[]; accepted?: true; comment?: [Name, string] }[] }
const QUESTIONS: Seed[] = [
  {
    by: 'budi', title: 'Kenapa tanggal mundur satu hari setelah disimpan?', tags: ['JavaScript', 'Tanggal'], votes: ['sari', 'agus', 'rina'],
    body: 'Saya memakai `new Date("2026-03-01")` lalu menampilkannya dengan `toLocaleDateString`. Di laptop saya benar, tetapi di server tanggalnya jadi 28 Februari.\n\n```js\nconst tanggal = new Date("2026-03-01")\nconsole.log(tanggal.toLocaleDateString("id-ID"))\n```\n\nApa yang salah?',
    comment: ['rina', 'Zona waktu servernya apa? Coba jalankan `date` di sana.'],
    answers: [
      { by: 'sari', accepted: true, votes: ['budi', 'agus', 'rina'], comment: ['budi', 'Berhasil, terima kasih @sari-wulandari!'],
        body: 'String tanggal tanpa jam dibaca sebagai **tengah malam UTC**. Di zona waktu yang tertinggal dari UTC, itu masih hari sebelumnya.\n\nSebutkan zona waktunya saat menampilkan:\n\n```js\ntanggal.toLocaleDateString("id-ID", { timeZone: "UTC" })\n```\n\nLebih aman lagi, simpan tanggal kalender sebagai teks `YYYY-MM-DD` dan jangan ubah menjadi `Date`.' },
      { by: 'agus', votes: ['rina'], body: 'Bisa juga menambahkan jamnya: `new Date("2026-03-01T00:00:00+07:00")`. Hasilnya tetap sama di komputer mana pun.' },
    ],
  },
  {
    by: 'rina', title: 'Bagaimana cara membuat tabel yang tetap terbaca di ponsel?', tags: ['CSS', 'Tampilan'], votes: ['budi', 'sari'],
    body: 'Tabel saya punya delapan kolom. Di layar 360 px semuanya terpotong. Lebih baik digeser ke samping atau diubah menjadi kartu?',
    answers: [{ by: 'budi', votes: ['rina', 'sari'], body: 'Tergantung cara membacanya:\n\n- Kalau pembaca **membandingkan baris**, biarkan tetap tabel dan beri `overflow-x: auto`.\n- Kalau pembaca **mencari satu baris**, ubah tiap baris menjadi kartu.\n\nUntuk yang pertama, buat kolom pertama tetap di tempat dengan `position: sticky; left: 0`.' }],
  },
  {
    by: 'agus', title: 'Perbedaan LEFT JOIN dan INNER JOIN dalam laporan penjualan', tags: ['SQL'], votes: ['budi'],
    body: 'Laporan saya kehilangan produk yang belum pernah terjual. Saya memakai `INNER JOIN` antara `produk` dan `penjualan`. Apakah cukup diganti `LEFT JOIN`?',
    answers: [{ by: 'sari', accepted: true, votes: ['agus', 'budi'], body: 'Ya, tetapi hati-hati dengan `WHERE`. Syarat pada tabel kanan membuatnya kembali seperti `INNER JOIN`. Pindahkan ke `ON`:\n\n```sql\nSELECT p.nama, COALESCE(SUM(j.jumlah), 0) AS terjual\nFROM produk p\nLEFT JOIN penjualan j ON j.produk_id = p.id AND j.tanggal >= "2026-01-01"\nGROUP BY p.id;\n```' }],
  },
  {
    by: 'sari', title: 'Cara menyimpan kata sandi dengan benar di aplikasi kecil?', tags: ['Keamanan'], votes: ['budi', 'agus', 'rina'],
    body: 'Aplikasi internal kami hanya punya 20 pengguna. Apakah tetap perlu bcrypt atau argon2, atau SHA-256 dengan salt sudah cukup?',
    answers: [{ by: 'agus', votes: ['sari'], body: 'Tetap perlu. SHA-256 dirancang **cepat**, jadi penyerang bisa mencoba miliaran tebakan per detik kalau datanya bocor. Argon2id atau bcrypt sengaja lambat. Jumlah pengguna tidak mengubah itu.' }],
  },
  { by: 'budi', title: 'Kapan sebaiknya memakai useEffect untuk mengambil data?', tags: ['React', 'JavaScript'], votes: ['rina'], body: 'Banyak artikel bilang jangan mengambil data di `useEffect`. Lalu di mana seharusnya, kalau aplikasinya tanpa framework?' },
  { by: 'rina', title: 'Kenapa gambar latar tidak muncul setelah proses build?', tags: ['CSS', 'Vite'], body: 'Saat pengembangan gambarnya muncul. Setelah `vite build`, alamatnya jadi 404. Di CSS saya menulis `url("/src/assets/latar.png")`.' },
  { by: 'agus', title: 'Mengatur cadangan otomatis untuk PostgreSQL di VPS', tags: ['SQL', 'Server'], votes: ['sari'], body: 'Saya ingin cadangan harian yang otomatis terhapus setelah 14 hari. Apakah `cron` dan `pg_dump` cukup, atau ada cara yang lebih aman?' },
]

const ids = {} as Record<Name, number>
for (const { id, handle } of await Promise.all((Object.keys(MEMBERS) as Name[]).map(async handle => ({ handle, id: (await call<{ user: { id: number } }>(members[handle], 'GET', '/api/auth/me')).data.user.id })))) ids[handle] = id
const moderator = (name: Name, on: boolean) => call(admin, on ? 'PUT' : 'DELETE', `/api/admin/urunjawab/moderators/${ids[name]}`, on ? {} : undefined)
// As moderators they may make tags and need no review; most lose it again below.
const team: Name[] = ['budi', 'sari', 'agus', 'rina']
for (const name of team) await moderator(name, true)

for (const { by, title, body, tags, votes = [], comment, answers = [] } of QUESTIONS) {
  const question = await api<{ id: number }>(members[by], 'POST', 'questions', { title, body, tags })
  for (const voter of votes) await api(members[voter], 'PUT', `posts/${question.id}/vote`, { value: 1 })
  if (comment) await api(members[comment[0]], 'POST', `posts/${question.id}/comments`, { body: comment[1] })
  for (const answer of answers) {
    const post = await api<{ id: number }>(members[answer.by], 'POST', `questions/${question.id}/answers`, { body: answer.body })
    for (const voter of answer.votes ?? []) await api(members[voter], 'PUT', `posts/${post.id}/vote`, { value: 1 })
    if (answer.accepted) await api(members[by], 'POST', `posts/${post.id}/accept`)
    if (answer.comment) await api(members[answer.comment[0]], 'POST', `posts/${post.id}/comments`, { body: answer.comment[1] })
  }
}

// Rina stays the moderator. The others become ordinary members, who stay approved.
const LAST: [Name, string, string, string][] = [
  ['budi', 'Apakah perlu TypeScript untuk proyek yang dikerjakan sendiri?', 'Saya baru nyaman dengan JavaScript. Kapan mulai terasa manfaatnya kalau tidak ada rekan satu tim?', 'JavaScript'],
  ['sari', 'Cara menguji tampilan di banyak ukuran layar sekaligus', 'Saya masih mengubah lebar jendela satu per satu. Ada cara yang lebih cepat dan gratis?', 'Tampilan'],
  ['agus', 'Kueri lambat setelah tabel mencapai satu juta baris', 'Kueri `SELECT * FROM pesanan WHERE status = "baru" ORDER BY dibuat DESC` butuh 4 detik. Indeks apa yang sebaiknya dibuat?', 'SQL'],
]
for (const [name, title, body, tag] of LAST) {
  await moderator(name, false)
  await api(members[name], 'POST', 'questions', { title, body, tags: [tag] })
}
// Dewi is new: a question and an answer wait for review. Sari reported something.
await api(members.dewi, 'POST', 'questions', { title: 'Apa beda localStorage dan cookie untuk login?', body: 'Saya bingung sebaiknya menyimpan sesi login di mana. Ada yang bilang localStorage berbahaya.', tags: ['Keamanan', 'JavaScript'] })
await api(members.dewi, 'POST', 'questions/1/answers', { body: 'Kalau saya, tanggalnya langsung disimpan sebagai teks saja supaya tidak berubah.' })
await api(members.sari, 'POST', 'reports', { post_id: 1, reason: 'duplicate', note: 'Sepertinya sudah pernah ditanyakan.' })
console.log(`Demo data is in. Members ${Object.keys(MEMBERS).join(', ')} sign in with ${MEMBER_PASSWORD}; rina moderates, dewi is not approved yet.`)

export {}
