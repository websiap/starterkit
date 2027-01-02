// The owner screens' shared part: made-up data in localStorage ("Kopi Lereng", a fictional roastery), icons, dialogs,
// the media picker, drag ordering, and the simple-mode sidebar. Nothing here is loaded from outside.
(() => {
const KEY = 'cms-owner-v1'
const ME = 'Nur Aisyah'
const OTHER = 'Raka Pratama'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const uid = (p) => p + Math.random().toString(36).slice(2, 8)
const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
const safeUrl = (u) => typeof u === 'string' && u.length <= 2000 && (/^(https?:\/\/|mailto:|tel:)/i.test(u) || /^\/(?!\/)[^\s\\]*$/.test(u))

// Placeholder photos: SVG gradients, so the prototype works offline and shows no real product.
const photo = (a, b) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="560" cy="210" r="90" fill="#fff" opacity=".25"/><path d="M0 470 220 300l150 110 130-90 300 190v90H0Z" fill="#000" opacity=".18"/></svg>`)

// Built-in content types (SPEC §5). Types the owner makes live in the data (S.types); TYPES mirrors them (syncTypes).
const TYPES = {
  artikel: { label: 'Artikel', one: 'artikel', prefix: 'posts/', icon: 'news', list: 'posts', listLabel: 'Daftar artikel' },
  halaman: { label: 'Halaman', one: 'halaman', prefix: '', icon: 'file' },
  kategori: { label: 'Kategori', one: 'kategori', prefix: 'kategori/', icon: 'tag' },
}
const BUILTIN = Object.keys(TYPES)

const field = (name, type, label, extra = {}) => ({ name, type, label, help: '', required: false, public: true, ...extra })
const builtinTypes = () => ({
  artikel: { label: 'Artikel', one: 'artikel', icon: 'news', titleField: 'judul', page: { address: 'posts', nested: false }, rev: 1, fields: [
    field('judul', 'text', 'Judul', { required: true, locked: true }),
    field('ringkasan', 'textarea', 'Ringkasan', { maxLength: 300, locked: true }),
    field('isi', 'markdown', 'Isi', { required: true, locked: true }),
    field('kategori', 'relation', 'Kategori', { target: 'kategori', onDelete: 'clear', locked: true }),
    field('sampul', 'image', 'Gambar sampul', { locked: true }),
  ] },
  halaman: { label: 'Halaman', one: 'halaman', icon: 'file', titleField: 'judul', page: { address: '', nested: true }, rev: 1, fields: [
    field('judul', 'text', 'Judul', { required: true, locked: true }),
    field('isi', 'markdown', 'Isi', { required: true, locked: true }),
  ] },
  kategori: { label: 'Kategori', one: 'kategori', icon: 'tag', titleField: 'nama', page: { address: 'kategori', nested: false }, rev: 1, fields: [
    field('nama', 'text', 'Nama', { required: true, maxLength: 80, locked: true }),
    field('deskripsi', 'textarea', 'Deskripsi', { locked: true }),
  ] },
})
const sampleTypes = () => ({
  produk: { label: 'Produk', one: 'produk', icon: 'box', titleField: 'judul', page: { address: 'katalog', nested: false }, rev: 1, fields: [
    field('judul', 'text', 'Nama', { required: true }),
    field('harga', 'text', 'Harga (Rp)', { help: 'Tulis angkanya saja.' }),
    field('cover', 'image', 'Foto produk'),
    field('foto_lain', 'gallery', 'Foto lainnya'),
    field('varian', 'repeater', 'Varian', { noun: 'varian', fields: [
      field('ukuran', 'text', 'Ukuran', { required: true }), field('harga', 'text', 'Harga (Rp)'), field('stok', 'integer', 'Stok'),
    ] }),
    field('tautan', 'link', 'Beli di toko online'),
    field('isi', 'markdown', 'Deskripsi'),
  ] },
  acara: { label: 'Acara', one: 'acara', icon: 'calendar', titleField: 'judul', page: null, rev: 1, fields: [
    field('judul', 'text', 'Nama acara', { required: true }),
    field('tanggal', 'date', 'Tanggal'),
    field('tempat', 'text', 'Tempat'),
    field('isi', 'markdown', 'Keterangan'),
  ] },
})

const block = (type, data) => ({ id: uid('b'), type, hidden: false, data })

/** A page written before blocks, as a page of one text block. The same entry always gets the same block ID. */
function toBlocks(data, id) {
  if (data.blocks !== undefined) return data
  const { isi, ...rest } = data
  return { ...rest, blocks: isi ? [{ id: `teks${id}`, type: 'teks', hidden: false, data: { judul: '', isi } }] : [] }
}

function seed(empty) {
  const base = {
    v: 3, builtin: builtinTypes(), types: {}, advanced: false, tz: 'WIB', next: 100,
    site: { name: 'Kopi Lereng', accent: '#8a4b2a', font: 'sans', footer: 'Disangrai di Sleman sejak 2019.', wa: '6281200000000', email: 'halo@kopilereng.example', address: 'Jl. Kaliurang Km 7, Sleman', instagram: 'https://instagram.com/kopilereng.example', facebook: '', tiktok: '' },
    home: { kind: 'list', type: 'artikel' },
    menus: { header: [], footer: [] },
    media: [], entries: [],
  }
  if (empty) return base
  base.types = sampleTypes()
  base.media = [
    { id: 'm1', name: 'kebun-gayo.jpg', alt: 'Kebun kopi di Gayo', url: photo('#14532d', '#a3c585') },
    { id: 'm2', name: 'seduh-v60.jpg', alt: 'Menyeduh dengan V60', url: photo('#5b2c1a', '#e0b084') },
    { id: 'm3', name: 'biji-sangrai.jpg', alt: 'Biji kopi sangrai', url: photo('#2b1a12', '#8a5a3b') },
    { id: 'm4', name: 'kedai.jpg', alt: 'Suasana kedai', url: photo('#1e3a5f', '#93c5d9') },
    { id: 'm5', name: 'kemasan.jpg', alt: 'Kemasan kopi', url: photo('#7c2d12', '#fbbf77') },
    { id: 'm6', name: 'jemur-biji.jpg', alt: 'Menjemur biji kopi', url: photo('#3f6212', '#fde68a') },
    { id: 'm7', name: 'mesin-sangrai.jpg', alt: 'Mesin sangrai', url: photo('#374151', '#d1d5db') },
    { id: 'm8', name: 'seduh-tubruk.jpg', alt: 'Kopi tubruk', url: photo('#431407', '#c2410c') },
    { id: 'm9', name: 'tim-sangrai.jpg', alt: 'Tim penyangrai', url: photo('#134e4a', '#99f6e4') },
  ]
  const entry = (id, type, data, { at, live = true, change } = {}) => {
    const full = { judul: '', alamat: slugify(data.judul), deskripsi: '', noindex: false, bagikan: null, cover: null, ...data }
    const draft = change ? { ...full, ...change } : full
    const history = [{ at, by: ME, what: live ? 'Diterbitkan' : 'Draf disimpan', data: structuredClone(full) }]
    if (change) history.push({ at: '2026-12-30T07:15:00Z', by: OTHER, what: 'Draf disimpan', data: structuredClone(draft) })
    return { id, type, draft, live: live ? full : null, publishedAt: live ? at : null, updatedAt: history.at(-1).at, updatedBy: history.at(-1).by, seq: history.length, history }
  }
  base.entries = [
    entry(1, 'kategori', { judul: 'Cerita kebun', ringkasan: 'Dari petani dan kebun mitra.' }, { at: '2026-11-10T01:00:00Z' }),
    entry(2, 'kategori', { judul: 'Cara seduh', ringkasan: 'Resep dan teknik di rumah.' }, { at: '2026-11-10T01:02:00Z' }),
    entry(11, 'artikel', { judul: 'Panen pertama dari kebun mitra di Gayo', ringkasan: 'Tiga hari di Takengon bersama kelompok tani.', cover: 'm1', kategori: 1, isi: '<p>Musim ini kami ikut <strong>memetik</strong> bersama petani.</p><h2>Apa yang kami bawa pulang</h2><ul><li>Dua varietas</li><li>Satu proses baru</li></ul><p><img data-media="m3" alt="Biji kopi sangrai"></p>' }, { at: '2026-11-20T02:00:00Z' }),
    entry(12, 'artikel', { judul: 'Resep V60 untuk pagi yang buru-buru', ringkasan: 'Lima menit, 15 gram kopi, satu cangkir yang konsisten.', cover: 'm2', kategori: 2, isi: '<p>Pakai rasio <strong>1:15</strong>.</p><ol><li>Panaskan air</li><li>Basahi kopi</li><li>Tuang perlahan</li></ol>' }, { at: '2026-12-02T02:00:00Z', change: { ringkasan: 'Lima menit dan satu cangkir yang konsisten.' } }),
    entry(13, 'artikel', { judul: 'Jam buka selama libur akhir tahun', ringkasan: '', cover: null, kategori: null, isi: '<p>Kedai tutup tanggal 1 Januari.</p>' }, { at: '2026-12-28T03:00:00Z', live: false }),
    entry(21, 'halaman', { judul: 'Tentang kami', alamat: 'tentang', parent: null, blocks: [
      block('hero', { judul: 'Kopi dari lereng, untuk meja Anda', teks: 'Kami menyangrai biji dari kebun kecil di Indonesia.', tombol: 'Lihat produk', tautan: '/katalog', gambar: 'm1' }),
      block('gambarteks', { gambar: 'm3', judul: 'Disangrai setiap pekan', teks: 'Supaya yang sampai ke Anda selalu segar.', posisi: 'kiri' }),
      block('testimoni', { judul: 'Kata pelanggan', items: [{ nama: 'Sari', kutipan: 'Aromanya enak sekali.', peran: 'Pelanggan' }, { nama: 'Budi', kutipan: 'Pengirimannya cepat.', peran: 'Pemilik kafe' }] }),
      block('faq', { judul: 'Tanya jawab', items: [{ tanya: 'Bisa kirim ke luar Jawa?', jawab: 'Bisa, dengan ekspedisi.' }] }),
      block('wa', { tombol: 'Pesan lewat WhatsApp', nomor: '6281200000000', pesan: 'Halo, saya mau pesan kopi.' }),
    ] }, { at: '2026-11-11T02:00:00Z' }),
    entry(22, 'halaman', { judul: 'Tim kami', alamat: 'tim', parent: 21, blocks: [block('teks', { judul: '', isi: '<p>Kami berlima: dua penyangrai, dua barista, dan satu orang yang mengurus semuanya.</p>' })] }, { at: '2026-11-11T02:10:00Z' }),
    entry(23, 'halaman', { judul: 'Grosir untuk kafe', alamat: 'grosir', parent: null, blocks: [] }, { at: '2026-11-25T07:00:00Z', live: false }),
    entry(24, 'halaman', { judul: 'Cara pemesanan', alamat: 'cara-pemesanan', parent: null, isi: '<p>Pesanan kami terima setiap hari lewat WhatsApp atau surel. Kopi disangrai setiap <strong>Senin</strong> dan <strong>Kamis</strong>, lalu dikirim keesokan harinya.</p><h2>Langkah memesan</h2><ol><li>Pilih kopi dan ukuran kemasan.</li><li>Kirim nama, alamat lengkap, dan nomor yang bisa dihubungi.</li><li>Tunggu rincian biaya beserta ongkos kirim.</li><li>Bayar, lalu kirim bukti transfer.</li></ol><h2>Pengiriman</h2><p>Untuk wilayah Sleman dan Kota Yogyakarta kami antar sendiri. Di luar itu kami memakai ekspedisi, biasanya sampai dalam dua sampai empat hari.</p><p><img data-media="m5" alt="Kemasan kopi"></p><h3>Pesanan kafe dan kantor</h3><p>Pesanan di atas 5 kg per bulan mendapat harga grosir dan jadwal kirim tetap. Ceritakan kebutuhan Anda, kami bantu memilih profil sangrai.</p><blockquote>Kopi paling enak diminum dalam tiga minggu setelah disangrai.</blockquote><h2>Kalau ada masalah</h2><p>Kemasan rusak atau isi tidak sesuai kami ganti. Hubungi kami paling lambat tiga hari setelah paket diterima.</p>' }, { at: '2026-11-18T02:00:00Z' }),
    entry(25, 'halaman', { judul: 'Kopi Lereng untuk kafe', alamat: 'untuk-kafe', parent: null, blocks: [
      block('hero', { judul: 'Kopi segar untuk kafe Anda', teks: 'Disangrai sesuai jadwal Anda, dikirim setiap pekan.', tombol: 'Lihat harga', tautan: '/untuk-kafe', gambar: 'm7' }),
      block('teks', { judul: 'Bagaimana kami bekerja', isi: '<p>Kami menyangrai dalam jumlah kecil supaya rasa tetap <strong>konsisten</strong> dari pekan ke pekan.</p><ul><li>Contoh gratis untuk kafe baru</li><li>Jadwal kirim tetap</li></ul>' }),
      block('gambarteks', { gambar: 'm6', alt: '', judul: 'Langsung dari kebun mitra', teks: 'Kami membeli dari kelompok tani di Gayo, Toraja, dan lereng Merapi.', posisi: 'kanan' }),
      block('galeri', { judul: 'Dari kebun sampai cangkir', items: [{ gambar: 'm1', keterangan: 'Kebun mitra' }, { gambar: 'm6', keterangan: 'Penjemuran' }, { gambar: 'm7', keterangan: 'Sangrai' }, { gambar: 'm2', keterangan: 'Seduh' }, { gambar: 'm4', keterangan: 'Kedai' }, { gambar: 'm5', keterangan: 'Siap kirim' }] }),
      block('keunggulan', { judul: 'Kenapa memilih kami', items: [{ judul: 'Selalu segar', teks: 'Tidak ada stok lama. Disangrai setelah dipesan.', gambar: 'm3' }, { judul: 'Bisa disesuaikan', teks: 'Profil sangrai mengikuti mesin dan menu Anda.', gambar: 'm7' }, { judul: 'Dibantu dari awal', teks: 'Kami datang untuk melatih barista Anda.', gambar: 'm9' }] }),
      block('testimoni', { judul: 'Kata pemilik kafe', items: [{ nama: 'Budi Santoso', kutipan: 'Pengirimannya tidak pernah meleset.', peran: 'Kedai Pagi' }, { nama: 'Ratna Dewi', kutipan: 'Pelanggan kami bertanya kopinya dari mana.', peran: 'Warung Teduh' }] }),
      block('faq', { judul: 'Tanya jawab', items: [{ tanya: 'Berapa pesanan paling sedikit?', jawab: '5 kg per bulan.' }, { tanya: 'Apakah boleh coba dulu?', jawab: 'Boleh. Kami kirim contoh 200 gram tanpa biaya.' }] }),
      block('harga', { judul: 'Harga grosir', catatan: 'Harga belum termasuk ongkos kirim.', tombol: 'Minta contoh', tautan: 'https://wa.me/6281200000000', items: [{ nama: 'Rumahan', harga: 'Rp 320.000 / kg', isi: 'Campuran harian\nKirim 2 kali sebulan', unggulan: false }, { nama: 'Kafe', harga: 'Rp 285.000 / kg', isi: 'Profil sangrai sendiri\nKirim setiap pekan\nPelatihan barista', unggulan: true }, { nama: 'Kantor', harga: 'Rp 300.000 / kg', isi: 'Sudah digiling\nKirim sebulan sekali', unggulan: false }] }),
      block('terbaru', { judul: 'Cerita terbaru', jenis: 'artikel', jumlah: '3', semua: true }),
      block('ajakan', { judul: 'Mau mencoba dulu?', teks: 'Contoh 200 gram kami kirim gratis untuk kafe baru.', tombol: 'Minta contoh', tautan: 'https://wa.me/6281200000000' }),
      block('wa', { tombol: 'Tanya lewat WhatsApp', nomor: '6281200000000', pesan: 'Halo, saya mau tanya harga grosir.' }),
      block('peta', { judul: 'Datang ke tempat sangrai kami', alamat: '', tautan: '', gambar: 'm4' }),
      block('kontak', { judul: 'Hubungi kami', jam: 'Senin sampai Sabtu, 08.00 sampai 16.00 WIB', alamat: true, surel: true, wa: true, sosial: true }),
    ] }, { at: '2026-12-20T02:00:00Z' }),
    entry(31, 'produk', { judul: 'Gayo Wine Process', harga: '85000', cover: 'm5', foto_lain: ['m3', 'm6', 'm7'], tautan: 'https://toko.example/gayo', varian: [{ ukuran: '200 gram', harga: '85000', stok: 12 }, { ukuran: '500 gram', harga: '190000', stok: 4 }], isi: '<p>Fermentasi panjang. 200 gram.</p>' }, { at: '2026-11-12T02:00:00Z' }),
    entry(32, 'produk', { judul: 'Toraja Sapan', harga: '92000', cover: 'm3', varian: [{ ukuran: '200 gram', harga: '92000', stok: 7 }, { ukuran: '1 kg', harga: 'Hubungi kami' }], isi: '<p>Rempah dan karamel. 200 gram.</p>' }, { at: '2026-11-13T02:00:00Z', change: { harga: '95.000' } }),
    entry(33, 'produk', { judul: 'Paket hadiah', harga: 'Hubungi kami', cover: 'm4', isi: '<p>Tiga kemasan kecil dalam satu kotak.</p>' }, { at: '2026-11-15T02:00:00Z' }),
  ]
  const item = (label, target, children = []) => ({ id: uid('n'), label, target, children })
  base.menus = {
    header: [
      item('Artikel', { kind: 'list', type: 'artikel' }),
      item('Produk', { kind: 'list', type: 'produk' }),
      item('Tentang', { kind: 'entry', id: 21 }, [item('Tim kami', { kind: 'entry', id: 22 }), item('Grosir', { kind: 'entry', id: 23 })]),
    ],
    footer: [item('Tentang kami', { kind: 'entry', id: 21 }), item('Instagram', { kind: 'url', url: 'https://instagram.com/kopilereng.example' })],
  }
  return base
}

let S
try { S = JSON.parse(localStorage.getItem(KEY)) } catch { S = null }
// A fresh start is stored at once, so every screen and tab sees the same block and menu IDs.
if (!S || S.v !== 3) {
  S = seed(false)
  try { localStorage.setItem(KEY, JSON.stringify(S)) } catch { /* save() reports a full or blocked store */ }
}
function syncTypes() {
  for (const id of Object.keys(TYPES)) if (!BUILTIN.includes(id)) delete TYPES[id]
  for (const [id, t] of Object.entries(S.types)) {
    TYPES[id] = { label: t.label, one: t.one, icon: t.icon, custom: true, prefix: t.page ? t.page.address + '/' : null,
      ...(t.page ? { list: t.page.address, listLabel: `Daftar ${t.label.toLowerCase()}` } : {}) }
  }
}
syncTypes()
const save = () => {
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true } catch { toast('Penyimpanan peramban penuh. Data contoh tidak tersimpan.', 'error'); return false }
}

const db = {
  get S() { return S },
  save,
  /** Reads what another tab wrote. */
  reload() { try { const next = JSON.parse(localStorage.getItem(KEY)); if (next?.v === 3) { S = next; syncTypes() } } catch { /* keep what we have */ } },
  reset(empty = false) { S = seed(empty); syncTypes(); save() },
  entries: (type) => S.entries.filter((e) => e.type === type),
  entry: (id) => S.entries.find((e) => e.id === +id),
  media: (id) => S.media.find((m) => m.id === id),
  mediaUses(id) {
    const text = (d) => JSON.stringify(d ?? '')
    return S.entries.filter((e) => [e.draft, e.live].some((d) => d && (text(d).includes(`"${id}"`) || text(d).includes(`data-media=\\"${id}\\"`)))).length
  },
  title: (e) => e.draft[S.types[e.type]?.titleField || 'judul'] || `${TYPES[e.type].label} tanpa judul`,
  status: (e) => !e.live ? 'draft' : JSON.stringify(e.live) === JSON.stringify(e.draft) ? 'published' : 'changed',
  /** The address of an entry on the site, or null when its type has no page there. */
  path(e, which = 'draft') {
    const d = e[which] || e.draft, prefix = TYPES[e.type].prefix
    if (prefix === null) return null
    if (e.type !== 'halaman' && !S.types[e.type]?.page?.nested) return prefix + d.alamat
    const chain = [d.alamat]
    for (let p = d.parent, guard = 0; p && guard < 20; guard++) { const up = db.entry(p); if (!up) break; chain.unshift(up.draft.alamat); p = up.draft.parent }
    return prefix + chain.join('/')
  },
}

const STATUS = {
  draft: '<span class="badge">Draf</span>',
  published: '<span class="badge success">Terbit</span>',
  changed: '<span class="badge warning">Terbit · ada draf</span>',
}

const ZONES = { WIB: 'Asia/Jakarta', WITA: 'Asia/Makassar', WIT: 'Asia/Jayapura' }
const when = (iso) => iso ? `${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone: ZONES[S.tz] }).format(new Date(iso))} ${S.tz}` : ''
const day = (iso) => iso ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: ZONES[S.tz] }).format(new Date(iso)) : ''

const PATHS = {
  news: '<path d="M4 4h13v16H6a2 2 0 0 1-2-2Z"/><path d="M17 8h3v10a2 2 0 0 1-2 2M8 8h5M8 12h5M8 16h3"/>',
  file: '<path d="M6 2h8l4 4v16H6Z"/><path d="M14 2v4h4M9 13h6M9 17h6"/>',
  box: '<path d="M12 3 3 7.5v9L12 21l9-4.5v-9Z"/><path d="m3 7.5 9 4.5 9-4.5M12 12v9"/>',
  tag: '<path d="M3 3h8l10 10-8 8L3 11Z"/><path d="M7.5 7.5h.01"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  home: '<path d="m3 11 9-8 9 8M5 10v11h14V10"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-.8-1.5-.8-2.5S14 15 15 15h2a4 4 0 0 0 4-4c0-4.400-4-8-9-8Z"/><path d="M7.5 11h.01M10 7h.01M15 7h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.100-2.100"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 5a4 4 0 0 1 0 7M22 21a7 7 0 0 0-4-6"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 9v12"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  shapes: '<path d="M12 3 7.5 10h9Z"/><circle cx="7" cy="17" r="4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  grip: '<path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.5 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.800M6.600 6.600C3.800 8.500 2 12 2 12s4 7 10 7c1.600 0 3-.4 4.200-1"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 14h10l1-14M9 7V4h6v3"/>',
  edit: '<path d="M4 20h4L20 8l-4-4L4 16Z"/><path d="m14 6 4 4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M19 14v6H4V5h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  save: '<path d="M5 3h11l5 5v13H3V3Z"/><path d="M7 3v6h8M7 21v-7h10v7"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  panel: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.500 1.500M17.500 17.500 19 19M5 19l1.500-1.500M17.500 6.500 19 5"/>',
  bold: '<path d="M7 5h6a3.500 3.500 0 0 1 0 7H7Zm0 7h7a3.500 3.500 0 0 1 0 7H7Z"/>',
  italic: '<path d="M11 5h6M7 19h6M14 5l-4 14"/>',
  ul: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  ol: '<path d="M10 6h10M10 12h10M10 18h10M4 4h1v5M4 15h2v2l-2 2h2"/>',
  quote: '<path d="M10 7H5v6h5c0 2-1 3-3 4M20 7h-5v6h5c0 2-1 3-3 4"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M12 4v16"/>',
  indent: '<path d="M4 5h16M12 12h8M12 19h8M4 10l4 3.500L4 17"/>',
  outdent: '<path d="M4 5h16M12 12h8M12 19h8M8 10l-4 3.500L8 17"/>',
}
const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name] || ''}</svg>`

function toast(message, kind = 'success') {
  let box = document.getElementById('toasts')
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.setAttribute('role', 'status'); document.body.append(box) }
  const item = document.createElement('div')
  item.innerHTML = `${icon(kind === 'error' ? 'alert' : 'check')}<span>${esc(message)}</span>`
  box.append(item)
  setTimeout(() => item.remove(), 4000)
}

/**
 * A modal <dialog>: the browser keeps focus inside, closes it on Escape, and gives focus back. Resolves with the value of
 * the [data-value] button pressed (null when dismissed). `setup(dialog, done)` wires anything else.
 */
function dialog({ title, body, actions = [], wide = false, setup }) {
  return new Promise((resolve) => {
    const opener = document.activeElement
    const el = document.createElement('dialog')
    if (wide) el.className = 'wide'
    el.setAttribute('aria-labelledby', 'dlg-title')
    el.innerHTML = `<div class="stack"><h2 id="dlg-title">${esc(title)}</h2><div class="stack">${body}</div>
      <div class="row end">${actions.map((a) => `<button type="button" class="btn ${a.kind || 'outline'}" data-value="${a.value}">${esc(a.label)}</button>`).join('')}</div></div>`
    let result = null
    const done = (value) => { result = value; el.close() }
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-value]'); if (b) done(b.dataset.value) })
    el.addEventListener('close', () => { el.remove(); if (opener?.isConnected) opener.focus(); resolve(result) })
    document.body.append(el)
    setup?.(el, done)
    el.showModal()
  })
}
const confirmDialog = async ({ title, body, ok = 'Lanjutkan', danger = false }) =>
  (await dialog({ title, body, actions: [{ value: 'no', label: 'Batal' }, { value: 'yes', label: ok, kind: danger ? 'danger' : 'primary' }] })) === 'yes'

/** Reads a chosen image, made small enough to keep in localStorage. */
const readImage = (file) => new Promise((resolve, reject) => {
  if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)) return reject(new Error('Pilih berkas gambar: JPEG, PNG, WebP, GIF, atau AVIF.'))
  if (file.size > 5 * 1024 * 1024) return reject(new Error('Gambar lebih besar dari 5 MB.'))
  const url = URL.createObjectURL(file), img = new Image()
  img.onload = () => {
    const scale = Math.min(1, 480 / img.width), canvas = document.createElement('canvas')
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale)
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
    URL.revokeObjectURL(url); resolve(canvas.toDataURL('image/jpeg', 0.8))
  }
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Gambar tidak bisa dibaca.')) }
  img.src = url
})
async function addImage(file) {
  const url = await readImage(file)
  const item = { id: uid('m'), name: file.name, alt: '', url }
  S.media.unshift(item)
  if (!save()) { S.media.shift(); return null }
  return item
}

/** The media picker. Resolves with a media ID, or null. */
const pickImage = () => dialog({
  title: 'Pilih gambar', wide: true, actions: [{ value: '', label: 'Batal' }],
  body: `<label class="field"><span class="label">Unggah gambar baru</span><input type="file" class="input" accept="image/*"></label><div class="thumbs" data-grid></div>`,
  setup(el, done) {
    const grid = el.querySelector('[data-grid]')
    grid.innerHTML = S.media.length ? S.media.map((m) => `<button type="button" class="thumb" data-pick="${m.id}"><img src="${m.url}" alt=""><span>${esc(m.name)}</span></button>`).join('') : '<p class="muted">Belum ada gambar. Unggah gambar pertama di atas.</p>'
    grid.addEventListener('click', (e) => { const b = e.target.closest('[data-pick]'); if (b) done(b.dataset.pick) })
    el.querySelector('input').addEventListener('change', async (e) => {
      try { const item = await addImage(e.target.files[0]); if (item) done(item.id) } catch (error) { toast(error.message, 'error') }
    })
  },
}).then((id) => id || null)

/**
 * Drag ordering with a pointer, so it works with a mouse and a finger. Keyboard and phone users have the "Naik" and
 * "Turun" buttons. `list` holds [data-sort] items of one level; `onMove(from, to)` gets their indexes.
 */
function sortable(list, onMove) {
  list.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('[data-drag]')
    if (!handle || handle.closest('[data-list]') !== list) return
    const item = handle.closest('[data-sort]')
    const items = [...list.children].filter((c) => c.hasAttribute('data-sort'))
    const from = items.indexOf(item)
    let to = from, mark = null
    e.preventDefault()
    item.classList.add('dragging')
    const clear = () => mark?.classList.remove('drop-before', 'drop-after')
    const move = (ev) => {
      const over = items.find((c) => { const r = c.getBoundingClientRect(); return ev.clientY < r.bottom }) || items.at(-1)
      const r = over.getBoundingClientRect(), after = ev.clientY > r.top + r.height / 2
      clear(); mark = over; over.classList.add(after ? 'drop-after' : 'drop-before')
      to = items.indexOf(over) + (after ? 1 : 0)
      if (to > from) to -= 1
      if (ev.clientY < 90) scrollBy(0, -12); else if (ev.clientY > innerHeight - 60) scrollBy(0, 12)
    }
    const end = (ev) => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end)
      item.classList.remove('dragging'); clear()
      if (ev.type === 'pointerup' && to !== from) onMove(from, to)
    }
    addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  })
}
const moveIn = (array, from, to) => array.splice(to, 0, array.splice(from, 1)[0])

const legacyPages = () => db.entries('halaman').filter((e) => e.draft.blocks === undefined)
/** Turns every page written before blocks into one text block, draft and published, in one save (SPEC §7.4). */
async function upgradePages() {
  const pages = legacyPages()
  const ok = await confirmDialog({
    title: 'Susun halaman dengan blok?', ok: pages.length > 1 ? `Perbarui ${pages.length} halaman` : 'Perbarui halaman',
    body: `<p>Berlaku untuk semua halaman yang masih berupa tulisan:</p><ul>${pages.slice(0, 8).map((e) => `<li>${esc(db.title(e))}</li>`).join('')}</ul>${pages.length > 8 ? `<p class="muted">dan ${pages.length - 8} lagi.</p>` : ''}
      <ul><li>Tulisannya menjadi satu blok <strong>Teks</strong>.</li><li>Judul, alamat, dan letaknya tidak berubah.</li><li>Pengunjung melihat halaman yang sama.</li><li>Versi lama di riwayat tetap bisa dikembalikan.</li></ul>`,
  })
  if (!ok) return false
  for (const e of pages) {
    e.draft = toBlocks(e.draft, e.id)
    if (e.live) e.live = toBlocks(e.live, e.id)
    e.history.push({ at: new Date().toISOString(), by: ME, what: 'Disesuaikan karena halaman memakai blok', data: structuredClone(e.draft) })
    e.seq += 1
  }
  return save()
}

const starter = (label, name) => ({ label, icon: name, off: true })
const groups = () => [
  { label: 'Konten', items: [
    ...Object.entries(TYPES).map(([id, t]) => ({ id: 'type:' + id, label: t.label, icon: t.icon, href: `owner-content.html?type=${id}`, count: db.entries(id).length })),
    { id: 'media', label: 'Media', icon: 'image', href: 'owner-media.html', count: S.media.length },
    { id: 'jenis', label: 'Jenis konten', icon: 'shapes', href: 'owner-types.html' },
  ] },
  { label: 'Tampilan situs', items: [
    { id: 'menu', label: 'Menu', icon: 'menu', href: 'owner-menu.html' },
    { id: 'beranda', label: 'Beranda', icon: 'home', href: 'owner-home.html' },
    { id: 'tampilan', label: 'Tampilan', icon: 'palette', href: 'owner-look.html' },
  ] },
  { label: 'Kelola', items: [
    { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: 'owner-settings.html' },
    starter('Pengguna', 'users'), starter('Logo & aplikasi', 'image'), starter('Backup', 'save'),
  ] },
  ...(S.advanced ? [{ label: 'Mode lanjutan', items: [
    { id: 'tipe', label: 'Impor & ekspor jenis', icon: 'code', href: 'app-tipe.html' },
    { id: 'template', label: 'Template', icon: 'layout', href: 'app-template.html' },
    { id: 'rute', label: 'Alamat di situs', icon: 'link', href: 'app-rute.html' },
    { id: 'migrasi', label: 'Migrasi skema', icon: 'code', href: 'app-migrasi.html' },
  ] }] : []),
]

const sidebarHtml = (current) => `<a class="brand" href="index.html"><b>${esc((S.site.name || 'R')[0])}</b><span><strong>Ruang</strong><br><span class="small muted">${esc(S.site.name)}</span></span></a>
  <nav aria-label="Menu admin">${groups().map((g) => `<h2>${g.label}</h2><ul>${g.items.map((i) => `<li>${i.off
    ? `<span title="Layar starter, tidak dibuat di prototipe ini">${icon(i.icon)}${esc(i.label)}<span class="tag">starter</span></span>`
    : `<a href="${i.href}" ${i.id === current ? 'aria-current="page"' : ''}>${icon(i.icon)}<span>${esc(i.label)}</span>${i.count ? `<span class="count">${i.count}</span>` : ''}</a>`}</li>`).join('')}</ul>`).join('')}</nav>`

let current = ''
const paintSidebar = () => { document.getElementById('side').innerHTML = sidebarHtml(current) }

/** Builds the shell around <main id="page">. `crumbs` is a list of [label, href?]. */
function shell(id, crumbs) {
  current = id
  const page = document.getElementById('page')
  page.className = 'page'
  const frame = document.createElement('div')
  frame.className = 'frame'
  frame.innerHTML = `<header class="top"><button type="button" id="menu-btn" class="btn icon" aria-label="Buka menu" aria-expanded="false" aria-controls="side">${icon('panel')}</button>
    <div class="crumbs grow">${crumbs.map(([label, href]) => href ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`).join(' › ')}</div>
    <a class="btn outline sm" href="owner-site.html">${icon('external')}<span>Lihat situs</span></a>
    <button type="button" class="btn icon" id="theme" aria-label="Ganti tema terang atau gelap">${icon('sun')}</button></header>`
  page.before(frame)
  frame.append(page)
  frame.insertAdjacentHTML('beforebegin', '<aside id="side"></aside><div id="scrim" hidden></div>')
  paintSidebar()
  const side = document.getElementById('side'), scrim = document.getElementById('scrim'), button = document.getElementById('menu-btn')
  const open = (on) => {
    side.classList.toggle('open', on); scrim.hidden = !on; button.setAttribute('aria-expanded', String(on))
    if (on) setTimeout(() => side.querySelector('a').focus(), 160)
  }
  button.addEventListener('click', () => open(!side.classList.contains('open')))
  scrim.addEventListener('click', () => open(false))
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && side.classList.contains('open')) { open(false); button.focus() } })
  document.getElementById('theme').addEventListener('click', () => {
    const dark = document.documentElement.classList.toggle('dark')
    localStorage.setItem('cms-owner-theme', dark ? 'dark' : 'light')
  })
}

const theme = localStorage.getItem('cms-owner-theme')
if (theme === 'dark' || (!theme && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark')

window.O = { ME, OTHER, TYPES, syncTypes, field, STATUS, ZONES, db, esc, uid, slugify, safeUrl, when, day, icon, toast, dialog, confirmDialog, pickImage, addImage, sortable, moveIn, block, toBlocks, legacyPages, upgradePages, shell, paintSidebar }
})()
