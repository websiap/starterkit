// Made-up site for the CMS prototypes: "Kopi Lereng", a small roastery. No real business.
// This file plays the Durable Object: definitions, entries with revisions, media metadata, templates, route
// bindings, and migration drafts, plus the write rules from docs/cms/SPEC.md (schema checks, expectedRevision,
// slug scope, relation onDelete, children). State lives in sessionStorage so edits survive moving between pages.
(() => {
const NOW = '2026-11-29T09:30'
const ADMIN = 'Nur Aisyah', AGENT = 'Claude · MCP', OTHER = 'Raka Pratama'

// Limits Step 1.1 leaves open. Proposed values, shown in the prototype so they can be discussed.
const LIMITS = { fileBytes: 64 * 1024, fields: 50, options: 100, revisionBytes: 256 * 1024, text: [200, 2000], textarea: [2000, 20000], markdown: [20000, 100000], listItems: 48, depth: 8, nodes: 200, migrationEntries: 500 }
const RESERVED_FIELDS = ['id', 'slug', 'parent', 'status', 'revision', 'created_at', 'updated_at', 'published_at']
const RESERVED_SEGMENTS = ['app', 'admin', 'api', 'mcp', 'oauth', '.well-known', 'setup', 'masuk', 'media']
const FILE_ROUTES = ['/app', '/app/*', '/admin', '/admin/*', '/api/*', '/mcp', '/oauth/*', '/.well-known/*', '/setup', '/masuk', '/media/*']
const FIELD_PROPS = {
  text: ['maxLength', 'default'], textarea: ['maxLength', 'default'], markdown: ['maxLength'], integer: ['min', 'max', 'default'],
  boolean: ['default'], date: ['default'], select: ['options', 'default'], image: [], relation: ['target', 'onDelete'],
}
const FIELD_LABEL = { text: 'Teks', textarea: 'Teks panjang', markdown: 'Markdown', integer: 'Bilangan bulat', boolean: 'Ya/tidak', date: 'Tanggal', select: 'Pilihan', image: 'Gambar', relation: 'Relasi' }
const FIELD_ICON = { text: 'type', textarea: 'align-left', markdown: 'file-text', integer: 'hash', boolean: 'toggle-left', date: 'calendar', select: 'list', image: 'image', relation: 'link-2' }

// Placeholder photos: SVG gradients, so the prototype works offline and shows no real product.
const photo = (a, b, label) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><radialGradient id="r" cx=".7" cy=".3" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><rect width="800" height="600" fill="url(#g)"/><rect width="800" height="600" fill="url(#r)"/><ellipse cx="400" cy="330" rx="120" ry="160" fill="#000" fill-opacity=".18" transform="rotate(-25 400 330)"/><path d="M360 200 C420 280 380 380 440 460" stroke="#fff" stroke-opacity=".35" stroke-width="10" fill="none" stroke-linecap="round"/><text x="40" y="560" font-family="DM Sans,sans-serif" font-size="28" fill="#fff" fill-opacity=".85">${label}</text></svg>`)

const DEF = {
  kategori: { formatVersion: 1, id: 'kategori', label: 'Kategori', titleField: 'nama', fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, maxLength: 80 },
    { name: 'deskripsi', type: 'textarea', label: 'Deskripsi', public: true },
  ] },
  artikel: { formatVersion: 1, id: 'artikel', label: 'Artikel', titleField: 'judul', fields: [
    { name: 'judul', type: 'text', label: 'Judul', required: true, public: true, maxLength: 160 },
    { name: 'ringkasan', type: 'textarea', label: 'Ringkasan', public: true, maxLength: 300 },
    { name: 'sampul', type: 'image', label: 'Gambar sampul', public: true },
    { name: 'isi', type: 'markdown', label: 'Isi', required: true, public: true },
    { name: 'kategori', type: 'relation', label: 'Kategori', target: 'kategori', onDelete: 'clear', public: true },
    { name: 'tanggal', type: 'date', label: 'Tanggal terbit', public: true },
    { name: 'catatan_editor', type: 'textarea', label: 'Catatan editor (tidak tampil)' },
  ] },
  halaman: { formatVersion: 1, id: 'halaman', label: 'Halaman', titleField: 'judul', hierarchical: true, fields: [
    { name: 'judul', type: 'text', label: 'Judul', required: true, public: true, maxLength: 120 },
    { name: 'isi', type: 'markdown', label: 'Isi', public: true },
  ] },
  produk: { formatVersion: 1, id: 'produk', label: 'Produk', titleField: 'nama', fields: [
    { name: 'nama', type: 'text', label: 'Nama', required: true, public: true, maxLength: 120 },
    { name: 'harga', type: 'text', label: 'Harga', public: true, maxLength: 40 },
    { name: 'jenis', type: 'select', label: 'Jenis', options: ['Biji kopi', 'Kopi bubuk', 'Alat seduh'], default: 'Biji kopi', public: true },
    { name: 'foto', type: 'image', label: 'Foto produk', public: true },
    { name: 'deskripsi', type: 'markdown', label: 'Deskripsi', public: true },
    { name: 'tersedia', type: 'boolean', label: 'Tersedia', default: true, public: true },
    { name: 'kode_lama', type: 'text', label: 'Kode lama (POS)' },
    { name: 'stok', type: 'integer', label: 'Stok gudang', min: 0 },
  ] },
}

const media = [
  ['m1', 'gayo-wine.jpg', '#5b3a29', '#c2763d', 'Gayo Wine', 812_000],
  ['m2', 'kintamani-natural.jpg', '#7a2e1f', '#e0a15a', 'Kintamani Natural', 640_000],
  ['m3', 'toraja-sapan.jpg', '#2d2a26', '#8c6a4a', 'Toraja Sapan', 702_000],
  ['m4', 'v60-02.jpg', '#20333b', '#7fa7b0', 'V60 02', 455_000],
  ['m5', 'house-blend.jpg', '#3d2b1f', '#a8754a', 'House Blend', 590_000],
  ['m6', 'panen-gayo.jpg', '#2f4a2b', '#9cbf6a', 'Panen di Gayo', 1_230_000],
  ['m7', 'roasting.jpg', '#3a1f14', '#d56b32', 'Roasting', 980_000],
  ['m8', 'kedai.jpg', '#33302a', '#c9b48a', 'Kedai', 1_050_000],
  ['m9', 'draf-sampul.jpg', '#3b2f4a', '#b48ac9', 'Draf sampul', 380_000],
].map(([id, name, a, b, label, size], i) => ({ id, name, url: photo(a, b, label), alt: label, w: 1600, h: 1200, size, at: `2026-11-${String(10 + i).padStart(2, '0')}T10:0${i}`, by: ADMIN }))

// One entry: revisions in order; the last one is the working draft. `pub` names the published revision.
const E = (id, type, revs, pub) => ({
  id, type,
  revisions: revs.map((r, i) => ({ n: i + 1, slug: r.slug, parent: r.parent ?? null, data: r.data, schema: r.schema ?? 1, at: r.at, by: r.by || ADMIN, note: r.note || (i === 0 ? 'Dibuat' : 'Draf disimpan') })),
  publishedRev: pub ?? null,
  publishedAt: pub ? revs[pub - 1].at : null,
})
const P_ = (o) => ({ jenis: 'Biji kopi', tersedia: true, stok: 0, kode_lama: '', ...o })
const SEED = {
  types: Object.values(DEF).map((d) => ({ id: d.id, schemaVersion: d.id === 'produk' ? 3 : 1, builtin: d.id !== 'produk', definition: d,
    history: d.id === 'produk' ? [
      { v: 1, at: '2026-11-12T08:10', by: ADMIN, note: 'Impor produk.json', definition: { ...d, fields: d.fields.filter((f) => !['tersedia', 'stok'].includes(f.name)) } },
      { v: 2, at: '2026-11-14T13:22', by: ADMIN, note: 'Tambah field opsional “Tersedia”', definition: { ...d, fields: d.fields.filter((f) => f.name !== 'stok') } },
      { v: 3, at: '2026-11-20T16:05', by: ADMIN, note: 'Tambah field privat “Stok gudang”', definition: d },
    ] : [{ v: 1, at: '2026-11-10T07:00', by: 'Sistem', note: 'Tipe bawaan (migrasi cms_0004_builtin_types)', definition: d }] })),
  entries: [
    E(1, 'kategori', [{ slug: 'cerita-kebun', data: { nama: 'Cerita kebun', deskripsi: 'Dari petani dan kebun mitra.' }, at: '2026-11-10T08:00' }], 1),
    E(2, 'kategori', [{ slug: 'cara-seduh', data: { nama: 'Cara seduh', deskripsi: 'Resep dan teknik di rumah.' }, at: '2026-11-10T08:02' }], 1),
    E(3, 'kategori', [{ slug: 'kabar-kedai', data: { nama: 'Kabar kedai', deskripsi: '' }, at: '2026-11-10T08:03' }], 1),
    E(11, 'artikel', [
      { slug: 'panen-pertama-gayo', data: { judul: 'Panen pertama dari kebun mitra di Gayo', ringkasan: 'Tiga hari di Takengon bersama Pak Rahmat dan kelompok taninya.', sampul: 'm6', isi: 'Musim ini kami ikut **memetik ceri merah** di ketinggian 1.500 mdpl.\n\n## Kenapa hanya ceri merah?\n\nCeri yang matang penuh memberi rasa manis yang bersih. Petani memetik tiga kali dalam satu musim.\n\n- Fermentasi 36 jam\n- Dijemur di para-para\n- Kadar air akhir 11%\n\nBijinya sudah tersedia di [toko kami](/produk).', kategori: 1, tanggal: '2026-11-18', catatan_editor: 'Minta izin foto ke Pak Rahmat sebelum dipakai di Instagram.' }, at: '2026-11-18T09:00' },
    ], 1),
    E(12, 'artikel', [
      { slug: 'resep-v60-pagi', data: { judul: 'Resep V60 untuk pagi yang buru-buru', ringkasan: 'Lima menit, 15 gram kopi, satu cangkir yang konsisten.', sampul: 'm4', isi: 'Pakai rasio **1:15**: 15 gram kopi untuk 225 ml air 92°C.\n\n1. Bilas kertas filter\n2. Blooming 30 detik dengan 40 ml\n3. Tuang perlahan sampai 225 ml\n\nTotal waktu seduh sekitar 2 menit 45 detik.', kategori: 2, tanggal: '2026-11-21', catatan_editor: '' }, at: '2026-11-21T07:40' },
      { slug: 'resep-v60-pagi', data: { judul: 'Resep V60 untuk pagi yang buru-buru', ringkasan: 'Lima menit, 15 gram kopi, satu cangkir yang konsisten.', sampul: 'm4', isi: 'Pakai rasio **1:15**: 15 gram kopi untuk 225 ml air 92°C.\n\n1. Bilas kertas filter\n2. Blooming 30 detik dengan 40 ml\n3. Tuang perlahan sampai 225 ml\n4. Goyang dripper sekali agar rata\n\nTotal waktu seduh sekitar 2 menit 45 detik. Kalau terlalu pahit, giling lebih kasar.', kategori: 2, tanggal: '2026-11-21', catatan_editor: 'Tambah langkah 4 dari masukan pelanggan.' }, at: '2026-11-28T15:12', by: AGENT, note: 'Draf disimpan lewat MCP' },
    ], 1),
    E(13, 'artikel', [
      { slug: 'jam-buka-desember', data: { judul: 'Jam buka kedai selama Desember', ringkasan: 'Kedai tutup tanggal 25 dan 1 Januari.', sampul: 'm9', isi: 'Selama Desember kedai buka **08.00–21.00**.', kategori: 3, tanggal: '', catatan_editor: 'Tunggu konfirmasi jadwal shift.' }, at: '2026-11-27T11:00' },
    ], null),
    E(21, 'halaman', [{ slug: 'tentang', data: { judul: 'Tentang kami', isi: 'Kopi Lereng menyangrai biji dari kebun kecil di lereng gunung Indonesia sejak 2019.\n\nKami membeli langsung dari petani dan membayar di atas harga pasar.' }, at: '2026-11-10T09:00' }], 1),
    E(22, 'halaman', [{ slug: 'tim', parent: 21, data: { judul: 'Tim kami', isi: 'Kami berlima: dua roaster, dua barista, dan satu orang yang mengurus semuanya.' }, at: '2026-11-11T09:00' }], 1),
    E(23, 'halaman', [{ slug: 'kontak', data: { judul: 'Kontak', isi: 'Jl. Kaliurang Km 7, Sleman. WhatsApp 0812-0000-0000 (fiktif).' }, at: '2026-11-11T10:00' }], 1),
    E(24, 'halaman', [{ slug: 'grosir', data: { judul: 'Grosir untuk kafe', isi: 'Draf: harga grosir mulai 5 kg.' }, at: '2026-11-25T14:00' }], null),
    E(25, 'halaman', [{ slug: 'syarat', parent: 24, data: { judul: 'Syarat pemesanan grosir', isi: 'Minimal pesan 5 kg per jenis.' }, at: '2026-11-25T14:10' }], 1),
    E(41, 'produk', [
      { slug: 'gayo-wine', data: P_({ nama: 'Gayo Wine Process', harga: 'Rp 85.000', foto: 'm1', deskripsi: 'Proses **wine** dengan fermentasi panjang. Catatan rasa: anggur merah, cokelat hitam.\n\n200 gram, sangrai medium.', kode_lama: 'GW-200', stok: 34 }), at: '2026-11-12T09:00', schema: 1 },
      { slug: 'gayo-wine', data: P_({ nama: 'Gayo Wine Process', harga: '85rb', foto: 'm1', deskripsi: 'Proses **wine** dengan fermentasi panjang. Catatan rasa: anggur merah, cokelat hitam, sedikit rempah.\n\n200 gram, sangrai medium.', kode_lama: 'GW-200', stok: 31 }), at: '2026-11-26T10:20', schema: 3 },
    ], 1),
    E(42, 'produk', [{ slug: 'kintamani-natural', data: P_({ nama: 'Kintamani Natural', harga: 'Rp 78.000', foto: 'm2', deskripsi: 'Proses natural dari Bangli. Jeruk, gula aren, aftertaste panjang.', kode_lama: 'KN-200', stok: 18 }), at: '2026-11-12T09:05', schema: 1 }], 1),
    E(43, 'produk', [{ slug: 'toraja-sapan', data: P_({ nama: 'Toraja Sapan', harga: 'Rp. 92.000', foto: 'm3', deskripsi: 'Full wash dari Sapan. Body tebal, rempah, karamel.', kode_lama: 'TS-200', stok: 9 }), at: '2026-11-12T09:10', schema: 1 }], 1),
    E(44, 'produk', [{ slug: 'house-blend', data: P_({ nama: 'House Blend Lereng', harga: '65.000', jenis: 'Kopi bubuk', foto: 'm5', deskripsi: 'Campuran Gayo dan Toraja untuk susu.', kode_lama: 'HB-250', stok: 52 }), at: '2026-11-13T09:00', schema: 2 }], 1),
    E(45, 'produk', [{ slug: 'hario-v60', data: P_({ nama: 'Hario V60 02 Keramik', harga: 'hubungi kami', jenis: 'Alat seduh', foto: 'm4', deskripsi: 'Dripper keramik ukuran 02, untuk 1–4 cangkir.', kode_lama: '', stok: 4, tersedia: false }), at: '2026-11-14T09:00', schema: 2 }], 1),
    E(46, 'produk', [{ slug: 'sampler-nusantara', data: P_({ nama: 'Sampler Nusantara', harga: '', jenis: 'Biji kopi', foto: '', deskripsi: 'Empat kopi, masing-masing 50 gram.', kode_lama: '', stok: 0, tersedia: false }), at: '2026-11-27T16:00', schema: 3 }], null),
  ],
  media,
  templates: [],
  bindings: [
    { id: 'b1', pattern: '/', template: 'artikel-daftar', at: '2026-11-10T07:00', by: 'Sistem' },
    { id: 'b2', pattern: '/posts/:slug', template: 'artikel-detail', at: '2026-11-10T07:00', by: 'Sistem' },
    { id: 'b3', pattern: '/*path', template: 'halaman-detail', at: '2026-11-10T07:00', by: 'Sistem' },
    { id: 'b4', pattern: '/produk', template: 'produk-daftar', at: '2026-11-15T10:00', by: ADMIN },
    { id: 'b5', pattern: '/produk/:slug', template: 'produk-detail', at: '2026-11-15T10:00', by: ADMIN },
  ],
  migrations: [],
  mcp: [
    { at: '2026-11-28T15:12', client: 'Claude Desktop', tool: 'cms_save_entry_draft', summary: 'Artikel #12 “Resep V60…”, revisi 2' },
    { at: '2026-11-28T15:40', client: 'Claude Desktop', tool: 'cms_save_migration_draft', summary: 'Migrasi produk v3 → v4' },
    { at: '2026-11-28T15:41', client: 'Claude Desktop', tool: 'cms_dry_run_migration', summary: '1 harga gagal dikonversi' },
    { at: '2026-11-29T08:02', client: 'Claude Desktop', tool: 'cms_save_template_draft', summary: 'produk-detail, revisi 3' },
  ],
}

// Templates (SPEC §3). Revisions like entries; the last one is the draft.
const T = (id, type, view, revs, pub) => ({ id, type, view, revisions: revs.map((r, i) => ({ n: i + 1, layout: r.layout, at: r.at, by: r.by || ADMIN, note: r.note || (i === 0 ? 'Dibuat' : 'Draf disimpan') })), publishedRev: pub })
const card = (item) => ({ type: 'link', bind: { href: `${item}.url` }, children: [{ type: 'stack', props: { gap: 'sm' }, children: [
  { type: 'image', bind: { image: `${item}.foto` }, props: { ratio: '4:3', rounded: true } },
  { type: 'heading', bind: { text: `${item}.nama` }, props: { level: 3 } },
  { type: 'text', bind: { text: `${item}.harga` }, props: { tone: 'muted' } },
] }] })
SEED.templates = [
  T('artikel-daftar', 'artikel', 'list', [{ at: '2026-11-10T07:00', by: 'Sistem', layout: { type: 'section', props: { width: 'md' }, children: [
    { type: 'heading', props: { level: 1, text: 'Jurnal Kopi Lereng' } },
    { type: 'text', props: { tone: 'muted', text: 'Cerita dari kebun, sangrai, dan cangkir.' } },
    { type: 'list', bind: { items: 'items' }, props: { limit: 10, gap: 'lg' }, children: [{ type: 'link', bind: { href: 'item.url' }, children: [{ type: 'grid', props: { columns: 3, gap: 'md' }, children: [
      { type: 'image', bind: { image: 'item.sampul' }, props: { ratio: '4:3', rounded: true } },
      { type: 'stack', props: { gap: 'sm', span: 2 }, children: [
        { type: 'text', bind: { text: 'item.kategori' }, props: { tone: 'accent', size: 'sm' } },
        { type: 'heading', bind: { text: 'item.judul' }, props: { level: 2 } },
        { type: 'text', bind: { text: 'item.ringkasan' }, props: { tone: 'muted' } },
      ] },
    ] }] }] },
  ] } }], 1),
  T('artikel-detail', 'artikel', 'detail', [{ at: '2026-11-10T07:00', by: 'Sistem', layout: { type: 'section', props: { width: 'sm' }, children: [
    { type: 'link', bind: { href: 'entry.kategori', text: 'entry.kategori' }, props: { tone: 'accent' } },
    { type: 'heading', bind: { text: 'entry.judul' }, props: { level: 1 } },
    { type: 'text', bind: { text: 'entry.tanggal' }, props: { tone: 'muted', size: 'sm', format: 'date' } },
    { type: 'image', bind: { image: 'entry.sampul' }, props: { ratio: '16:9', rounded: true } },
    { type: 'markdown', bind: { source: 'entry.isi' } },
  ] } }], 1),
  T('halaman-detail', 'halaman', 'detail', [{ at: '2026-11-10T07:00', by: 'Sistem', layout: { type: 'section', props: { width: 'sm' }, children: [
    { type: 'breadcrumb', bind: { items: 'entry.ancestors' } },
    { type: 'heading', bind: { text: 'entry.judul' }, props: { level: 1 } },
    { type: 'markdown', bind: { source: 'entry.isi' } },
    { type: 'list', bind: { items: 'entry.children' }, props: { limit: 20, gap: 'sm' }, when: 'entry.children', children: [{ type: 'link', bind: { href: 'item.url', text: 'item.judul' } }] },
  ] } }], 1),
  T('produk-daftar', 'produk', 'list', [
    { at: '2026-11-15T10:00', layout: { type: 'section', props: { width: 'lg' }, children: [
      { type: 'heading', props: { level: 1, text: 'Toko' } },
      { type: 'list', bind: { items: 'items' }, props: { limit: 24, columns: 3, gap: 'lg' }, children: [card('item')] },
    ] } },
    { at: '2026-11-22T11:30', note: 'Empat kolom dan pengantar', layout: { type: 'section', props: { width: 'lg' }, children: [
      { type: 'heading', props: { level: 1, text: 'Toko' } },
      { type: 'text', props: { tone: 'muted', text: 'Disangrai setiap Senin dan Kamis, dikirim dari Sleman.' } },
      { type: 'list', bind: { items: 'items' }, props: { limit: 24, columns: 4, gap: 'md' }, children: [card('item')] },
    ] } },
  ], 2),
  T('produk-detail', 'produk', 'detail', [
    { at: '2026-11-15T10:00', layout: { type: 'section', props: { width: 'lg' }, children: [{ type: 'grid', props: { columns: 2, gap: 'lg' }, children: [
      { type: 'image', bind: { image: 'entry.foto' }, props: { ratio: '1:1', rounded: true } },
      { type: 'stack', props: { gap: 'md' }, children: [
        { type: 'text', bind: { text: 'entry.jenis' }, props: { tone: 'accent', size: 'sm' } },
        { type: 'heading', bind: { text: 'entry.nama' }, props: { level: 1 } },
        { type: 'text', bind: { text: 'entry.harga' }, props: { size: 'lg' } },
        { type: 'markdown', bind: { source: 'entry.deskripsi' } },
      ] },
    ] }] } },
    { at: '2026-11-22T11:35', layout: { type: 'section', props: { width: 'lg' }, children: [{ type: 'grid', props: { columns: 2, gap: 'lg' }, children: [
      { type: 'image', bind: { image: 'entry.foto' }, props: { ratio: '1:1', rounded: true } },
      { type: 'stack', props: { gap: 'md' }, children: [
        { type: 'text', bind: { text: 'entry.jenis' }, props: { tone: 'accent', size: 'sm' } },
        { type: 'heading', bind: { text: 'entry.nama' }, props: { level: 1 } },
        { type: 'text', bind: { text: 'entry.harga' }, props: { size: 'lg' } },
        { type: 'badge', bind: { show: 'entry.tersedia' }, props: { text: 'Tersedia', tone: 'success' } },
        { type: 'markdown', bind: { source: 'entry.deskripsi' } },
        { type: 'button', props: { text: 'Pesan lewat WhatsApp', href: 'https://wa.me/6281200000000' } },
      ] },
    ] }] } },
    { at: '2026-11-29T08:02', by: AGENT, note: 'Draf disimpan lewat MCP', layout: { type: 'section', props: { width: 'lg' }, children: [{ type: 'grid', props: { columns: 2, gap: 'lg' }, children: [
      { type: 'image', bind: { image: 'entry.foto' }, props: { ratio: '1:1', rounded: true } },
      { type: 'stack', props: { gap: 'md' }, children: [
        { type: 'text', bind: { text: 'entry.jenis' }, props: { tone: 'accent', size: 'sm' } },
        { type: 'heading', bind: { text: 'entry.nama' }, props: { level: 1 } },
        { type: 'text', bind: { text: 'entry.harga' }, props: { size: 'lg' } },
        { type: 'text', bind: { text: 'entry.stok' }, props: { tone: 'muted', size: 'sm' } },
        { type: 'badge', bind: { show: 'entry.tersedia' }, props: { text: 'Tersedia', tone: 'success' } },
        { type: 'markdown', bind: { source: 'entry.deskripsi' } },
        { type: 'button', props: { text: 'Pesan lewat WhatsApp', href: 'https://wa.me/6281200000000' } },
      ] },
    ] }] } },
  ], 2),
]

// Migration draft saved by an AI client through MCP (SPEC §1 "Schema migrations"): v3 → v4 of produk.
const v4 = { ...DEF.produk, titleField: 'judul', fields: DEF.produk.fields.filter((f) => f.name !== 'kode_lama').map((f) =>
  f.name === 'nama' ? { ...f, name: 'judul', label: 'Judul' } : f.name === 'harga' ? { name: 'harga', type: 'integer', label: 'Harga (Rp)', min: 0, public: true } : f) }
SEED.migrations = [{ id: 'mg1', type: 'produk', rev: 2, by: AGENT, at: '2026-11-28T15:40', updatedBy: AGENT, status: 'draft',
  doc: { formatVersion: 1, type: 'produk', baseSchemaVersion: 3, definition: v4,
    operations: [{ op: 'rename', from: 'nama', to: 'judul' }, { op: 'changeType', field: 'harga', to: 'integer', convert: 'digits' }, { op: 'remove', field: 'kode_lama' }],
    values: { 41: { draft: { harga: 85000 } } } } }]

const KEY = 'cms-proto-v1'
const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) } catch { return null } }
const S = load() || structuredClone(SEED)
const save = () => sessionStorage.setItem(KEY, JSON.stringify(S))
const reset = () => { sessionStorage.removeItem(KEY); Object.keys(localStorage).filter((k) => k.startsWith('cms-proto')).forEach((k) => localStorage.removeItem(k)) }
const now = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }
const who = () => window.ACC?.name || ADMIN

// ---- Content types ------------------------------------------------------------------------------------------------
const type = (id) => S.types.find((t) => t.id === id)
const def = (id) => type(id)?.definition
const fieldOf = (t, name) => def(t)?.fields.find((f) => f.name === name)

/** Checks a definition file against the contract (SPEC §1 "Definition contract"). Returns Indonesian errors with a path. */
function validateDefinition(d, { existingId } = {}) {
  const errs = [], err = (path, msg) => errs.push({ path, msg })
  if (!d || typeof d !== 'object' || Array.isArray(d)) return [{ path: '$', msg: 'Isi berkas harus objek JSON.' }]
  for (const k of Object.keys(d)) if (!['formatVersion', 'id', 'label', 'titleField', 'hierarchical', 'fields'].includes(k)) err(k, `Kunci “${k}” tidak dikenal.`)
  if (d.formatVersion !== 1) err('formatVersion', 'formatVersion harus 1.')
  if (typeof d.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(d.id)) err('id', 'ID harus huruf kecil, angka, atau tanda hubung, diawali huruf, paling panjang 40.')
  else if (existingId && d.id !== existingId) err('id', `ID tipe tidak boleh berubah (sekarang “${existingId}”).`)
  if (typeof d.label !== 'string' || !d.label.trim()) err('label', 'Label wajib diisi.')
  if ('hierarchical' in d && typeof d.hierarchical !== 'boolean') err('hierarchical', 'hierarchical harus true atau false.')
  if (!Array.isArray(d.fields) || d.fields.length < 1 || d.fields.length > LIMITS.fields) { err('fields', `fields berisi 1 sampai ${LIMITS.fields} field.`); return errs }
  const seen = new Set()
  d.fields.forEach((f, i) => {
    const p = `fields[${i}]`
    if (!f || typeof f !== 'object') return err(p, 'Field harus objek.')
    const allowed = FIELD_PROPS[f.type]
    if (!allowed) return err(`${p}.type`, `Jenis field “${f.type}” tidak dikenal. Pilihan: ${Object.keys(FIELD_PROPS).join(', ')}.`)
    for (const k of Object.keys(f)) if (!['name', 'type', 'label', 'required', 'public', ...allowed].includes(k)) err(`${p}.${k}`, `Field ${f.type} tidak menerima “${k}”.`)
    if (typeof f.name !== 'string' || !/^[a-z][a-z0-9_]{0,39}$/.test(f.name)) err(`${p}.name`, 'Nama field harus huruf kecil, angka, atau garis bawah, diawali huruf.')
    else if (RESERVED_FIELDS.includes(f.name)) err(`${p}.name`, `“${f.name}” dipakai Ruang dan tidak boleh jadi nama field.`)
    else if (seen.has(f.name)) err(`${p}.name`, `Nama “${f.name}” dipakai dua kali.`)
    seen.add(f.name)
    if (typeof f.label !== 'string' || !f.label.trim()) err(`${p}.label`, 'Label wajib diisi.')
    if ('maxLength' in f) { const max = LIMITS[f.type][1]; if (!Number.isInteger(f.maxLength) || f.maxLength < 1 || f.maxLength > max) err(`${p}.maxLength`, `maxLength antara 1 dan ${max.toLocaleString('id')}.`) }
    if (f.type === 'integer') {
      if ('min' in f && !Number.isInteger(f.min)) err(`${p}.min`, 'min harus bilangan bulat.')
      if ('max' in f && !Number.isInteger(f.max)) err(`${p}.max`, 'max harus bilangan bulat.')
      if ('min' in f && 'max' in f && f.min > f.max) err(`${p}.min`, 'min tidak boleh lebih besar dari max.')
      if ('default' in f && (!Number.isInteger(f.default) || f.default < (f.min ?? -Infinity) || f.default > (f.max ?? Infinity))) err(`${p}.default`, 'default harus bilangan bulat dalam batas min–max.')
    }
    if (f.type === 'boolean' && 'default' in f && typeof f.default !== 'boolean') err(`${p}.default`, 'default harus true atau false.')
    if (f.type === 'select') {
      if (!Array.isArray(f.options) || !f.options.length || f.options.length > LIMITS.options) err(`${p}.options`, `options berisi 1 sampai ${LIMITS.options} pilihan.`)
      else if ('default' in f && !f.options.includes(f.default)) err(`${p}.default`, 'default harus salah satu pilihan.')
    }
    if (f.type === 'relation') {
      if (!type(f.target) && f.target !== d.id) err(`${p}.target`, `Tipe “${f.target}” tidak ada.`)
      if ('onDelete' in f && !['restrict', 'clear'].includes(f.onDelete)) err(`${p}.onDelete`, 'onDelete harus restrict atau clear.')
    }
  })
  const tf = d.fields.find((f) => f.name === d.titleField)
  if (!tf) err('titleField', `titleField “${d.titleField ?? ''}” tidak ada di fields.`)
  else if (tf.type !== 'text') err('titleField', 'titleField harus field bertipe text.')
  return errs
}

/** Dry run of a definition against the active one and existing data (SPEC §1 "Import and activation"). */
function dryRunDefinition(d) {
  const t = type(d.id), errors = validateDefinition(d, { existingId: t?.id })
  if (errors.length) return { errors, changes: [], conflicts: [], isNew: !t }
  if (!t) return { errors, isNew: true, changes: d.fields.map((f) => ({ kind: 'add', text: `Field baru “${f.label}” (${FIELD_LABEL[f.type]})` })), conflicts: [] }
  const old = t.definition, changes = [], conflicts = []
  const live = S.entries.filter((e) => e.type === d.id)
  const valuesOf = (name) => live.flatMap((e) => [draft(e), published(e)].filter(Boolean).map((r) => ({ e, v: r.data[name] })))
  const empty = (v) => v === undefined || v === null || v === ''
  for (const f of old.fields) {
    const nf = d.fields.find((x) => x.name === f.name)
    const used = valuesOf(f.name).filter((x) => !empty(x.v))
    if (!nf) { if (used.length) conflicts.push({ text: `Field “${f.label}” dihapus, padahal ${new Set(used.map((x) => x.e.id)).size} entri masih punya nilai. Ini perlu migrasi.`, migrate: true }); else changes.push({ kind: 'remove', text: `Hapus field kosong “${f.label}”` }); continue }
    if (nf.type !== f.type) { if (used.length) conflicts.push({ text: `Jenis “${f.label}” berubah dari ${FIELD_LABEL[f.type]} ke ${FIELD_LABEL[nf.type]} dan ${new Set(used.map((x) => x.e.id)).size} entri punya nilai. Ini perlu migrasi.`, migrate: true }); else changes.push({ kind: 'change', text: `Jenis “${f.label}”: ${FIELD_LABEL[f.type]} → ${FIELD_LABEL[nf.type]} (belum ada nilai)` }) }
    if (nf.label !== f.label) changes.push({ kind: 'change', text: `Label “${f.label}” → “${nf.label}”` })
    if (!!nf.public !== !!f.public) changes.push({ kind: 'change', text: `“${nf.label}” jadi ${nf.public ? 'publik' : 'privat'}` + (!nf.public && templatesUsing(d.id, f.name).length ? ' — dipakai template terbit' : '') })
    if (!!nf.public !== !!f.public && !nf.public && templatesUsing(d.id, f.name).length) conflicts.push({ text: `“${nf.label}” dipakai binding di template terbit ${templatesUsing(d.id, f.name).join(', ')}. Ubah template dulu.` })
    if (nf.required && !f.required) {
      const missing = new Set(valuesOf(f.name).filter((x) => empty(x.v)).map((x) => x.e.id))
      if (missing.size) conflicts.push({ text: `“${nf.label}” dijadikan wajib, tapi ${missing.size} entri belum punya nilai (#${[...missing].join(', #')}).` })
      else changes.push({ kind: 'change', text: `“${nf.label}” jadi wajib` })
    }
  }
  for (const nf of d.fields) if (!old.fields.find((f) => f.name === nf.name)) {
    if (nf.required && live.length) conflicts.push({ text: `Field wajib baru “${nf.label}” belum punya nilai di ${live.length} entri. Jadikan opsional atau pakai migrasi.` })
    else changes.push({ kind: 'add', text: `Field baru “${nf.label}” (${FIELD_LABEL[nf.type]}${nf.public ? ', publik' : ', privat'})` })
  }
  if (old.fields.map((f) => f.name).filter((n) => d.fields.some((f) => f.name === n)).join() !== d.fields.map((f) => f.name).filter((n) => old.fields.some((f) => f.name === n)).join()) changes.push({ kind: 'change', text: 'Urutan field berubah' })
  if (old.label !== d.label) changes.push({ kind: 'change', text: `Label tipe “${old.label}” → “${d.label}”` })
  if (!!old.hierarchical !== !!d.hierarchical) conflicts.push({ text: 'hierarchical tidak bisa diubah setelah tipe punya entri.' })
  if (!changes.length && !conflicts.length) changes.push({ kind: 'none', text: 'Tidak ada perubahan.' })
  return { errors, changes, conflicts, isNew: false, base: t.schemaVersion }
}

function activateDefinition(d, expected, note) {
  const t = type(d.id)
  if (t && t.schemaVersion !== expected) return { conflict: `Skema “${t.definition.label}” sudah v${t.schemaVersion}, sedangkan uji coba dibuat untuk v${expected}. Jalankan uji coba lagi.` }
  const r = dryRunDefinition(d)
  if (r.errors.length || r.conflicts.length) return { rejected: r }
  if (!t) S.types.push({ id: d.id, schemaVersion: 1, builtin: false, definition: d, history: [{ v: 1, at: now(), by: who(), note: note || `Impor ${d.id}.json`, definition: d }] })
  else { t.schemaVersion++; t.definition = d; t.history.push({ v: t.schemaVersion, at: now(), by: who(), note: note || 'Impor definisi', definition: d }) }
  save(); return { ok: true, version: type(d.id).schemaVersion }
}

// ---- Entries ------------------------------------------------------------------------------------------------------
const entry = (id) => S.entries.find((e) => e.id === +id)
const entries = (t) => S.entries.filter((e) => e.type === t)
const draft = (e) => e.revisions.at(-1)
const published = (e) => e.publishedRev ? e.revisions.find((r) => r.n === e.publishedRev) : null
const rev = (e) => draft(e).n
const status = (e) => !e.publishedRev ? 'draft' : e.publishedRev === rev(e) ? 'published' : 'changed'
const title = (e, r = draft(e)) => r.data[def(e.type).titleField] || `(${def(e.type).label} tanpa judul)`
const slugify = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)
const children = (id) => S.entries.filter((e) => draft(e).parent === id || published(e)?.parent === id)
function ancestorsOf(e, r = draft(e)) { const out = []; let p = r.parent, guard = 0; while (p && guard++ < 20) { const pe = entry(p); if (!pe) break; out.unshift(pe); p = draft(pe).parent } return out }
function path(e, r = published(e) || draft(e), mode = 'published') {
  if (!def(e.type).hierarchical) return r.slug
  const segs = [r.slug]; let p = r.parent, g = 0
  while (p && g++ < 20) { const pe = entry(p); const pr = mode === 'published' ? published(pe) : draft(pe); if (!pr) return null; segs.unshift(pr.slug); p = pr.parent }
  return segs.join('/')
}

/** Field validation (SPEC §1 field catalog). Returns { field: message }. */
function validateData(t, data) {
  const errs = {}
  for (const f of def(t).fields) {
    const v = data[f.name], empty = v === undefined || v === null || v === ''
    if (empty) { if (f.required) errs[f.name] = `${f.label} wajib diisi.`; continue }
    if (['text', 'textarea', 'markdown'].includes(f.type)) { const max = f.maxLength ?? LIMITS[f.type][0]; if (String(v).length > max) errs[f.name] = `${f.label} paling panjang ${max.toLocaleString('id')} karakter (sekarang ${String(v).length.toLocaleString('id')}).` }
    if (f.type === 'integer') { if (!/^-?\d+$/.test(String(v))) errs[f.name] = `${f.label} harus bilangan bulat, tanpa titik atau huruf.`; else if (f.min !== undefined && +v < f.min) errs[f.name] = `${f.label} paling kecil ${f.min}.`; else if (f.max !== undefined && +v > f.max) errs[f.name] = `${f.label} paling besar ${f.max}.` }
    if (f.type === 'select' && !f.options.includes(v)) errs[f.name] = `Pilih salah satu: ${f.options.join(', ')}.`
    if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errs[f.name] = `${f.label} harus tanggal yang valid.`
    if (f.type === 'image' && !S.media.find((m) => m.id === v)) errs[f.name] = 'Gambar tidak ditemukan di pustaka media.'
    if (f.type === 'relation' && !entry(v)) errs[f.name] = `${def(f.target).label} yang dipilih sudah tidak ada.`
  }
  return errs
}
function checkSlug(t, id, slug, parent) {
  if (!slug) return 'Slug wajib diisi.'
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return 'Slug hanya huruf kecil, angka, dan tanda hubung.'
  if (RESERVED_SEGMENTS.includes(slug) && (!def(t).hierarchical || !parent)) return `“${slug}” dipakai aplikasi. Pilih slug lain.`
  const scope = entries(t).filter((e) => e.id !== id && (!def(t).hierarchical || [draft(e), published(e)].some((r) => r && (r.parent ?? null) === (parent ?? null))))
  const clash = scope.find((e) => [draft(e), published(e)].some((r) => r && r.slug === slug && (!def(t).hierarchical || (r.parent ?? null) === (parent ?? null))))
  if (clash) return `Slug “${slug}” sudah dipakai “${title(clash)}”${def(t).hierarchical ? ' di tingkat yang sama' : ''}.`
  return null
}
function checkParent(e, parent) {
  if (!parent) return null
  const pe = entry(parent); if (!pe || pe.type !== e.type) return 'Induk tidak ditemukan.'
  if (pe.id === e.id) return 'Halaman tidak bisa jadi induk dirinya sendiri.'
  let p = draft(pe).parent, g = 0; while (p && g++ < 30) { if (p === e.id) return `“${title(pe)}” ada di bawah halaman ini. Induk itu membuat lingkaran.`; p = draft(entry(p)).parent }
  return null
}

/** Saves a draft. Returns { ok, entry } | { conflict, current } | { errors }. Never changes public data. */
function saveDraft(t, id, { slug, parent, data }, expected, by = who(), note) {
  const e = id ? entry(id) : { id: Math.max(...S.entries.map((x) => x.id)) + 1, type: t, revisions: [], publishedRev: null }
  if (id && rev(e) !== expected) return { conflict: true, current: draft(e) }
  const errors = validateData(t, data)
  const se = checkSlug(t, id ? e.id : null, slug, parent); if (se) errors.slug = se
  if (def(t).hierarchical) { const pe = checkParent(e, parent); if (pe) errors.parent = pe }
  if (JSON.stringify(data).length > LIMITS.revisionBytes) errors._ = 'Revisi melebihi 256 KB.'
  if (Object.keys(errors).length) return { errors }
  e.revisions.push({ n: e.revisions.length + 1, slug, parent: parent || null, data: structuredClone(data), schema: type(t).schemaVersion, at: now(), by, note: note || (id ? 'Draf disimpan' : 'Dibuat') })
  if (!id) S.entries.push(e)
  save(); return { ok: true, entry: e }
}
function publish(id, expected) {
  const e = entry(id); if (rev(e) !== expected) return { conflict: true, current: draft(e) }
  const errors = validateData(e.type, draft(e).data); const se = checkSlug(e.type, e.id, draft(e).slug, draft(e).parent); if (se) errors.slug = se
  if (Object.keys(errors).length) return { errors }
  e.publishedRev = rev(e); e.publishedAt = now(); save(); return { ok: true }
}
function unpublish(id, expected) { const e = entry(id); if (rev(e) !== expected) return { conflict: true, current: draft(e) }; e.publishedRev = null; e.publishedAt = null; save(); return { ok: true } }
function restore(id, n, expected) {
  const e = entry(id); if (rev(e) !== expected) return { conflict: true, current: draft(e) }
  const r = e.revisions.find((x) => x.n === n)
  if (r.schema !== type(e.type).schemaVersion) {
    const errs = validateData(e.type, r.data)
    if (Object.keys(errs).length) return { errors: errs, note: `Revisi ${n} memakai skema v${r.schema}. Nilainya tidak cocok dengan skema sekarang.` }
  }
  const missing = def(e.type).fields.filter((f) => f.type === 'image' && r.data[f.name] && !S.media.find((m) => m.id === r.data[f.name]))
  if (missing.length) return { errors: Object.fromEntries(missing.map((f) => [f.name, 'Gambar di revisi ini sudah dihapus dari pustaka media.'])) }
  e.revisions.push({ ...structuredClone(r), n: rev(e) + 1, at: now(), by: who(), note: `Dipulihkan dari revisi ${n}`, schema: type(e.type).schemaVersion })
  save(); return { ok: true }
}
/** Who blocks deleting this entry: children, or restrict relations. And what a `clear` relation would change. */
function deleteImpact(id) {
  const e = entry(id), kids = def(e.type).hierarchical ? children(e.id) : [], restrict = [], clear = []
  for (const t of S.types) for (const f of t.definition.fields.filter((f) => f.type === 'relation' && f.target === e.type))
    for (const x of entries(t.id)) if ([draft(x), published(x)].some((r) => r && r.data[f.name] === e.id)) ((f.onDelete || 'restrict') === 'restrict' ? restrict : clear).push({ e: x, f })
  return { kids, restrict, clear }
}
/** Writes new revisions without a value: the published one (if it had the value) first, then the draft on top. */
function rewriteEntry(x, change, note) {
  const p = published(x), d = draft(x), same = x.publishedRev === d.n
  const push = (r, extra) => { x.revisions.push({ ...structuredClone(r), ...extra, n: x.revisions.length + 1, at: now(), by: who(), note }); return x.revisions.length }
  if (same) { x.publishedRev = push(d, { data: change(d.data, 'both'), schema: type(x.type).schemaVersion }); return }
  if (p) x.publishedRev = push(p, { data: change(p.data, 'published'), schema: type(x.type).schemaVersion, note: note + ' (revisi terbit)' })
  push(d, { data: change(d.data, 'draft'), schema: type(x.type).schemaVersion })
}
function clearRef(x, field, target, note) { rewriteEntry(x, (data) => (data[field] === target ? { ...data, [field]: null } : data), note) }
function deleteEntry(id, expected) {
  const e = entry(id); if (rev(e) !== expected) return { conflict: true }
  const { kids, restrict, clear } = deleteImpact(id)
  if (kids.length || restrict.length) return { blocked: true }
  for (const { e: x, f } of clear) clearRef(x, f.name, e.id, `Relasi “${f.label}” dikosongkan karena “${title(e)}” dihapus`)
  S.entries = S.entries.filter((x) => x.id !== e.id); save(); return { ok: true, cleared: clear.length }
}

// ---- Media ------------------------------------------------------------------------------------------------------
const mediaById = (id) => S.media.find((m) => m.id === id)
function mediaUse(mid) {
  const out = []
  for (const e of S.entries) for (const f of def(e.type).fields.filter((f) => f.type === 'image')) {
    const inDraft = draft(e).data[f.name] === mid, inPub = published(e)?.data[f.name] === mid
    if (inDraft || inPub) out.push({ e, f, inDraft, inPub, isPublic: inPub && f.public })
  }
  return out
}

// ---- Templates (rendering lives in render.js) ---------------------------------------------------------------------
const template = (id) => S.templates.find((t) => t.id === id)
const tDraft = (t) => t.revisions.at(-1)
const tPublished = (t) => t.revisions.find((r) => r.n === t.publishedRev)
const tStatus = (t) => !t.publishedRev ? 'draft' : t.publishedRev === tDraft(t).n ? 'published' : 'changed'
function templatesUsing(typeId, field) {
  const hits = []
  for (const t of S.templates.filter((t) => t.type === typeId && t.publishedRev)) if (JSON.stringify(tPublished(t).layout).match(new RegExp(`"(entry|item)\\.${field}"`))) hits.push(t.id)
  return hits
}

// ---- Route bindings (SPEC §5) -------------------------------------------------------------------------------------
const shape = (p) => p.split('/').map((s) => (s.startsWith(':') ? ':' : s.startsWith('*') ? '*' : s)).join('/')
function checkBinding(pattern, templateId, ignoreId) {
  if (!/^\/([a-z0-9-]+|:slug|\*path)?(\/([a-z0-9-]+|:slug|\*path))*$/.test(pattern)) return 'Pola harus diawali “/”, berisi huruf kecil, angka, tanda hubung, “:slug”, atau “*path” di akhir.'
  if (pattern.includes('*path') && !pattern.endsWith('*path')) return '“*path” hanya boleh di akhir pola.'
  const t = template(templateId); if (!t || !t.publishedRev) return 'Template harus sudah terbit.'
  if (t.view === 'list' && /:slug|\*path/.test(pattern)) return 'Template daftar dipasang di path tetap, tanpa :slug atau *path.'
  if (t.view === 'detail' && !/:slug|\*path/.test(pattern)) return 'Template detail butuh :slug, atau *path untuk tipe berjenjang.'
  if (pattern.includes('*path') && !def(t.type).hierarchical) return '*path hanya untuk tipe berjenjang.'
  const first = '/' + pattern.split('/')[1]
  const fr = FILE_ROUTES.find((r) => r === pattern || r === first || (r.endsWith('/*') && (pattern + '/').startsWith(r.slice(0, -1))))
  if (fr) return `Path ini sudah dilayani route berkas ${fr}. Binding tidak akan pernah menjawab.`
  const clash = S.bindings.find((b) => b.id !== ignoreId && shape(b.pattern) === shape(pattern))
  if (clash) return `Bertabrakan dengan binding ${clash.pattern} → ${clash.template}.`
  return null
}
/** The public fallback: exact paths, then :slug, then *path (SPEC §5). Only published entries and templates. */
function resolve(urlPath, { preview = false } = {}) {
  const clean = '/' + urlPath.replace(/^\/+|\/+$/g, '')
  const segs = clean === '/' ? [] : clean.slice(1).split('/')
  if (FILE_ROUTES.some((r) => r === clean || (r.endsWith('/*') && clean.startsWith(r.slice(0, -2) + '/')))) return { fileRoute: true }
  const order = (b) => (b.pattern.includes('*path') ? 2 : b.pattern.includes(':slug') ? 1 : 0)
  for (const b of [...S.bindings].sort((a, b) => order(a) - order(b))) {
    const t = template(b.template); if (!t?.publishedRev) continue
    const ps = b.pattern === '/' ? [] : b.pattern.slice(1).split('/')
    let slug = null, rest = null, ok = true
    for (let i = 0; i < ps.length; i++) {
      if (ps[i] === '*path') { rest = segs.slice(i).join('/'); if (!rest) ok = false; break }
      if (i >= segs.length) { ok = false; break }
      if (ps[i] === ':slug') slug = segs[i]; else if (ps[i] !== segs[i]) { ok = false; break }
    }
    if (!ok || (!ps.includes('*path') && ps.length !== segs.length)) continue
    if (t.view === 'list') return { binding: b, template: t }
    const pick = (e) => (preview ? draft(e) : published(e))
    const found = entries(t.type).find((e) => { const r = pick(e); if (!r) return false; return rest !== null ? path(e, r, preview ? 'draft' : 'published') === rest : r.slug === slug })
    if (found) return { binding: b, template: t, entry: found }
  }
  return { notFound: true }
}

// ---- Migrations (SPEC §1 "Schema migrations") ---------------------------------------------------------------------
const CONVERTERS = {
  digits: { label: 'digits — teks harga ke bilangan bulat', from: ['text'], to: 'integer', run: (v) => { const s = String(v ?? '').trim(); if (!s) return { ok: true, v: null }; const m = s.match(/^(rp\.?\s*)?(\d{1,3}(\.\d{3})+|\d+)(,00)?$/i); return m ? { ok: true, v: +m[2].replace(/\./g, '') } : { ok: false, why: `“${s}” bukan angka rupiah` } } },
  plainToMarkdown: { label: 'plainToMarkdown — teks biasa ke Markdown', from: ['text', 'textarea'], to: 'markdown', run: (v) => ({ ok: true, v: String(v ?? '').replace(/([*_#`>\[\]])/g, '\\$1') }) },
  toText: { label: 'toText — angka/pilihan ke teks', from: ['integer', 'select', 'date'], to: 'text', run: (v) => ({ ok: true, v: v == null ? '' : String(v) }) },
}
const migration = (id) => S.migrations.find((m) => m.id === id)
/** Writes nothing. Returns per-entry before/after, failures, entries still needing a value, and template changes. */
function dryRunMigration(m) {
  const doc = m.doc, t = type(doc.type), problems = [], rows = [], templates = []
  if (!t) return { problems: [{ msg: `Tipe “${doc.type}” tidak ada.` }], rows, templates }
  if (doc.baseSchemaVersion !== t.schemaVersion) problems.push({ msg: `Migrasi dibuat untuk v${doc.baseSchemaVersion}, skema sekarang v${t.schemaVersion}.`, stale: true })
  const defErrs = validateDefinition(doc.definition, { existingId: t.id }); defErrs.forEach((e) => problems.push({ msg: `Definisi baru, ${e.path}: ${e.msg}` }))
  const old = t.definition, nu = doc.definition
  // Every difference must be explained by an operation.
  const renamed = Object.fromEntries(doc.operations.filter((o) => o.op === 'rename').map((o) => [o.from, o.to]))
  const removed = new Set(doc.operations.filter((o) => o.op === 'remove').map((o) => o.field))
  const changed = Object.fromEntries(doc.operations.filter((o) => o.op === 'changeType').map((o) => [o.field, o]))
  const required = new Set(doc.operations.filter((o) => o.op === 'require').map((o) => o.field))
  for (const f of old.fields) {
    const name = renamed[f.name] || f.name, nf = nu.fields.find((x) => x.name === name)
    if (!nf && !removed.has(f.name)) problems.push({ msg: `Field “${f.name}” hilang dari definisi baru tanpa operasi remove atau rename.` })
    if (nf && nf.type !== f.type && !changed[name] && !changed[f.name]) problems.push({ msg: `Jenis “${f.name}” berubah tanpa operasi changeType.` })
    if (nf && nf.required && !f.required && !required.has(name)) problems.push({ msg: `“${name}” jadi wajib tanpa operasi require.` })
  }
  for (const o of Object.values(changed)) { const c = CONVERTERS[o.convert]; if (!c) problems.push({ msg: `Konverter “${o.convert}” tidak dikenal.` }) }
  const es = entries(doc.type)
  if (es.length > LIMITS.migrationEntries) problems.push({ msg: `Migrasi mengubah ${es.length} entri, batasnya ${LIMITS.migrationEntries}.` })
  for (const e of es) {
    for (const which of ['draft', 'published']) {
      const r = which === 'draft' ? draft(e) : published(e); if (!r) continue
      if (which === 'published' && e.publishedRev === rev(e)) continue // same revision: one row covers both
      const both = which === 'draft' && e.publishedRev === rev(e)
      const before = r.data, after = {}, fails = {}
      for (const f of old.fields) {
        if (removed.has(f.name)) continue
        const name = renamed[f.name] || f.name; let v = before[f.name]
        const op = changed[name] || changed[f.name]
        if (op && CONVERTERS[op.convert]) { const res = CONVERTERS[op.convert].run(v); if (res.ok) v = res.v; else { fails[name] = res.why; v = undefined } }
        after[name] = v
      }
      for (const nf of nu.fields) if (!(nf.name in after)) after[nf.name] = nf.default ?? null
      const sup = doc.values?.[e.id] || {}, given = { ...(sup.both || {}), ...((both ? sup.draft || sup.published : sup[which]) || {}) }
      for (const [k, v] of Object.entries(given)) { after[k] = v; delete fails[k] }
      const errs = {}
      for (const nf of nu.fields) {
        const v = after[nf.name]
        if (fails[nf.name]) errs[nf.name] = `${fails[nf.name]}. Beri nilai di “values”.`
        else if ((v === undefined || v === null || v === '') && nf.required) errs[nf.name] = 'Wajib, belum ada nilai.'
        else if (nf.type === 'integer' && v != null && v !== '' && (!Number.isInteger(+v) || (nf.min !== undefined && +v < nf.min))) errs[nf.name] = 'Bukan bilangan bulat yang sah.'
      }
      rows.push({ e, which: both ? 'both' : which, before, after, errs, supplied: Object.keys(given) })
    }
  }
  for (const tp of S.templates.filter((x) => x.type === doc.type)) {
    let s = JSON.stringify(tDraft(tp).layout), changes = []
    for (const [from, to] of Object.entries(renamed)) { const re = new RegExp(`"(entry|item)\\.${from}"`, 'g'); if (re.test(s)) { changes.push(`${from} → ${to}`); s = s.replace(re, `"$1.${to}"`) } }
    for (const f of removed) if (new RegExp(`"(entry|item)\\.${f}"`).test(s)) problems.push({ msg: `Template ${tp.id} masih memakai “${f}” yang dihapus. Sertakan revisi template baru.` })
    if (changes.length) templates.push({ t: tp, changes, layout: JSON.parse(s) })
  }
  const failing = rows.filter((r) => Object.keys(r.errs).length)
  return { problems, rows, templates, failing, ok: !problems.length && !failing.length }
}
/** What a dry run saw, so activation can refuse when anything it checked has changed since. */
const snapshot = (m) => ({ mRev: m.rev, schema: type(m.doc.type).schemaVersion, entries: Object.fromEntries(entries(m.doc.type).map((e) => [e.id, `${rev(e)}/${e.publishedRev}`])), templates: Object.fromEntries(S.templates.filter((t) => t.type === m.doc.type).map((t) => [t.id, tDraft(t).n])) })
function activateMigration(id, seen) {
  const m = migration(id), t = type(m.doc.type), cur = snapshot(m)
  if (m.rev !== seen.mRev) return { conflict: 'Draf migrasi berubah sejak uji coba. Jalankan uji coba lagi.' }
  if (cur.schema !== seen.schema) return { conflict: `Skema sudah v${cur.schema}, uji coba dibuat untuk v${seen.schema}.` }
  const moved = Object.keys({ ...cur.entries, ...seen.entries }).filter((k) => cur.entries[k] !== seen.entries[k])
  if (moved.length) return { conflict: `Entri #${moved.join(', #')} berubah sejak uji coba. Jalankan uji coba lagi.` }
  const tm = Object.keys(cur.templates).filter((k) => cur.templates[k] !== seen.templates[k])
  if (tm.length) return { conflict: `Template ${tm.join(', ')} berubah sejak uji coba.` }
  const r = dryRunMigration(m); if (!r.ok) return { rejected: r }
  t.schemaVersion++; t.definition = m.doc.definition; t.history.push({ v: t.schemaVersion, at: now(), by: who(), note: `Migrasi ${m.id}: ${m.doc.operations.map((o) => o.op).join(', ')}`, definition: m.doc.definition })
  for (const e of new Set(r.rows.map((x) => x.e))) {
    const mine = r.rows.filter((x) => x.e === e)
    rewriteEntry(e, (_, which) => (mine.find((x) => x.which === which) || mine[0]).after, `Migrasi ke skema v${t.schemaVersion}`)
  }
  for (const tc of r.templates) { const tp = tc.t; const wasLive = tp.publishedRev === tDraft(tp).n; tp.revisions.push({ n: tDraft(tp).n + 1, layout: tc.layout, at: now(), by: who(), note: `Binding diganti nama oleh migrasi: ${tc.changes.join(', ')}` }); if (wasLive || tp.publishedRev) tp.publishedRev = tDraft(tp).n }
  m.status = 'active'; m.activatedAt = now(); m.activatedBy = who(); save(); return { ok: true, version: t.schemaVersion }
}

// ---- Formatting -------------------------------------------------------------------------------------------------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const DT = (s) => { if (!s) return '—'; const [d, t] = s.split('T'); const [y, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]} ${y}${t ? ' ' + t.slice(0, 5).replace(':', '.') : ''}` }
const initials = (n) => n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()
const STATUS = {
  draft: '<span class="badge badge-secondary">Draf</span>',
  published: '<span class="badge badge-success"><i data-lucide="globe"></i>Terbit</span>',
  changed: '<span class="badge badge-warning" title="Ada draf yang belum diterbitkan"><i data-lucide="pencil"></i>Terbit · ada draf</span>',
}

window.CMS = { S, SEED, save, reset, now, who, ADMIN, AGENT, OTHER, LIMITS, RESERVED_FIELDS, RESERVED_SEGMENTS, FILE_ROUTES, FIELD_PROPS, FIELD_LABEL, FIELD_ICON, CONVERTERS,
  type, def, fieldOf, validateDefinition, dryRunDefinition, activateDefinition,
  entry, entries, draft, published, rev, status, title, slugify, children, ancestorsOf, path, validateData, checkSlug, checkParent, saveDraft, publish, unpublish, restore, deleteImpact, deleteEntry,
  mediaById, mediaUse, template, tDraft, tPublished, tStatus, templatesUsing, checkBinding, resolve, migration, dryRunMigration, activateMigration, snapshot, DT, initials, STATUS, photo }
})()
