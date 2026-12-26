// Demo data for the feedback plugin (usecase/feedback): the prototype's two products, Kasir Belugro and Tumpiru, with
// posts on their boards, votes from many guests, statuses, team comments, internal notes, help articles, changelog
// entries, widget conversations, and widget domains for local test pages (http://localhost:5300 and :5301). Goes through the app's own API, so counts stay consistent.
//
//   SEED_USER=admin SEED_PASSWORD=... bun run seed:demo [http://localhost:5173]
//
// For local development only: guests are spread over fake CF-Connecting-IP addresses to stay under the public rate
// limits. Safe to run again: each part (posts, articles, changelog, conversations) is skipped for a product that
// already has some.
// Everything is created now (no back-dating).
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

type ArticleSeed = { collection: string; title: string; summary?: string; body: string; ai?: boolean; draft?: boolean; helpful?: [number, number] }
type ReleaseSeed = { version: string; title: string; body: string; posts: string[] }
/** A widget conversation: the visitor's messages, then the team's replies; `end` closes or snoozes it. */
type ConversationSeed = { page: string; messages: string[]; replies?: string[]; note?: string; end?: 'closed' | 'snoozed' }

const CONVERSATIONS: Record<string, ConversationSeed[]> = {
  'kasir-belugro': [
    { page: '/langganan', messages: ['Saya kepotong dua kali untuk langganan bulan ini, bisa dikembalikan?'], note: 'Cek di dashboard pembayaran, transaksi 2 Des.' },
    { page: '/produk', messages: ['Cara impor produk dari Excel gimana?'], replies: ['Unduh templat di menu Produk, lalu Impor. Isi nama, harga, stok, dan barcode, lalu unggah filenya.'], end: 'snoozed' },
    { page: '/laporan', messages: ['Laporan bulanan bisa diekspor?'], replies: ['Bisa, dari Laporan lalu tombol Ekspor (Excel atau PDF).'], end: 'closed' },
  ],
  tumpiru: [
    { page: '/meja', messages: ['QR meja tidak bisa dibuka pelanggan sejak tadi siang, tolong dicek.'] },
    { page: '/kasir', messages: ['Bisa bagi tagihan per orang?'], replies: ['Bisa. Buka pesanan meja, tekan Bagi tagihan, lalu pilih item untuk tiap orang atau bagi rata.'], end: 'closed' },
  ],
}

/** The local test pages the manual pass embeds the widget in. */
const WIDGET_DOMAINS: Record<string, string> = { 'kasir-belugro': 'http://localhost:5300', tumpiru: 'http://localhost:5301' }

const PRODUCTS: { slug: string; name: string; color: string; posts: Seed[]; collections: string[]; articles: ArticleSeed[]; releases: ReleaseSeed[] }[] = [
  { slug: 'kasir-belugro', name: 'Kasir Belugro', color: '#990f3d', posts: [
    { board: 0, title: 'Cetak struk lewat printer Bluetooth 58 mm', body: 'Kami pakai printer thermal kecil di kasir. Sekarang harus lewat PDF dulu, lama kalau antre.', status: 'progress', votes: 48,
      comments: ['Sama, printer saku kami juga.'], team: 'Sedang dikerjakan, target rilis awal Januari.', note: 'Vendor SDK printer sudah dikontrak.', duplicate: 'Struk langsung ke printer bluetooth' },
    { board: 0, title: 'Laporan laba harian dikirim ke WhatsApp', body: 'Setiap tutup toko, ringkasan omzet dan laba dikirim otomatis ke WA pemilik.', status: 'planned', votes: 35, source: 'widget' },
    { board: 1, title: 'Stok minus setelah retur barang', body: 'Retur barang dari pelanggan malah mengurangi stok, bukan menambah.', status: 'done', votes: 21, team: 'Sudah diperbaiki di versi 2.14.' },
    { board: 2, title: 'Pencarian produk bisa pakai barcode sebagian', body: 'Kadang barcode rusak, ingin bisa ketik 4 digit terakhir.', status: 'review', votes: 9 },
    { board: 0, title: 'Diskon otomatis untuk member', body: 'Member dapat potongan 5% tanpa input manual.', status: 'planned', votes: 27 },
    { board: 1, title: 'Aplikasi keluar sendiri saat sinkron offline', body: 'Terjadi di HP Android 10 setelah 2 jam offline.', status: 'review', votes: 6, source: 'widget' },
    { board: 0, title: 'Kirim struk ke WhatsApp pembeli', body: 'Struk digital lewat WA, tanpa kertas.', status: 'review', votes: 3 },
  ],
  collections: ['Stok & produk', 'Tagihan & langganan'],
  articles: [
    { collection: 'Mulai', title: 'Menghubungkan printer struk', summary: 'Printer USB dan jaringan, ukuran kertas 58 mm atau 80 mm.', helpful: [31, 4],
      body: 'Buka **Pengaturan**, lalu **Perangkat**, lalu **Printer**.\n\n## Printer yang didukung\nSaat ini printer USB dan printer jaringan didukung. Printer Bluetooth sedang dikerjakan.\n\n## Uji cetak\nTekan **Uji cetak** untuk memastikan ukuran kertas sudah benar (58 mm atau 80 mm).' },
    { collection: 'Stok & produk', title: 'Mencatat retur barang', summary: 'Retur dari pelanggan dan barang rusak.', helpful: [18, 2],
      body: 'Buka **Transaksi**, pilih struk, lalu tekan **Retur**.\n\n## Stok setelah retur\nBarang yang diretur kembali ke stok secara otomatis. Pilih "Barang rusak" agar tidak kembali ke stok.' },
    { collection: 'Stok & produk', title: 'Impor produk dari Excel', summary: 'Templat, kolom yang diisi, dan batas baris.', helpful: [40, 6],
      body: 'Unduh templat dari menu **Produk**, lalu **Impor**.\n\n## Kolom\n- Nama\n- Harga\n- Stok\n- Barcode\n\nSatu file paling banyak 5 000 baris.' },
    { collection: 'Tagihan & langganan', title: 'Mengubah paket langganan', helpful: [12, 3], ai: false,
      body: 'Pemilik toko dapat mengubah paket di **Akun**, lalu **Langganan**.\n\nPerubahan berlaku pada periode tagihan berikutnya.' },
    { collection: 'Mulai', title: 'Menambah kasir kedua', draft: true, body: 'Draf: tulis langkah menambah akun kasir dan membatasi aksesnya.' },
  ],
  releases: [{ version: 'Versi 2.14', title: 'Retur barang kembali ke stok', body: 'Retur dari pelanggan sekarang **menambah** stok, dan ada pilihan "Barang rusak" agar tidak kembali ke stok.',
    posts: ['Stok minus setelah retur barang'] }] },
  { slug: 'tumpiru', name: 'Tumpiru', color: '#1f5f8b', posts: [
    { board: 0, title: 'Reservasi meja lewat link WhatsApp', body: 'Pelanggan pilih jam dan jumlah orang dari link yang kami bagikan.', status: 'planned', votes: 22 },
    { board: 0, title: 'Struk dapur terpisah per stasiun', body: 'Minuman ke bar, makanan ke dapur.', status: 'progress', votes: 17, source: 'widget' },
    { board: 1, title: 'Menu habis masih bisa dipesan lewat QR meja', body: 'Sudah ditandai habis tapi pelanggan tetap bisa pesan.', status: 'review', votes: 8 },
    { board: 0, title: 'Pajak restoran 10% otomatis', body: 'PB1 dihitung otomatis di struk.', status: 'done', votes: 14, team: 'Sudah tersedia sejak versi 1.8.' },
  ],
  collections: ['Pesanan & meja'],
  articles: [
    { collection: 'Pesanan & meja', title: 'Pesanan lewat QR meja', helpful: [9, 1], body: 'Cetak QR tiap meja dari menu **Meja**, lalu **Cetak QR**.\n\nPesanan dari QR masuk ke layar kasir dan dapur.' },
    { collection: 'Pesanan & meja', title: 'Membagi tagihan (split bill)', helpful: [15, 2], body: 'Buka pesanan meja, tekan **Bagi tagihan**.\n\nPilih item untuk tiap orang, atau bagi rata.' },
    { collection: 'Mulai', title: 'Menandai menu habis', helpful: [4, 3], body: 'Buka **Menu**, geser tombol **Tersedia**.\n\nMenu yang habis tidak tampil di kasir.' },
  ],
  releases: [{ version: 'Versi 1.8', title: 'Pajak restoran otomatis', body: 'PB1 10% sekarang dihitung otomatis dan tampil terpisah di struk.', posts: ['Pajak restoran 10% otomatis'] }] },
]

const login = await call('/api/auth/login', 'POST', { username: USER, password: PASSWORD })
if (login.status !== 200 || !cookie) throw new Error(`Login gagal: ${JSON.stringify(login.data)}`)

const existing = await ok<{ id: number; slug: string }[]>('/api/admin/feedback/products')
for (const seed of PRODUCTS) {
  let product = existing.find(item => item.slug === seed.slug)
  if (!product) product = await ok('/api/admin/feedback/products', 'POST', { name: seed.name, slug: seed.slug, color: seed.color })
  const id = product!.id
  await seedPosts(seed, id)
  await seedArticles(seed, id)
  await seedReleases(seed, id)
  await seedConversations(seed, id)
}

async function seedPosts(seed: (typeof PRODUCTS)[number], id: number) {
  if ((await ok<{ posts: unknown[] }>(`/api/feedback/posts?productId=${id}`)).posts.length) { console.log(`${seed.slug}: sudah ada masukan, dilewati.`); return }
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

async function seedArticles(seed: (typeof PRODUCTS)[number], id: number) {
  const center = await ok<{ collections: { id: number; name: string }[]; articles: unknown[] }>(`/api/feedback/help?productId=${id}`)
  if (center.articles.length) { console.log(`${seed.slug}: sudah ada artikel, dilewati.`); return }
  const collections = new Map(center.collections.map(item => [item.name, item.id]))
  for (const name of seed.collections) {
    if (!collections.has(name)) collections.set(name, (await ok<{ id: number }>('/api/feedback/help/collections', 'POST', { productId: id, name })).id)
  }
  for (const item of seed.articles) {
    const article = await ok<{ id: number }>('/api/feedback/help/articles', 'POST', {
      productId: id, collectionId: collections.get(item.collection), title: item.title, summary: item.summary ?? '', body: item.body,
      status: item.draft ? 'draft' : 'published', aiAllowed: item.ai ?? true,
    })
    const [yes, no] = item.helpful ?? [0, 0]
    for (let i = 0; i < yes + no; i++) await ok(`/api/feedback/v/${seed.slug}/articles/${article.id}/helpful`, 'POST', { helpful: i < yes }, guest())
  }
  console.log(`${seed.slug}: ${seed.articles.length} artikel dibuat.`)
}

async function seedReleases(seed: (typeof PRODUCTS)[number], id: number) {
  if ((await ok<unknown[]>(`/api/feedback/changelog?productId=${id}`)).length) { console.log(`${seed.slug}: sudah ada catatan rilis, dilewati.`); return }
  for (const item of seed.releases) {
    const postIds: number[] = []
    for (const title of item.posts) {
      const { posts } = await ok<{ posts: { id: number; title: string }[] }>(`/api/feedback/posts?productId=${id}&q=${encodeURIComponent(title)}`)
      const post = posts.find(candidate => candidate.title === title)
      if (post) postIds.push(post.id)
    }
    const entry = await ok<{ id: number }>('/api/feedback/changelog', 'POST', { productId: id, version: item.version, title: item.title, body: item.body, postIds })
    await ok(`/api/admin/feedback/changelog/${entry.id}/publish`, 'POST', { productId: id, markDone: true })
  }
  console.log(`${seed.slug}: ${seed.releases.length} catatan rilis diterbitkan.`)
}

async function seedConversations(seed: (typeof PRODUCTS)[number], id: number) {
  const product = (await ok<{ id: number; widget_domains: string; ai_enabled: boolean }[]>('/api/admin/feedback/products')).find(item => item.id === id)!
  if (!product.widget_domains.trim()) await ok(`/api/admin/feedback/products/${id}`, 'PUT', { widgetDomains: WIDGET_DOMAINS[seed.slug] })
  if ((await ok<{ items: unknown[] }>(`/api/feedback/inbox?productId=${id}&filter=all`)).items.length) { console.log(`${seed.slug}: sudah ada percakapan, dilewati.`); return }
  // The seed plays both sides itself: with a provider set, the AI would answer (and call that provider) meanwhile.
  if (product.ai_enabled) await ok(`/api/admin/feedback/products/${id}`, 'PUT', { aiEnabled: false })
  try { await playConversations(seed) } finally { if (product.ai_enabled) await ok(`/api/admin/feedback/products/${id}`, 'PUT', { aiEnabled: true }) }
}

async function playConversations(seed: (typeof PRODUCTS)[number]) {
  const items = CONVERSATIONS[seed.slug] ?? []
  for (const item of items) {
    const visitor = guest()
    const clientId = () => crypto.randomUUID().replace(/-/g, '')
    const [first, ...rest] = item.messages
    const { conversation } = await ok<{ conversation: { id: number } }>(`/api/feedback/v/${seed.slug}/conversations`, 'POST',
      { body: first, clientId: clientId(), pageUrl: `https://app.${seed.slug}.example${item.page}`, pageTitle: seed.name }, visitor)
    for (const body of rest) await ok(`/api/feedback/v/${seed.slug}/conversations/${conversation.id}/messages`, 'POST', { body, clientId: clientId() }, visitor)
    if (item.note) await ok(`/api/feedback/conversations/${conversation.id}/messages`, 'POST', { body: item.note, clientId: clientId(), internal: true })
    for (const body of item.replies ?? []) await ok(`/api/feedback/conversations/${conversation.id}/messages`, 'POST', { body, clientId: clientId() })
    if (item.end === 'closed') await ok(`/api/feedback/conversations/${conversation.id}/close`, 'POST')
    if (item.end === 'snoozed') await ok(`/api/feedback/conversations/${conversation.id}/snooze`, 'POST', { until: Date.now() + 24 * 60 * 60 * 1000 })
  }
  console.log(`${seed.slug}: ${items.length} percakapan dibuat.`)
}

export {}
