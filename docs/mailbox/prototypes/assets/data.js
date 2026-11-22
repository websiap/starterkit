// Sample data shared by the prototypes. Every sender, domain, and person is made up. The mail domain is `contoh.id`.
// Shapes follow docs/mailbox/SPEC.md: an alias belongs to one account, an email to one alias (and so to its owner).
(() => {

const DOMAIN = 'contoh.id'

// The signed-in user is the admin `dimas`; `sari` is a member. An admin sees every account's mail (SPEC "Accounts").
const USERS = [
  { id: 'u1', username: 'dimas', name: 'Dimas Pratama', role: 'admin' },
  { id: 'u2', username: 'sari', name: 'Sari Lestari', role: 'member' },
]
const ME = 'u1'

// A stand-in for a remote image: an SVG data URI, so the prototype needs no network. In the app these would be
// https:// URLs, blocked by the body's CSP until "Tampilkan gambar".
const img = (w, h, a, b, text = '') => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><text x="50%" y="54%" text-anchor="middle" font-family="Georgia,serif" font-size="${Math.round(h / 7)}" fill="#fff">${text}</text></svg>`)

const ALIASES = [
  { id: 'a1', local: 'dimas', label: 'Pribadi', note: 'Alamat utama untuk keluarga dan teman.', enabled: true, auto: false, owner: 'u1', created: '12 Okt 2026', count: 214, last: '10.42' },
  { id: 'a2', local: 'belanja', label: 'Belanja online', note: 'Toko online dan marketplace.', enabled: true, auto: false, owner: 'u1', created: '12 Okt 2026', count: 96, last: '09.15' },
  { id: 'a3', local: 'langganan', label: 'Newsletter', note: '', enabled: true, auto: false, owner: 'u1', created: '13 Okt 2026', count: 341, last: '08.03' },
  { id: 'a4', local: 'bank', label: 'Keuangan', note: 'Hanya untuk bank dan tagihan.', enabled: true, auto: false, owner: 'u1', created: '13 Okt 2026', count: 58, last: 'Kemarin' },
  { id: 'a5', local: 'kerja', label: 'Proyek', note: '', enabled: true, auto: false, owner: 'u1', created: '20 Okt 2026', count: 127, last: 'Kemarin' },
  { id: 'a6', local: 'forum-foto', label: '', note: '', enabled: true, auto: true, owner: 'u1', created: '3 Nov 2026', count: 4, last: '19 Nov' },
  { id: 'a7', local: 'promo-kopi', label: '', note: 'Bocor ke spammer. Dimatikan.', enabled: false, auto: true, owner: 'u1', created: '28 Okt 2026', count: 37, last: '14 Nov' },
  { id: 'a9', local: 'sari', label: 'Pribadi', note: '', enabled: true, auto: false, owner: 'u2', created: '14 Okt 2026', count: 88, last: '10.05' },
  { id: 'a10', local: 'toko-sari', label: 'Toko kue', note: 'Pesanan dari pelanggan.', enabled: true, auto: false, owner: 'u2', created: '2 Nov 2026', count: 23, last: 'Kemarin' },
  { id: 'a8', local: 'webinar2026', label: '', note: '', enabled: true, auto: true, owner: 'u1', created: '21 Nov 2026', count: 1, last: 'Kemarin' },
]

const LABELS = [
  { id: 'l1', name: 'Penting', color: '#b3382b', count: 6 },
  { id: 'l2', name: 'Keuangan', color: '#18794e', count: 23 },
  { id: 'l3', name: 'Kerja', color: '#2563eb', count: 41 },
  { id: 'l4', name: 'Perjalanan', color: '#a35a00', count: 9 },
]

const wrap = (inner, bg = '#f4f1ea') => `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:${bg};font-family:Helvetica,Arial,sans-serif;color:#2b2b2b}a{color:#8a4b1f}.c{max-width:600px;margin:0 auto;background:#fff}</style></head><body>${inner}</body></html>`

const EMAILS = [
  {
    id: 'e1', alias: 'a3', from: { name: 'Kopi Senja Roastery', addr: 'kabar@kopisenja.example' }, to: 'langganan@' + DOMAIN,
    subject: 'Panen baru dari Gayo sudah tiba ☕', snippet: 'Biji kopi arabika Gayo panen Oktober sudah kami sangrai. Diskon 15% untuk pelanggan setia sampai Minggu.',
    time: '10.42', date: 'Sen, 23 Nov 2026 10.42', read: false, starred: false, folder: 'inbox', labels: [], images: 4, size: 48211, attachments: [],
    html: wrap(`<div class="c"><img data-remote src="${img(600, 220, '#5b3a29', '#c08552', 'Panen Gayo 2026')}" width="600" style="display:block;width:100%">
      <div style="padding:28px 32px"><h1 style="font-family:Georgia,serif;font-weight:normal;font-size:26px;margin:0 0 12px">Panen baru sudah tiba</h1>
      <p style="line-height:1.6">Halo pencinta kopi, biji arabika Gayo panen Oktober sudah kami sangrai dengan profil <i>medium</i>. Catatan rasa: gula aren, jeruk, dan sedikit rempah.</p>
      <table width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0"><tr>
      <td width="50%" style="padding-right:8px"><img data-remote src="${img(268, 180, '#3d2b1f', '#8c5a3c', 'Gayo 250 g')}" width="100%" style="display:block;border-radius:6px"><p style="margin:8px 0 0;font-weight:bold">Gayo Wine 250 g</p><p style="margin:2px 0;color:#8a4b1f">Rp 98.000</p></td>
      <td width="50%" style="padding-left:8px"><img data-remote src="${img(268, 180, '#2f3e2c', '#7a8f5a', 'Kintamani')}" width="100%" style="display:block;border-radius:6px"><p style="margin:8px 0 0;font-weight:bold">Kintamani Natural 250 g</p><p style="margin:2px 0;color:#8a4b1f">Rp 92.000</p></td></tr></table>
      <p style="text-align:center;margin:26px 0"><a href="#" style="background:#8a4b1f;color:#fff;padding:12px 26px;border-radius:999px;text-decoration:none;font-weight:bold">Belanja sekarang, diskon 15%</a></p>
      <img data-remote src="${img(600, 6, '#c08552', '#5b3a29')}" width="600" style="display:block;width:100%">
      <p style="font-size:12px;color:#888;line-height:1.5">Kamu menerima email ini karena berlangganan kabar Kopi Senja. <a href="#">Berhenti berlangganan</a>.</p></div></div>`),
  },
  {
    id: 'e2', alias: 'a4', from: { name: 'Bank Sentosa', addr: 'estatement@banksentosa.example' }, to: 'bank@' + DOMAIN,
    subject: 'e-Statement Rekening November 2026', snippet: 'Yth. Bapak Dimas Pratama, terlampir e-Statement rekening tabungan Anda periode 1–20 November 2026.',
    time: '09.58', date: 'Sen, 23 Nov 2026 09.58', read: false, starred: true, folder: 'inbox', labels: ['l2', 'l1'], images: 0, size: 312880,
    attachments: [{ name: 'eStatement-112026.pdf', type: 'application/pdf', size: 284112 }],
    html: wrap(`<div class="c" style="padding:28px 32px;border-top:6px solid #0b4f7a"><p style="font-weight:bold;color:#0b4f7a;font-size:18px;margin:0 0 18px">BANK SENTOSA</p>
      <p>Yth. Bapak <b>Dimas Pratama</b>,</p><p style="line-height:1.6">Terlampir e-Statement rekening tabungan Anda periode <b>1–20 November 2026</b>. Dokumen dilindungi kata sandi: tanggal lahir Anda (DDMMYYYY).</p>
      <table cellpadding="8" style="border-collapse:collapse;font-size:14px;margin:14px 0"><tr style="background:#eef4f8"><td>Nomor rekening</td><td><b>•••• 4471</b></td></tr><tr><td>Saldo akhir</td><td><b>Rp 18.420.550</b></td></tr></table>
      <p style="font-size:12px;color:#777">Bank Sentosa tidak pernah meminta PIN atau kode OTP melalui email.</p></div>`, '#eef1f4'),
  },
  {
    id: 'e3', alias: 'a5', from: { name: 'Laras Wibowo', addr: 'laras@studiolaras.example' }, to: 'kerja@' + DOMAIN,
    subject: 'Notulen rapat sprint #14 + tenggat revisi', snippet: 'Mas Dimas, berikut notulen rapat tadi pagi. Revisi halaman checkout kita kejar sampai Kamis, ya.',
    time: '09.15', date: 'Sen, 23 Nov 2026 09.15', read: false, starred: false, folder: 'inbox', labels: ['l3'], images: 0, size: 96410,
    attachments: [{ name: 'Notulen-sprint-14.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 41210 }, { name: 'wireframe-checkout.png', type: 'image/png', size: 38822 }],
    text: 'Mas Dimas,\n\nBerikut notulen rapat sprint #14 tadi pagi:\n\n1. Halaman checkout: revisi alur alamat, tenggat Kamis 26 Nov.\n2. Integrasi pembayaran QRIS masuk sprint berikutnya.\n3. Uji coba dengan 5 pengguna, Jumat sore.\n\nWireframe terbaru saya lampirkan. Kabari kalau ada yang kurang.\n\nSalam,\nLaras\n\n-- \nStudio Laras · Yogyakarta',
  },
  {
    id: 'e20', alias: 'a10', from: { name: 'Bu Rina Hartono', addr: 'rina.hartono@surel.example' }, to: 'toko-sari@' + DOMAIN,
    subject: 'Pesan 3 loyang brownies untuk Sabtu', snippet: 'Mbak Sari, saya mau pesan 3 loyang brownies kukus untuk arisan Sabtu 28 Nov. Bisa diantar jam 9 pagi?',
    time: '10.05', date: 'Sen, 23 Nov 2026 10.05', read: false, starred: false, folder: 'inbox', labels: [], images: 0, size: 6120, attachments: [],
    text: 'Mbak Sari,\n\nSaya mau pesan 3 loyang brownies kukus untuk arisan Sabtu 28 November. Bisa diantar jam 9 pagi ke Jl. Kaliurang km 7?\n\nTerima kasih,\nRina',
  },
  {
    id: 'e4', alias: 'a2', from: { name: 'KeretaKita', addr: 'tiket@keretakita.example' }, to: 'belanja@' + DOMAIN,
    subject: 'E-tiket: Yogyakarta → Bandung, Jum 27 Nov', snippet: 'Kode booking QX7R2M. Kereta Lodaya Pagi, berangkat 07.20 dari Yogyakarta. Tunjukkan e-tiket saat boarding.',
    time: '08.31', date: 'Sen, 23 Nov 2026 08.31', read: true, starred: false, folder: 'inbox', labels: ['l4'], images: 1, size: 71200,
    attachments: [{ name: 'eticket-QX7R2M.pdf', type: 'application/pdf', size: 52004 }],
    html: wrap(`<div class="c"><div style="background:#1f4e8c;color:#fff;padding:20px 28px;font-weight:bold;font-size:20px">KeretaKita</div><div style="padding:24px 28px">
      <p style="margin:0 0 6px;color:#666">Kode booking</p><p style="font-size:30px;letter-spacing:4px;font-weight:bold;margin:0 0 18px">QX7R2M</p>
      <table width="100%" cellpadding="6" style="font-size:14px"><tr><td><b>Yogyakarta (YK)</b><br>Jum, 27 Nov · 07.20</td><td style="text-align:center;color:#999">→</td><td style="text-align:right"><b>Bandung (BD)</b><br>Jum, 27 Nov · 15.05</td></tr></table>
      <p>Lodaya Pagi · Eksekutif 2 · Kursi 8A</p><img data-remote src="${img(540, 90, '#e8eef7', '#c9d6ea', 'boarding pass')}" width="540" style="display:block;width:100%;margin-top:12px"></div></div>`, '#e9eef5'),
  },
  {
    id: 'e5', alias: 'a1', from: { name: 'Ayu & Bima', addr: 'ayubima@undangan.example' }, to: 'dimas@' + DOMAIN,
    subject: 'Undangan pernikahan Ayu & Bima 💐', snippet: 'Dengan penuh syukur kami mengundang Mas Dimas untuk hadir di hari bahagia kami, Sabtu 12 Desember 2026.',
    time: '07.50', date: 'Sen, 23 Nov 2026 07.50', read: true, starred: true, folder: 'inbox', labels: ['l1'], images: 0, size: 188340,
    attachments: [{ name: 'peta-lokasi.jpg', type: 'image/jpeg', size: 120443, inline: true }],
    html: wrap(`<div class="c" style="text-align:center;padding:34px 30px;font-family:Georgia,serif"><img src="${img(520, 260, '#d7b8a3', '#8e6b5a', 'Ayu &amp; Bima')}" width="520" style="display:block;width:100%;border-radius:8px" alt="cid:sampul">
      <p style="font-size:13px;letter-spacing:3px;color:#8e6b5a;margin:24px 0 6px">THE WEDDING OF</p><h1 style="font-weight:normal;font-size:34px;margin:0">Ayu &amp; Bima</h1>
      <p style="line-height:1.7;margin:18px 0">Sabtu, 12 Desember 2026<br>Akad 08.00 · Resepsi 11.00–14.00<br>Pendopo Ndalem, Yogyakarta</p>
      <p style="font-size:13px;color:#888">Gambar sampul tampil langsung karena dikirim di dalam email (cid:), bukan dari internet.</p></div>`, '#f5efe9'),
  },
  {
    id: 'e6', alias: 'a8', from: { name: 'Kelas Data Indonesia', addr: 'acara@kelasdata.example' }, to: 'webinar2026@' + DOMAIN,
    subject: 'Pengingat: webinar "SQLite di Edge" besok 19.30', snippet: 'Tautan Zoom dan materi pra-baca ada di bawah. Siapkan pertanyaan untuk sesi tanya jawab.',
    time: 'Kemarin', date: 'Min, 22 Nov 2026 16.10', read: false, starred: false, folder: 'inbox', labels: [], images: 2, size: 39020, attachments: [],
    html: wrap(`<div class="c" style="padding:0"><img data-remote src="${img(600, 160, '#183153', '#2e6eb5', 'SQLite di Edge')}" width="600" style="display:block;width:100%"><div style="padding:24px 30px"><p>Hai! Webinar <b>SQLite di Edge</b> dimulai besok, <b>Senin 19.30 WIB</b>.</p><p><a href="#">Gabung lewat Zoom</a> · <a href="#">Materi pra-baca (PDF)</a></p><img data-remote src="${img(540, 120, '#eef2f8', '#d4deec', 'pembicara')}" width="540" style="display:block;width:100%"></div></div>`, '#eef2f8'),
  },
  {
    id: 'e7', alias: 'a4', from: { name: 'NetCepat', addr: 'tagihan@netcepat.example' }, to: 'bank@' + DOMAIN,
    subject: 'Tagihan internet Desember 2026: Rp 351.500', snippet: 'Tagihan periode Desember 2026 sudah terbit. Jatuh tempo 5 Desember 2026. Bayar lewat QRIS atau virtual account.',
    time: 'Kemarin', date: 'Min, 22 Nov 2026 11.02', read: true, starred: false, folder: 'inbox', labels: ['l2'], images: 0, size: 56230,
    attachments: [{ name: 'invoice-NC-889120.pdf', type: 'application/pdf', size: 33019 }],
    text: 'Pelanggan Yth.,\n\nTagihan internet periode Desember 2026 sudah terbit.\n\nNomor pelanggan : 1209-8891\nTotal tagihan   : Rp 351.500\nJatuh tempo     : 5 Desember 2026\n\nBayar lewat QRIS atau virtual account di aplikasi NetCepat.\n\nTerima kasih,\nNetCepat',
  },
  {
    id: 'e8', alias: 'a5', from: { name: 'Gitku', addr: 'noreply@gitku.example' }, to: 'kerja@' + DOMAIN,
    subject: '[studiolaras/toko] PR #212 merged: perbaiki validasi alamat', snippet: 'laras-w merged 3 commits into main from fix/alamat. 2 checks passed.',
    time: 'Kemarin', date: 'Min, 22 Nov 2026 09.40', read: true, starred: false, folder: 'inbox', labels: ['l3'], images: 0, size: 14320, attachments: [],
    text: 'laras-w merged 3 commits into main from fix/alamat.\n\n  - validasi kode pos 5 digit\n  - pesan error dalam bahasa Indonesia\n  - tes untuk alamat tanpa RT/RW\n\n2 checks passed.\n\n— Balas email ini atau lihat di Gitku.',
  },
  {
    id: 'e21', alias: 'a9', from: { name: 'Klinik Gigi Senyum', addr: 'jadwal@klinikgigisenyum.example' }, to: 'sari@' + DOMAIN,
    subject: 'Pengingat kontrol gigi: Rabu 25 Nov 10.00', snippet: 'Jadwal kontrol Ibu Sari Lestari dengan drg. Wulan, Rabu 25 November pukul 10.00. Mohon datang 10 menit lebih awal.',
    time: '21 Nov', date: 'Sab, 21 Nov 2026 08.00', read: true, starred: false, folder: 'inbox', labels: [], images: 0, size: 5400, attachments: [],
    text: 'Ibu Sari Lestari,\n\nJadwal kontrol dengan drg. Wulan: Rabu, 25 November 2026 pukul 10.00.\nMohon datang 10 menit lebih awal.\n\nKlinik Gigi Senyum',
  },
  {
    id: 'e9', alias: 'a2', from: { name: 'Toko Rumah Asri', addr: 'pesanan@rumahasri.example' }, to: 'belanja@' + DOMAIN,
    subject: 'Pesanan #RA-55120 sedang dikirim', snippet: 'Rak buku kayu jati (1) dan lampu meja rotan (1) sudah diserahkan ke kurir. Nomor resi JX0088123401.',
    time: '21 Nov', date: 'Sab, 21 Nov 2026 14.22', read: true, starred: false, folder: 'inbox', labels: [], images: 2, size: 61200, attachments: [],
    html: wrap(`<div class="c" style="padding:26px 30px"><p style="font-size:20px;font-weight:bold;color:#3f5d3a;margin:0 0 14px">Rumah Asri</p><p>Pesanan <b>#RA-55120</b> sudah dikirim. Resi: <b>JX0088123401</b>.</p>
      <table width="100%" cellpadding="6" style="font-size:14px;border-top:1px solid #eee"><tr><td width="72"><img data-remote src="${img(64, 64, '#a47148', '#6f4a2d')}" width="64"></td><td>Rak buku kayu jati<br><span style="color:#888">1 × Rp 1.250.000</span></td></tr>
      <tr><td><img data-remote src="${img(64, 64, '#c9a66b', '#8d6e3f')}" width="64"></td><td>Lampu meja rotan<br><span style="color:#888">1 × Rp 289.000</span></td></tr></table></div>`, '#f1f4ef'),
  },
  {
    id: 'e10', alias: 'a6', from: { name: 'Forum Fotografi Nusantara', addr: 'no-reply@fotonusantara.example' }, to: 'forum-foto@' + DOMAIN,
    subject: 'Kode verifikasi akun: 482 913', snippet: 'Masukkan kode 482 913 untuk menyelesaikan pendaftaran. Kode berlaku 10 menit.',
    time: '19 Nov', date: 'Kam, 19 Nov 2026 20.05', read: true, starred: false, folder: 'inbox', labels: [], images: 0, size: 8040, attachments: [],
    text: 'Halo,\n\nKode verifikasi akun Forum Fotografi Nusantara kamu:\n\n    482 913\n\nKode berlaku 10 menit. Abaikan email ini jika kamu tidak mendaftar.',
  },
  {
    id: 'e11', alias: 'a1', from: { name: 'Pak Hendra Saputra', addr: 'hendra.saputra@surel.example' }, to: 'dimas@' + DOMAIN,
    subject: 'Draf kontrak sewa rumah 2027', snippet: 'Mas Dimas, ini draf kontrak sewa untuk tahun depan. Nilai sewa sama seperti tahun ini. Mohon dicek pasal 6.',
    time: '18 Nov', date: 'Rab, 18 Nov 2026 13.47', read: true, starred: true, folder: 'archive', labels: ['l1', 'l2'], images: 0, size: 402100,
    attachments: [{ name: 'Kontrak-sewa-2027.pdf', type: 'application/pdf', size: 388002 }],
    text: 'Mas Dimas,\n\nIni draf kontrak sewa rumah untuk 2027. Nilai sewa sama seperti tahun ini. Mohon dicek pasal 6 tentang perbaikan atap.\n\nKalau setuju, kita tanda tangan awal Desember.\n\nSalam,\nHendra',
  },
  {
    id: 'e12', alias: 'a7', from: { name: 'MEGA PROMO!!!', addr: 'deals@promo-terbaik.example' }, to: 'promo-kopi@' + DOMAIN,
    subject: 'Selamat! Anda terpilih mendapatkan voucher 5 juta', snippet: 'Klaim sekarang sebelum hangus! Klik tautan di bawah dan masukkan data rekening Anda.',
    time: '14 Nov', date: 'Sab, 14 Nov 2026 03.12', read: true, starred: false, folder: 'trash', trashed: '3 hari lalu', labels: [], images: 6, size: 22040, attachments: [],
    html: wrap(`<div class="c" style="padding:24px;text-align:center"><img data-remote src="${img(560, 200, '#ff2d55', '#ffcc00', 'VOUCHER 5 JUTA')}" width="560" style="display:block;width:100%"><p style="font-size:22px;font-weight:bold;color:#d00">KLAIM SEKARANG!</p><p><a href="#">Klik di sini</a></p></div>`, '#fff'),
  },
]

// The mail that "arrives" a few seconds after the inbox opens (live updates, SPEC "Live updates").
const INCOMING = {
  id: 'e13', alias: 'a2', from: { name: 'Pasar Segar', addr: 'halo@pasarsegar.example' }, to: 'belanja@' + DOMAIN,
  subject: 'Belanjaan kamu tiba besok pagi 🥬', snippet: 'Pesanan sayur dan buah #PS-7781 dijadwalkan tiba Selasa 24 Nov, pukul 06.00–08.00.',
  time: 'Baru saja', date: 'Sen, 23 Nov 2026 10.47', read: false, starred: false, folder: 'inbox', labels: [], images: 0, size: 12040, attachments: [],
  text: 'Hai Dimas,\n\nPesanan #PS-7781 dijadwalkan tiba Selasa 24 Nov, pukul 06.00–08.00.\n\n- Bayam 2 ikat\n- Tomat 1 kg\n- Pisang kepok 1 sisir\n\nSampai jumpa besok!\nPasar Segar',
}

window.MAIL = { DOMAIN, USERS, ME, ALIASES, LABELS, EMAILS, INCOMING, img }
})()
