// Prototype data, roles, and domain rules (../SPEC.md), kept in localStorage so an action on one page shows on the
// others. "Reset data" in the prototype bar restores the seed. Prototype only: the real rules run in the Durable
// Object. People and questions are fictional. Bump the version in KEY when the seed's shape changes.
(() => {
const KEY = 'urunjawab-proto-v1'
const BASE = Date.parse('2026-12-24T10:00:00+07:00')
const HOUR = 3600e3
const ago = (hours) => new Date(BASE - hours * HOUR).toISOString()

/** The app around the pages: its name, roles (the viewer switch), and sidebar (assets/shell.js). */
window.PROTO = {
  app: { name: 'UrunJawab', tagline: 'Pengembang web Indonesia', home: 'situs-beranda.html' },
  roles: [
    { id: 'pengunjung', label: 'Pengunjung', userId: null, href: 'situs-beranda.html', user: { name: 'Pengunjung', detail: 'Belum masuk' } },
    { id: 'baru', label: 'Anggota baru (Dewi)', userId: 4, user: { name: 'Dewi Lestari', detail: 'Belum disetujui' } },
    { id: 'anggota', label: 'Anggota (Budi)', userId: 3, user: { name: 'Budi Santoso', detail: 'Anggota' } },
    { id: 'penjaga', label: 'Anggota tingkat 4 (Hendra)', userId: 5, user: { name: 'Hendra Wijaya', detail: 'Anggota' } },
    { id: 'moderator', label: 'Moderator (Ratna)', userId: 2, user: { name: 'Ratna Prameswari', detail: 'Moderator' } },
    { id: 'admin', label: 'Admin', userId: 1, user: { name: 'Admin Utama', detail: 'Admin' } },
  ],
  nav: [
    { label: null, items: [
      { id: 'notifikasi', label: 'Notifikasi', icon: 'bell', href: 'app-notifikasi.html', count: () => S.unread() },
      { id: 'tulisan', label: 'Tulisan saya', icon: 'file-text', href: 'app-tulisan.html' },
      { id: 'profil', label: 'Profil publik', icon: 'circle-user', href: 'app-profil.html' },
    ] },
    { label: 'Moderasi', roles: ['moderator', 'admin'], items: [
      { id: 'moderasi', label: 'Antrean & laporan', icon: 'shield-check', href: 'app-moderasi.html', count: () => S.waiting().length + S.openReports().length },
      { id: 'tag', label: 'Tag', icon: 'tags', href: 'app-tag.html' },
    ] },
    { label: 'Pengelolaan', roles: ['admin'], items: [
      { id: 'ringkasan', label: 'Ringkasan', icon: 'layout-dashboard', href: 'admin-ringkasan.html' },
      { id: 'moderator', label: 'Moderator', icon: 'user-cog', href: 'admin-moderator.html' },
    ] },
    { label: 'Sistem', roles: ['admin'], items: [
      { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: 'admin-pengaturan.html' },
    ] },
  ],
}

const code = (lang, text) => '```' + lang + '\n' + text + '\n```'

function seed() {
  // `up` and `down` are votes of people outside the prototype; `votes` holds those of its own accounts.
  const post = (id, kind, authorId, hours, up, down, body, more = {}) => ({ id, kind, authorId, body, status: 'published', up, down, votes: {}, createdAt: ago(hours), updatedAt: ago(hours), ...more })
  const q = (id, authorId, hours, up, down, title, tags, body, more) => post(id, 'question', authorId, hours, up, down, body, { title, tags, acceptedId: null, closed: null, duplicateOf: null, ...more })
  const a = (id, questionId, authorId, hours, up, down, body, more) => post(id, 'answer', authorId, hours, up, down, body, { questionId, ...more })
  return {
    tick: 0,
    settings: { reputation: true, l2: 50, l3: 250, l4: 1000, google: true, turnstile: false },
    // `base` stands for points earned on posts that the prototype does not show.
    users: [
      { id: 1, name: 'Admin Utama', handle: 'admin-utama', bio: '', joined: ago(9000), base: 0, approved: true, moderator: false, admin: true },
      { id: 2, name: 'Ratna Prameswari', handle: 'ratna-prameswari', bio: 'Mengurus komunitas ini sejak awal. Sehari-hari menulis backend.', joined: ago(8000), base: 620, approved: true, moderator: true },
      { id: 3, name: 'Budi Santoso', handle: 'budi-santoso', bio: 'Belajar JavaScript sambil membangun aplikasi kasir untuk warung keluarga.', joined: ago(1500), base: 0, approved: true, moderator: false },
      { id: 4, name: 'Dewi Lestari', handle: 'dewi-lestari', bio: '', joined: ago(30), base: 0, approved: false, moderator: false },
      { id: 5, name: 'Hendra Wijaya', handle: 'hendra-wijaya', bio: 'Pengembang web di Semarang. Senang membahas database dan performa.', joined: ago(7000), base: 1100, approved: true, moderator: false },
      { id: 6, name: 'Sari Wulandari', handle: 'sari-wulandari', bio: 'Frontend dan aksesibilitas.', joined: ago(4000), base: 210, approved: true, moderator: false },
      { id: 7, name: 'Agus Pranoto', handle: 'agus-pranoto', bio: '', joined: ago(9), base: 0, approved: false, moderator: false },
    ],
    tags: [
      { slug: 'javascript', description: 'Bahasa JavaScript di browser maupun server.' },
      { slug: 'css', description: 'Tata letak, warna, dan tampilan halaman.' },
      { slug: 'api', description: 'Membuat dan memanggil API lewat HTTP.' },
      { slug: 'sqlite', description: 'Database SQLite: query, index, dan migrasi.' },
      { slug: 'html', description: 'Struktur halaman dan form.' },
      { slug: 'keamanan', description: 'Login, token, dan perlindungan data.' },
      { slug: 'performa', description: '' },
      { slug: 'js', description: '' },
    ],
    posts: [
      q(1, 3, 52, 14, 1, 'Kenapa fetch ke API saya kena error CORS padahal di Postman berhasil?', ['javascript', 'api'],
        `Saya memanggil API dari halaman di \`http://localhost:5173\`. Di Postman datanya muncul, tetapi di browser selalu gagal dengan pesan ini:\n\n${code('', "Access to fetch at 'https://api.contoh.test/produk' from origin\n'http://localhost:5173' has been blocked by CORS policy")}\n\nKode pemanggilnya sederhana:\n\n${code('js', "const response = await fetch('https://api.contoh.test/produk')\nconst produk = await response.json()")}\n\nApa yang harus diubah, di sisi browser atau di server?`, { acceptedId: 11, updatedAt: ago(50) }),
      a(11, 1, 5, 51, 21, 0, `Yang harus diubah adalah **server**. CORS adalah aturan browser: halaman dari satu alamat hanya boleh membaca jawaban alamat lain kalau server itu mengizinkan. Postman bukan browser, jadi aturan itu tidak berlaku di sana.\n\nTambahkan header ini pada jawaban API:\n\n${code('http', 'Access-Control-Allow-Origin: http://localhost:5173')}\n\nKalau permintaannya memakai header sendiri atau metode selain GET dan POST biasa, server juga harus menjawab permintaan \`OPTIONS\` yang dikirim browser lebih dulu.`),
      a(12, 1, 6, 49, 6, 0, 'Selama pengembangan, kamu juga bisa memakai proxy di server pengembangan, jadi browser melihat API seolah berada di alamat yang sama. Ini hanya untuk komputer sendiri; di produksi tetap perlu header CORS seperti jawaban di atas.'),
      q(2, 6, 28, 5, 0, 'Cara membulatkan angka ke ribuan terdekat di JavaScript', ['javascript'],
        'Harga hasil perhitungan diskon sering keluar seperti `18437`. Saya ingin menampilkannya sebagai `18000` atau `18500`. Adakah cara yang rapi tanpa pustaka tambahan?'),
      a(21, 2, 3, 27, 8, 0, `Bagi dulu, bulatkan, lalu kalikan lagi:\n\n${code('js', "const bulatkan = (nilai, kelipatan) =>\n  Math.round(nilai / kelipatan) * kelipatan\n\nbulatkan(18437, 1000) // 18000\nbulatkan(18437, 500)  // 18500")}`),
      a(22, 2, null, 20, 0, 3, 'Pakai Excel saja lebih gampang.'),
      q(3, null, 900, 42, 2, 'Apa beda flexbox dan grid, dan kapan memakai yang mana?', ['css'],
        'Keduanya bisa membuat kolom. Saya bingung memilih saat menyusun halaman daftar produk dan bilah navigasi.', { acceptedId: 31 }),
      a(31, 3, 6, 890, 35, 0, 'Flexbox mengatur **satu arah**: baris atau kolom. Grid mengatur **dua arah sekaligus**.\n\n- Bilah navigasi, deretan tombol: flexbox.\n- Daftar kartu produk yang harus lurus ke bawah dan ke samping: grid.\n\nKeduanya boleh dicampur. Grid untuk kerangka halaman, flexbox di dalam tiap kartu.'),
      q(4, 5, 6, 4, 0, 'Index SQLite tidak dipakai saat LIKE diawali tanda persen', ['sqlite', 'performa'],
        `Tabel produk saya berisi 80 ribu baris. Query ini selalu membaca seluruh tabel walaupun kolom \`nama\` sudah punya index:\n\n${code('sql', "SELECT id, nama FROM produk WHERE nama LIKE '%kopi%';")}\n\nApakah harus pindah ke FTS5, atau masih ada cara lain?`),
      q(5, 3, 75, 9, 0, 'Tanggal mundur satu hari setelah disimpan sebagai ISO string', ['javascript'],
        'Pengguna memilih 17 Agustus di form, tetapi yang tersimpan `2026-08-16T17:00:00.000Z`. Kenapa bisa mundur, dan bagaimana menyimpannya dengan benar?'),
      a(51, 5, 5, 74, 12, 0, '`toISOString()` selalu memakai UTC. Tengah malam di WIB adalah pukul 17.00 UTC hari sebelumnya.\n\nKalau yang penting hanya tanggalnya, simpan teks `2026-08-17` langsung dari input dan jangan ubah menjadi `Date`.'),
      q(6, 6, 200, 18, 0, 'Bagaimana cara menyimpan token login dengan aman di aplikasi web?', ['keamanan', 'api'],
        'Banyak contoh menyimpan token di `localStorage`. Apakah itu aman, atau lebih baik memakai cookie?', { acceptedId: 61 }),
      a(61, 6, 2, 198, 16, 0, 'Pakai cookie `HttpOnly`, `Secure`, dan `SameSite=Lax`. Skrip di halaman tidak bisa membacanya, jadi satu celah XSS tidak langsung membocorkan token. Isi `localStorage` bisa dibaca semua skrip di halaman itu.'),
      q(7, 6, 15, 1, 0, 'API menolak permintaan dari localhost dengan pesan CORS', ['api'],
        'Saat aplikasi dijalankan di komputer sendiri, semua permintaan ke API ditolak browser. Setelah dipasang di hosting tidak masalah.', { closed: 'duplicate', duplicateOf: 1 }),
      q(8, 6, 3, 2, 0, 'Isi form hilang saat halaman dimuat ulang', ['html', 'js'],
        'Pengguna sering tidak sengaja memuat ulang halaman ketika mengisi form panjang. Bagaimana cara menyimpan isinya sementara?'),
      q(9, 4, 2, 0, 0, 'Tombol simpan terkirim dua kali saat koneksi lambat', ['javascript', 'html'],
        'Kalau internet sedang lambat, pembeli menekan tombol simpan berkali-kali dan pesanannya jadi ganda. Cukupkah tombolnya dimatikan, atau server juga harus menjaga?', { status: 'pending' }),
      a(41, 4, 7, 1, 0, 0, 'Kunjungi toko kami untuk jasa optimasi database termurah: https://promo.contoh.test', { status: 'pending' }),
      a(81, 8, 4, 2.5, 0, 0, 'Saya juga mengalami hal yang sama, ada yang tahu?', { status: 'rejected', reason: 'Ini belum berupa jawaban. Kalau punya masalah yang sama, beri suara naik pada pertanyaannya.' }),
    ],
    comments: [
      { id: 1, postId: 1, authorId: 6, body: 'Servernya milik sendiri atau pihak lain?', createdAt: ago(51.8) },
      { id: 2, postId: 1, authorId: 3, body: '@sari-wulandari milik sendiri, pakai Express.', createdAt: ago(51.6) },
      { id: 3, postId: 11, authorId: 3, body: 'Berhasil setelah header ditambahkan di server. Terima kasih!', createdAt: ago(50) },
      { id: 4, postId: 31, authorId: null, body: 'Penjelasan paling singkat yang pernah saya baca soal ini.', createdAt: ago(800) },
      { id: 5, postId: 3, authorId: 5, body: 'Follow akun saya untuk tips CSS tiap hari ya', createdAt: ago(5) },
    ],
    revisions: [
      { postId: 1, editorId: 5, title: 'fetch error cors tolong', tags: ['javascript'], body: 'Saya memanggil API dari localhost. Di Postman datanya muncul, tetapi di browser selalu gagal. Apa yang harus diubah?', at: ago(50) },
    ],
    reports: [
      { id: 1, postId: null, commentId: 5, reporterId: 6, reason: 'spam', note: 'Promosi akun pribadi.', status: 'open', at: ago(4) },
      { id: 2, postId: 22, commentId: null, reporterId: 3, reason: 'not_answer', note: '', status: 'open', at: ago(12) },
    ],
    notifications: [
      { userId: 3, kind: 'answer', postId: 51, actorId: 5, at: ago(74), read: true },
      { userId: 3, kind: 'edited', postId: 1, actorId: 5, at: ago(50), read: true },
      { userId: 3, kind: 'mention', postId: 1, actorId: 6, at: ago(7), read: false },
      { userId: 3, kind: 'comment', postId: 21, actorId: 6, at: ago(4), read: false },
      { userId: 4, kind: 'rejected', postId: 81, actorId: 2, at: ago(1.5), read: false },
      { userId: 5, kind: 'accepted', postId: 11, actorId: 3, at: ago(50), read: true },
    ],
    next: 100,
  }
}

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.posts) return v } catch {} return seed() }
const db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {} } catch { return {} } })()
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))

const fail = (message) => { throw new Error(message) }
/** The prototype's clock: one minute later after each action. */
const now = () => new Date(BASE + ++db.tick * 60e3).toISOString()
const byId = (list, id) => list.find((x) => x.id === Number(id))
const length = (text, min, max, message) => { const value = String(text ?? '').trim(); if (value.length < min || value.length > max) fail(message); return value }
const nf = (n) => Number(n).toLocaleString('id-ID')

const LEVELS = [null, 'Warga', 'Aktif', 'Tepercaya', 'Penjaga']
const REASONS = { spam: 'Spam atau promosi', abusive: 'Kasar atau menyerang', not_answer: 'Bukan jawaban', duplicate: 'Duplikat', other: 'Lainnya' }
const CLOSE_REASONS = { duplicate: 'Duplikat pertanyaan lain', off_topic: 'Di luar topik komunitas', unclear: 'Belum cukup jelas' }

const me = () => byId(db.users, PROTO.roles.find((r) => r.id === S.role)?.userId)
const isMod = (user = me()) => Boolean(user && (user.moderator || user.admin))
const approved = (user = me()) => Boolean(user && (user.approved || isMod(user)))
const score = (post) => post.up - post.down + Object.values(post.votes).reduce((sum, v) => sum + v, 0)
const answersOf = (id) => db.posts.filter((p) => p.kind === 'answer' && p.questionId === Number(id))
const published = (id) => answersOf(id).filter((p) => p.status === 'published')
const questionOf = (post) => post.kind === 'question' ? post : byId(db.posts, post.questionId)

/** SPEC section 8: derived here from the votes; the server keeps the same number on the profile. */
function points(user) {
  let sum = user.base
  for (const p of db.posts) {
    if (p.authorId !== user.id || p.status !== 'published') continue
    const votes = Object.values(p.votes)
    sum += (p.up + votes.filter((v) => v > 0).length) * (p.kind === 'question' ? 5 : 10) - (p.down + votes.filter((v) => v < 0).length) * 2
    if (p.kind === 'answer') { const q = questionOf(p); if (q.acceptedId === p.id && q.authorId !== user.id) sum += 15 }
  }
  return Math.max(0, sum)
}
const level = (user) => { const n = points(user), s = db.settings; return n >= s.l4 ? 4 : n >= s.l3 ? 3 : n >= s.l2 ? 2 : 1 }
/** Whether the viewer has a right that a level unlocks. With reputation off: 2 is for everyone, 3 and 4 for moderators. */
const has = (needed) => isMod() || (approved() && (db.settings.reputation ? level(me()) >= needed : needed <= 2))

const visible = (post) => Boolean(post) && (post.status === 'published' || isMod() || (post.status !== 'deleted' && me() && post.authorId === me().id))
const notify = (userId, kind, postId) => { if (userId && userId !== me()?.id) db.notifications.push({ userId, kind, postId, actorId: me()?.id ?? null, at: now(), read: false }) }
const signedIn = () => me() ?? fail('Masuk dulu untuk melanjutkan.')
const needApproval = () => { signedIn(); if (!approved()) fail('Kamu bisa berkomentar dan memberi suara setelah tulisan pertamamu disetujui.') }
const needMod = () => { if (!isMod()) fail('Tidak ditemukan.') }
const find = (id) => { const post = byId(db.posts, id); return visible(post) ? post : fail('Tulisan tidak ditemukan.') }
const words = (text) => [...new Set(String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])]
const listed = () => db.posts.filter((p) => p.kind === 'question' && p.status === 'published')

function cleanTags(tags) {
  const list = [...new Set(tags.map((t) => t.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean))]
  if (list.length < 1 || list.length > 5) fail('Pilih 1 sampai 5 tag.')
  for (const tag of list) if (!db.tags.some((t) => t.slug === tag) && !has(2)) fail(`Tag "${tag}" belum ada. Pilih tag yang tersedia.`)
  return list
}
const addTags = (list) => { for (const slug of list) if (!db.tags.some((t) => t.slug === slug)) db.tags.push({ slug, description: '' }) }
const status = () => {
  if (approved()) return 'published'
  if (db.posts.filter((p) => p.authorId === me().id && p.status === 'pending').length >= 3) fail('Tunggu tulisanmu yang lain ditinjau dulu.')
  return 'pending'
}
const questionInput = (input) => ({
  title: length(input.title, 15, 150, 'Judul harus 15–150 karakter.'),
  body: length(input.body, 20, 20000, 'Isi pertanyaan harus 20–20.000 karakter.'),
  tags: cleanTags(input.tags),
})
const announce = (answer) => { const q = questionOf(answer); notify(q.authorId, 'answer', answer.id) }

window.S = {
  db, save, me, isMod, approved, score, points, level, has, visible, published, answersOf, questionOf, LEVELS, REASONS, CLOSE_REASONS, nf,
  today: '2026-12-24',
  reset() { [KEY, KEY + '-ui'].forEach((k) => localStorage.removeItem(k)); location.reload() },
  get role() { return ui.role ?? PROTO.roles[0].id }, set role(r) { ui.role = r; saveUi() },
  post: (id) => byId(db.posts, id),
  user: (id) => byId(db.users, id),
  comments: (postId) => db.comments.filter((c) => c.postId === postId && !c.deleted),
  unread: () => db.notifications.filter((n) => n.userId === me()?.id && !n.read).length,
  waiting: () => db.posts.filter((p) => p.status === 'pending').sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)),
  openReports: () => db.reports.filter((r) => r.status === 'open'),
  tagCount: (slug) => listed().filter((q) => q.tags.includes(slug)).length,

  /** How long ago, as the app shows it. */
  ago(iso) {
    const minutes = Math.max(0, Math.round((BASE + db.tick * 60e3 - Date.parse(iso)) / 60e3))
    if (minutes < 1) return 'baru saja'
    if (minutes < 60) return `${minutes} menit lalu`
    if (minutes < 1440) return `${Math.floor(minutes / 60)} jam lalu`
    if (minutes < 1440 * 7) return `${Math.floor(minutes / 1440)} hari lalu`
    return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
  },
  hot: (q) => (Date.parse(q.createdAt) - Date.parse('2026-01-01')) / 864e5 + 2 * Math.log2(1 + Math.max(score(q), 0) + 2 * published(q.id).length),
  /** The list of `/`, a tag, or a search. */
  questions({ sort = 'terbaru', tag, q } = {}) {
    let list = listed()
    if (tag) list = list.filter((x) => x.tags.includes(tag))
    if (q) {
      const terms = words(q)
      list = !terms.length ? [] : list.filter((x) => {
        const all = [x.title, x.body, ...published(x.id).map((a) => a.body)].join(' ').toLowerCase()
        return terms.every((t) => (t.length < 3 ? x.title.toLowerCase() : all).includes(t))
      })
    }
    if (sort === 'belum') list = list.filter((x) => !x.closed && !published(x.id).length)
    return list.sort(sort === 'ramai' ? (a, b) => S.hot(b) - S.hot(a) : (a, b) => b.createdAt.localeCompare(a.createdAt))
  },
  similar(title) {
    const terms = words(title).filter((w) => w.length >= 4)
    if (title.trim().length < 10) return []
    return listed().map((q) => ({ q, hits: terms.filter((t) => `${q.title} ${q.body}`.toLowerCase().includes(t)).length }))
      .filter((x) => x.hits >= Math.min(2, terms.length) && x.hits).sort((a, b) => b.hits - a.hits).slice(0, 5).map((x) => x.q)
  },
  /** Accepted first, then most votes, then oldest. Waiting and deleted answers only for those who may see them. */
  answers(q) { return answersOf(q.id).filter(visible).sort((a, b) => (b.id === q.acceptedId) - (a.id === q.acceptedId) || score(b) - score(a) || a.createdAt.localeCompare(b.createdAt)) },

  // Rules (SPEC sections 5 to 9). Each throws the message the API would answer.
  ask(input) {
    signedIn()
    const clean = questionInput(input), state = status(), at = now()
    addTags(clean.tags)
    const post = { id: db.next++, kind: 'question', authorId: me().id, ...clean, status: state, up: 0, down: 0, votes: {}, acceptedId: null, closed: null, duplicateOf: null, createdAt: at, updatedAt: at }
    db.posts.push(post); save()
    return post
  },
  answer(questionId, body) {
    signedIn()
    const q = find(questionId)
    if (q.closed) fail('Pertanyaan ini sudah ditutup.')
    if (answersOf(q.id).some((a) => a.authorId === me().id && ['published', 'pending'].includes(a.status))) fail('Kamu sudah menjawab pertanyaan ini. Sunting jawabanmu yang ada.')
    const text = length(body, 20, 20000, 'Jawaban harus 20–20.000 karakter.'), state = status(), at = now()
    const post = { id: db.next++, kind: 'answer', questionId: q.id, authorId: me().id, body: text, status: state, up: 0, down: 0, votes: {}, createdAt: at, updatedAt: at }
    db.posts.push(post)
    if (state === 'published') announce(post)
    save()
    return post
  },
  canEdit: (post) => Boolean(me()) && post.status !== 'deleted' && (isMod() || (post.authorId === me().id ? approved() || post.status !== 'published' : post.status === 'published' && has(3))),
  edit(id, input) {
    signedIn()
    const post = find(id)
    if (!S.canEdit(post)) fail('Tulisan tidak ditemukan.')
    const own = post.authorId === me().id
    const clean = post.kind === 'question' ? questionInput(input) : { body: length(input.body, 20, 20000, 'Jawaban harus 20–20.000 karakter.') }
    if (own && post.status === 'rejected') { post.status = status(); post.reason = undefined }
    const at = now()
    if (post.status === 'published' && !(own && Date.parse(at) - Date.parse(post.updatedAt) <= 5 * 60e3)) db.revisions.push({ postId: post.id, editorId: me().id, title: post.title, tags: post.tags, body: post.body, at })
    if (clean.tags) addTags(clean.tags)
    Object.assign(post, clean, { updatedAt: at, editedBy: me().id })
    if (!own) notify(post.authorId, 'edited', post.id)
    save()
    return post
  },
  comment(postId, body) {
    needApproval()
    const post = find(postId), text = length(body, 2, 600, 'Komentar harus 2–600 karakter.')
    db.comments.push({ id: db.next++, postId: post.id, authorId: me().id, body: text, createdAt: now() })
    notify(post.authorId, 'comment', post.id)
    for (const handle of [...new Set([...text.matchAll(/@([a-z0-9-]+)/g)].map((m) => m[1]))].slice(0, 5)) {
      const user = db.users.find((u) => u.handle === handle)
      if (user && user.id !== post.authorId) notify(user.id, 'mention', post.id)
    }
    save()
  },
  removeComment(id) { const c = byId(db.comments, id); if (!isMod() && c.authorId !== me()?.id) fail('Komentar tidak ditemukan.'); c.deleted = true; save() },
  vote(postId, value) {
    needApproval()
    const post = find(postId)
    if (post.status !== 'published') fail('Tulisan tidak ditemukan.')
    if (post.authorId === me().id) fail('Kamu tidak bisa memberi suara pada tulisanmu sendiri.')
    if (value < 0 && post.votes[me().id] !== -1 && !has(2)) fail(`Kamu perlu ${nf(db.settings.l2)} poin untuk memberi suara turun.`)
    if (post.votes[me().id] === value) delete post.votes[me().id]; else post.votes[me().id] = value
    save()
  },
  accept(answerId) {
    signedIn()
    const post = find(answerId), q = questionOf(post)
    if (q.authorId !== me().id || post.status !== 'published') fail('Tulisan tidak ditemukan.')
    q.acceptedId = q.acceptedId === post.id ? null : post.id
    if (q.acceptedId) notify(post.authorId, 'accepted', post.id)
    save()
  },
  remove(id) {
    signedIn()
    const post = find(id)
    if (!isMod()) {
      if (post.authorId !== me().id) fail('Tulisan tidak ditemukan.')
      if (post.kind === 'question' && published(post.id).length) fail('Pertanyaan yang sudah dijawab tidak bisa dihapus.')
      if (post.kind === 'answer' && questionOf(post).acceptedId === post.id) fail('Jawaban yang diterima tidak bisa dihapus.')
    }
    if (post.kind === 'answer' && questionOf(post).acceptedId === post.id) questionOf(post).acceptedId = null
    post.status = 'deleted'; post.updatedAt = now(); save()
  },
  restore(id) { needMod(); byId(db.posts, id).status = 'published'; save() },
  approve(id) {
    needMod()
    const post = byId(db.posts, id), author = S.user(post.authorId)
    post.status = 'published'; if (author) author.approved = true
    notify(post.authorId, 'approved', post.id)
    if (post.kind === 'answer') announce(post)
    save()
  },
  reject(id, reason) {
    needMod()
    const text = length(reason, 5, 300, 'Tulis alasan penolakan.'), post = byId(db.posts, id)
    post.status = 'rejected'; post.reason = text
    notify(post.authorId, 'rejected', post.id); save()
  },
  withdraw(userId) { needMod(); const user = S.user(userId); if (isMod(user)) fail('Moderator selalu disetujui.'); user.approved = false; save() },
  report(target, reason, note) {
    signedIn()
    if (!REASONS[reason]) fail('Pilih alasan laporan.')
    if (db.reports.some((r) => r.status === 'open' && r.reporterId === me().id && r.postId === (target.postId ?? null) && r.commentId === (target.commentId ?? null))) fail('Kamu sudah melaporkan ini.')
    db.reports.push({ id: db.next++, postId: target.postId ?? null, commentId: target.commentId ?? null, reporterId: me().id, reason, note: String(note ?? '').trim().slice(0, 300), status: 'open', at: now() }); save()
  },
  resolve(id, remove) {
    needMod()
    const report = byId(db.reports, id)
    if (remove) report.commentId ? S.removeComment(report.commentId) : S.remove(report.postId)
    for (const r of db.reports) if (r.status === 'open' && r.postId === report.postId && r.commentId === report.commentId) r.status = remove ? 'handled' : 'dismissed'
    save()
  },
  close(id, reason, other) {
    if (!has(4)) fail('Tulisan tidak ditemukan.')
    const q = find(id)
    if (!CLOSE_REASONS[reason]) fail('Pilih alasan menutup.')
    const target = reason === 'duplicate' ? byId(db.posts, other) : null
    if (reason === 'duplicate' && (!target || target.id === q.id || target.kind !== 'question' || target.status !== 'published')) fail('Pilih pertanyaan lain yang sama.')
    q.closed = reason; q.duplicateOf = target?.id ?? null; save()
  },
  reopen(id) { if (!has(4)) fail('Tulisan tidak ditemukan.'); const q = find(id); q.closed = null; q.duplicateOf = null; save() },
  saveTag(slug, name, description) {
    needMod()
    const next = length(name, 2, 35, 'Nama tag harus 2–35 karakter.').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    if (next !== slug && db.tags.some((t) => t.slug === next)) fail('Nama tag sudah dipakai. Gabungkan kalau maksudnya sama.')
    const tag = db.tags.find((t) => t.slug === slug)
    tag.slug = next; tag.description = String(description).trim().slice(0, 500)
    for (const p of db.posts) if (p.tags) p.tags = p.tags.map((t) => t === slug ? next : t)
    save()
  },
  mergeTag(from, to) {
    needMod()
    if (!to || from === to) fail('Pilih tag tujuan.')
    for (const p of db.posts) if (p.tags?.includes(from)) p.tags = [...new Set(p.tags.map((t) => t === from ? to : t))]
    db.tags = db.tags.filter((t) => t.slug !== from); save()
  },
  removeTag(slug) { needMod(); if (db.posts.some((p) => p.tags?.includes(slug))) fail('Tag masih dipakai pertanyaan.'); db.tags = db.tags.filter((t) => t.slug !== slug); save() },
  setModerator(id, on) { if (!me()?.admin) fail('Tidak ditemukan.'); S.user(id).moderator = on; save() },
  saveSettings(input) {
    const [l2, l3, l4] = [input.l2, input.l3, input.l4].map(Number)
    if (!(l2 > 0 && l2 < l3 && l3 < l4)) fail('Ambang tingkat harus berurutan naik.')
    Object.assign(db.settings, { reputation: input.reputation, turnstile: input.turnstile, l2, l3, l4 }); save()
  },
  saveBio(text) { signedIn().bio = length(text, 0, 300, 'Bio paling banyak 300 karakter.'); save() },
  readAll() { for (const n of db.notifications) if (n.userId === me()?.id) n.read = true; save() },
}
})()
