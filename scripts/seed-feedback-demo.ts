// Demo data for the feedback plugin (usecase/feedback): the prototype's two products, Kasir Pintar and RestoKu, with
// posts on their boards, votes from many guests, statuses, team comments, and internal notes. Goes through the app's
// own API, so counts stay consistent.
//
//   SEED_USER=admin SEED_PASSWORD=... bun run seed:demo [http://localhost:5173]
//
// For local development only: guests are spread over fake CF-Connecting-IP addresses to stay under the public rate
// limits. Safe to run again: a product that already has posts is skipped. Everything is created now (no back-dating).
const B = (process.argv[2] ?? 'http://localhost:5173').replace(/\/$/, '')
const USER = process.env.SEED_USER
const PASSWORD = process.env.SEED_PASSWORD
if (!USER || !PASSWORD) { console.error('Set SEED_USER and SEED_PASSWORD (an admin account).'); process.exit(1) }

let cookie = ''
let ipSeq = 1

async function call<T = any>(path: string, method = 'GET', body?: unknown, extra: Record<string, string> = {}): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Origin: B, ...extra }
  if (cookie && !extra['X-Feedback-Visitor']) headers.Cookie = cookie
  const response = await fetch(B + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  if (path === '/api/auth/login') cookie = response.headers.get('set-cookie')?.split(';')[0] ?? ''
  const text = await response.text()
  let data: any = text
  try { data = JSON.parse(text) } catch { /* text */ }
  return { status: response.status, data }
}
async function ok<T = any>(path: string, method = 'GET', body?: unknown, extra?: Record<string, string>): Promise<T> {
  const { status, data } = await call<T>(path, method, body, extra)
  if (status >= 300) throw new Error(`${method} ${path} → ${status} ${JSON.stringify(data)}`)
  return data
}

/** A new guest: its own token (as a browser makes it) and its own IP. */
function guest() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  const token = Buffer.from(bytes).toString('base64url')
  return { 'X-Feedback-Visitor': token, 'CF-Connecting-IP': `10.77.${Math.floor(ipSeq / 250)}.${ipSeq++ % 250 + 1}` }
}

type Seed = { board: 0 | 1 | 2; title: string; body: string; status: 'review' | 'planned' | 'progress' | 'done'; votes: number; source?: 'widget'
  comments?: string[]; team?: string; note?: string; duplicate?: string }

const PRODUCTS: { slug: string; name: string; color: string; posts: Seed[] }[] = [
  { slug: 'kasir-pintar', name: 'Kasir Pintar', color: '#990f3d', posts: [
    { board: 0, title: 'Cetak struk lewat printer Bluetooth 58 mm', body: 'Kami pakai printer thermal kecil di kasir. Sekarang harus lewat PDF dulu, lama kalau antre.', status: 'progress', votes: 48,
      comments: ['Sama, printer Epson TM-P20 juga.'], team: 'Sedang dikerjakan, target rilis awal Januari.', note: 'Vendor SDK printer sudah dikontrak.', duplicate: 'Struk langsung ke printer bluetooth' },
    { board: 0, title: 'Laporan laba harian dikirim ke WhatsApp', body: 'Setiap tutup toko, ringkasan omzet dan laba dikirim otomatis ke WA pemilik.', status: 'planned', votes: 35, source: 'widget' },
    { board: 1, title: 'Stok minus setelah retur barang', body: 'Retur barang dari pelanggan malah mengurangi stok, bukan menambah.', status: 'done', votes: 21, team: 'Sudah diperbaiki di versi 2.14.' },
    { board: 2, title: 'Pencarian produk bisa pakai barcode sebagian', body: 'Kadang barcode rusak, ingin bisa ketik 4 digit terakhir.', status: 'review', votes: 9 },
    { board: 0, title: 'Diskon otomatis untuk member', body: 'Member dapat potongan 5% tanpa input manual.', status: 'planned', votes: 27 },
    { board: 1, title: 'Aplikasi keluar sendiri saat sinkron offline', body: 'Terjadi di HP Android 10 setelah 2 jam offline.', status: 'review', votes: 6, source: 'widget' },
    { board: 0, title: 'Kirim struk ke WhatsApp pembeli', body: 'Struk digital lewat WA, tanpa kertas.', status: 'review', votes: 3 },
  ] },
  { slug: 'restoku', name: 'RestoKu', color: '#1f5f8b', posts: [
    { board: 0, title: 'Reservasi meja lewat link WhatsApp', body: 'Pelanggan pilih jam dan jumlah orang dari link yang kami bagikan.', status: 'planned', votes: 22 },
    { board: 0, title: 'Struk dapur terpisah per stasiun', body: 'Minuman ke bar, makanan ke dapur.', status: 'progress', votes: 17, source: 'widget' },
    { board: 1, title: 'Menu habis masih bisa dipesan lewat QR meja', body: 'Sudah ditandai habis tapi pelanggan tetap bisa pesan.', status: 'review', votes: 8 },
    { board: 0, title: 'Pajak restoran 10% otomatis', body: 'PB1 dihitung otomatis di struk.', status: 'done', votes: 14, team: 'Sudah tersedia sejak versi 1.8.' },
  ] },
]

const login = await call('/api/auth/login', 'POST', { username: USER, password: PASSWORD })
if (login.status !== 200 || !cookie) throw new Error(`Login gagal: ${JSON.stringify(login.data)}`)

const existing = await ok<{ id: number; slug: string }[]>('/api/admin/feedback/products')
for (const seed of PRODUCTS) {
  let product = existing.find(item => item.slug === seed.slug)
  if (!product) product = await ok('/api/admin/feedback/products', 'POST', { name: seed.name, slug: seed.slug, color: seed.color })
  const id = product!.id
  if ((await ok<{ posts: unknown[] }>(`/api/feedback/posts?productId=${id}`)).posts.length) { console.log(`${seed.slug}: sudah ada masukan, dilewati.`); continue }
  const boards = await ok<{ id: number }[]>(`/api/feedback/boards?productId=${id}`)
  for (const item of seed.posts) {
    const author = guest()
    const post = await ok<{ id: number }>(`/api/feedback/v/${seed.slug}/posts`, 'POST', { boardId: boards[item.board]!.id, title: item.title, body: item.body, source: item.source }, author)
    for (let i = 1; i < item.votes; i++) await ok(`/api/feedback/v/${seed.slug}/posts/${post.id}/vote`, 'POST', undefined, guest())
    for (const body of item.comments ?? []) await ok(`/api/feedback/v/${seed.slug}/posts/${post.id}/comments`, 'POST', { body }, guest())
    if (item.status !== 'review') await ok(`/api/feedback/posts/${post.id}`, 'PUT', { productId: id, status: item.status })
    if (item.team) await ok(`/api/feedback/posts/${post.id}/comments`, 'POST', { productId: id, body: item.team })
    if (item.note) await ok(`/api/feedback/posts/${post.id}/comments`, 'POST', { productId: id, body: item.note, internal: true })
    if (item.duplicate) {
      const duplicate = await ok<{ id: number }>(`/api/feedback/v/${seed.slug}/posts`, 'POST', { boardId: boards[item.board]!.id, title: item.duplicate, body: '' }, guest())
      for (let i = 0; i < 3; i++) await ok(`/api/feedback/v/${seed.slug}/posts/${duplicate.id}/vote`, 'POST', undefined, guest())
      await ok(`/api/feedback/posts/${duplicate.id}/merge`, 'POST', { productId: id, targetId: post.id })
    }
  }
  console.log(`${seed.slug}: ${seed.posts.length} masukan dibuat.`)
}

export {}
