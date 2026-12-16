// Prototype data, roles, and domain rules (../../SPEC.md), kept in localStorage so an action on one page shows on the
// others. "Reset data" restores the seed. Prototype only: the real rules run in the Durable Object. Names are
// fictional. Bump the version in KEY when the seed's shape changes.
(() => {
const KEY = 'kioslink-proto-v1'
const TODAY = '2026-12-16'

window.PROTO = {
  app: { name: 'Kioslink', tagline: 'Toko Dina', home: 'app-beranda.html' },
  roles: [
    { id: 'admin', label: 'Kreator', user: { name: 'Dina Pratiwi', detail: 'Pemilik toko' } },
    { id: 'pembeli', label: 'Pembeli', href: 'member.html', user: { name: 'Budi', detail: 'Pembeli' } },
    { id: 'pengunjung', label: 'Pengunjung', href: 'toko.html', user: { name: 'Pengunjung', detail: '' } },
  ],
  nav: [
    { label: 'Menu', items: [
      { id: 'beranda', label: 'Beranda', icon: 'house', href: 'app-beranda.html' },
      { id: 'halaman', label: 'Halaman Saya', icon: 'layout-list', href: 'app-halaman.html' },
      { id: 'tampilan', label: 'Tampilan', icon: 'palette', href: 'app-tampilan.html' },
      { id: 'statistik', label: 'Statistik', icon: 'chart-column', href: 'app-statistik.html' },
      { id: 'pesanan', label: 'Pesanan', icon: 'package', href: 'app-pesanan.html' },
      { id: 'pembayaran', label: 'Pembayaran', icon: 'wallet', href: 'app-pembayaran.html' },
    ] },
    { label: 'Pemasaran', items: [
      { id: 'voucher', label: 'Voucher', icon: 'ticket-percent', href: 'app-voucher.html' },
    ] },
  ],
}

const rp = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID')
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const fail = (m) => { throw new Error(m) }
const isUrl = (u) => /^https?:\/\/[^\s]+\.[^\s]+/i.test(u)
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)
const newCode = () => Math.random().toString(36).slice(2, 14).padEnd(12, '0')

function seed() {
  const product = (id, code, title, extra) => ({
    id, code, title, description: '', priceType: 'fixed', price: 0, compare: null, min: 0, suggested: 0, stock: null,
    maxPerOrder: null, button: 'Beli Sekarang', success: '', layout: 'default', from: '', until: '',
    files: [{ kind: 'link', name: 'Unduh file', url: 'https://drive.example.com/file' }],
    askName: 'required', askPhone: 'off', questions: [], deleted: false, ...extra,
  })
  const order = (n, email, productId, title, price, extra) => ({
    number: 'KL-261216-000' + n, secret: 'rahasia' + n, email, name: email.split('@')[0], phone: '', answers: [],
    productId, title, price, qty: 1, subtotal: price, discount: 0, voucher: '', uniq: 0, total: price,
    method: 'transfer', status: 'paid', createdAt: TODAY, note: '', events: ['Pesanan dibuat'], ...extra,
  })
  return {
    mailReady: true,
    profile: { name: 'Dina Pratiwi', about: 'Masak enak, hemat, dan bisa jadi usaha. Resep dan template buat kamu.', socials: { instagram: 'https://instagram.com/contoh', tiktok: 'https://tiktok.com/@contoh', youtube: '', whatsapp: 'https://wa.me/628000000000' } },
    theme: { preset: 'daun', bg: '#eef5ee', bg2: '#d7eadb', bgType: 'bawah', button: '#296c4e', buttonText: '#ffffff', text: '#1f2a24', style: 'isi', shape: 'membulat', font: 'sans' },
    pages: [{ id: 1, title: 'Beranda', visible: true }, { id: 2, title: 'Template', visible: true }],
    blocks: [
      { id: 1, pageId: 1, type: 'text', visible: true, html: '<h3 style="text-align:center">Halo, selamat datang 👋</h3><p style="text-align:center">Pilih yang kamu butuhkan di bawah.</p>', color: '', bg: '' },
      { id: 2, pageId: 1, type: 'link', visible: true, highlight: true, title: 'Gabung grup resep gratis', url: 'https://example.com/grup', layout: 'default' },
      { id: 3, pageId: 1, type: 'product', visible: true, productId: 1 },
      { id: 4, pageId: 1, type: 'product', visible: true, productId: 3 },
      { id: 5, pageId: 1, type: 'video', visible: true, url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ' },
      { id: 6, pageId: 1, type: 'social', visible: true },
      { id: 7, pageId: 2, type: 'product', visible: true, productId: 2 },
    ],
    products: [
      product(1, 'r8kd2m4qpx7a', 'E-Book Resep Dapur Hemat', { price: 49000, compare: 99000, layout: 'besar', description: '40 resep harian di bawah Rp20.000, lengkap dengan daftar belanja.' }),
      product(2, 't3nv9c1hzb5e', 'Template Jadwal Konten 30 Hari', { priceType: 'pwyw', min: 10000, suggested: 25000, description: 'Spreadsheet siap isi untuk merencanakan konten sebulan.', questions: [{ label: 'Jenis usaha kamu', required: true }] }),
      product(3, 'c6yw0j8sfl2u', 'Checklist Jualan Pemula (Gratis)', { layout: 'ringkas', description: 'Satu halaman, langsung bisa dipraktikkan.' }),
    ],
    orders: [
      order(1, 'budi@example.com', 1, 'E-Book Resep Dapur Hemat', 49000, { uniq: 132, total: 49132 }),
      order(2, 'sari@example.com', 1, 'E-Book Resep Dapur Hemat', 49000, { status: 'reported', uniq: 411, total: 49411, report: { sender: 'Sari Dewi', bank: 'BCA' } }),
      order(3, 'andi@example.com', 2, 'Template Jadwal Konten 30 Hari', 25000, { status: 'pending', method: 'online' }),
      order(4, 'rina@example.com', 3, 'Checklist Jualan Pemula (Gratis)', 0, { method: 'free' }),
    ],
    vouchers: [{ id: 1, name: 'Diskon pembuka', code: 'HEMAT10', type: 'persen', value: 10, max: 10000, minBuy: 20000, quota: 50, used: 3, start: '2026-12-01', end: '2026-12-31', productIds: [], shown: true }],
    payment: { duitku: { on: true, merchant: 'D0000', mode: 'sandbox' }, banks: [{ bank: 'BCA', number: '1234567890', name: 'Dina Pratiwi' }], uniqueCode: true, expiryHours: 24 },
    next: { block: 8, page: 3, product: 4, order: 5, voucher: 2 },
  }
}

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.blocks) return v } catch {} return seed() }
const db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {} } catch { return {} } })()
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))

/** The text block's allow-list, simplified (SPEC 5): no scripts, frames, forms, handlers, or javascript: links. */
function sanitize(html) {
  const doc = new DOMParser().parseFromString(String(html), 'text/html')
  doc.querySelectorAll('script,iframe,form,object,embed,meta,link,base,input,button').forEach((e) => e.remove())
  doc.body.querySelectorAll('*').forEach((el) => [...el.attributes].forEach((a) => {
    if (a.name.startsWith('on') || /^\s*javascript:/i.test(a.value)) el.removeAttribute(a.name)
  }))
  return doc.body.innerHTML
}

const productById = (id) => db.products.find((p) => p.id === id)
const inWindow = (x) => (!x.from || x.from <= TODAY) && (!x.until || x.until >= TODAY)
const blockLive = (b) => b.visible && inWindow(b) && (b.type !== 'product' || (!productById(b.productId).deleted && inWindow(productById(b.productId))))
const productLive = (p) => !!p && !p.deleted && db.blocks.some((b) => b.productId === p.id && blockLive(b) && db.pages.find((g) => g.id === b.pageId)?.visible)

function voucherFor(code, product, subtotal) {
  const v = db.vouchers.find((x) => x.code === String(code).trim().toUpperCase()) || fail('Voucher tidak ditemukan.')
  if ((v.start && v.start > TODAY) || (v.end && v.end < TODAY)) fail('Voucher sudah tidak berlaku.')
  if (v.quota && v.used >= v.quota) fail('Kuota voucher habis.')
  if (v.productIds.length && !v.productIds.includes(product.id)) fail('Voucher tidak berlaku untuk produk ini.')
  if (subtotal < v.minBuy) fail('Minimal belanja ' + rp(v.minBuy) + '.')
  let d = v.type === 'persen' ? Math.floor(subtotal * v.value / 100) : v.value
  if (v.type === 'persen' && v.max) d = Math.min(d, v.max)
  return { voucher: v, discount: Math.min(d, subtotal) }
}

/** The amounts of a checkout, computed by the "server". */
function quote(product, { qty = 1, amount = 0, voucher = '' }) {
  qty = Math.max(1, qty | 0)
  let unit = product.price
  if (product.priceType === 'pwyw') { unit = amount; if (unit < product.min) fail('Minimal pembayaran ' + rp(product.min) + '.') }
  const subtotal = unit * qty
  const discount = voucher ? voucherFor(voucher, product, subtotal).discount : 0
  return { unit, qty, subtotal, discount, total: subtotal - discount }
}

const methods = (total) => [
  ...(db.payment.duitku.on && total >= 10000 ? [{ id: 'online', label: 'Pembayaran Online (QRIS, VA, e-wallet)' }] : []),
  ...(db.payment.banks.length ? [{ id: 'transfer', label: 'Transfer Bank' }] : []),
]

window.S = {
  db, today: TODAY, save, rp, esc, sanitize, productById, productLive, blockLive, quote, methods, ui, saveUi,
  reset() { [KEY, KEY + '-ui'].forEach((k) => localStorage.removeItem(k)); location.reload() },
  get role() { return ui.role ?? 'admin' }, set role(r) { ui.role = r; saveUi() },
  labels: { pending: 'Menunggu Pembayaran', reported: 'Perlu Konfirmasi', paid: 'Lunas', cancelled: 'Dibatalkan', expired: 'Kedaluwarsa' },
  badge: (s) => `<span class="badge ${{ pending: 'badge-secondary', reported: 'badge-warning', paid: 'badge-success', cancelled: 'badge-destructive', expired: 'badge-outline' }[s]}">${window.S.labels[s]}</span>`,

  addPage(title) {
    title = String(title || '').trim() || fail('Judul wajib diisi.')
    if (db.pages.length >= 10) fail('Maksimal 10 halaman.')
    const page = { id: db.next.page++, title, visible: true }
    db.pages.push(page); save(); return page
  },

  saveBlock(data) {
    const b = { visible: true, ...data }
    if (b.type === 'link') {
      if (!b.title?.trim()) fail('Judul wajib diisi.')
      if (!isUrl(b.url)) fail('Alamat link harus diawali http:// atau https://.')
    }
    if (b.type === 'video' && !/^https?:\/\/(www\.)?(youtube\.com|youtu\.be|tiktok\.com)\//i.test(b.url)) fail('Hanya link YouTube atau TikTok.')
    if (b.type === 'text') { b.html = sanitize(b.html); if (!b.html.replace(/<[^>]*>/g, '').trim() && !/<img/i.test(b.html)) fail('Teks wajib diisi.') }
    if (b.id) Object.assign(db.blocks.find((x) => x.id === b.id), b)
    else { b.id = db.next.block++; db.blocks.push(b) }
    save(); return b
  },

  /** `to` is the index among the page's blocks. */
  moveBlock(id, to) {
    const b = db.blocks.find((x) => x.id === id)
    const rest = db.blocks.filter((x) => x.pageId === b.pageId && x.id !== id)
    rest.splice(Math.max(0, Math.min(to, rest.length)), 0, b)
    db.blocks = [...db.blocks.filter((x) => x.pageId !== b.pageId), ...rest]
    save()
  },

  duplicateBlock(id) {
    const b = db.blocks.find((x) => x.id === id)
    const copy = { ...b, id: db.next.block++ }
    if (b.type === 'product') {
      const p = structuredClone(productById(b.productId))
      p.id = db.next.product++; p.code = newCode(); p.title += ' (salinan)'
      db.products.push(p); copy.productId = p.id
    }
    db.blocks.splice(db.blocks.indexOf(b) + 1, 0, copy); save()
  },

  deleteBlock(id) {
    const b = db.blocks.find((x) => x.id === id)
    if (b.type === 'product') productById(b.productId).deleted = true
    db.blocks = db.blocks.filter((x) => x.id !== id)
    save()
  },

  saveProduct(data, pageId) {
    const p = { ...data }
    if (!p.title?.trim()) fail('Judul wajib diisi.')
    p.files = p.files.filter((f) => f.name || f.url)
    if (!p.files.length) fail('Tambahkan minimal satu file atau link.')
    if (p.files.length > 10) fail('Maksimal 10 file dan link.')
    for (const f of p.files) if (f.kind === 'link' && !isUrl(f.url)) fail('Alamat link harus diawali http:// atau https://.')
    if (p.priceType === 'fixed') {
      if (p.price !== 0 && p.price < 1000) fail('Harga minimal Rp1.000 atau 0 untuk gratis.')
      if (p.compare && p.compare <= p.price) fail('Harga coret harus lebih tinggi dari harga jual.')
    }
    if (p.id) Object.assign(productById(p.id), p)
    else {
      p.id = db.next.product++; p.code = newCode(); p.deleted = false
      db.products.push(p); db.blocks.push({ id: db.next.block++, pageId, type: 'product', visible: true, productId: p.id })
    }
    save(); return p
  },

  createOrder(productId, f) {
    const p = productById(productId)
    if (!productLive(p)) fail('Produk tidak ditemukan.')
    if (!db.mailReady) fail('Toko belum menerima pesanan.')
    if (!isEmail(f.email)) fail('Email tidak valid.')
    const q = quote(p, f)
    if (p.stock !== null && q.qty > p.stock) fail('Stok tidak mencukupi.')
    if (p.maxPerOrder && q.qty > p.maxPerOrder) fail(`Maksimal ${p.maxPerOrder} per pesanan.`)
    if (p.askName === 'required' && !f.name?.trim()) fail('Nama wajib diisi.')
    if (p.askPhone === 'required' && !f.phone?.trim()) fail('Nomor telepon wajib diisi.')
    p.questions.forEach((x, i) => { if (x.required && !f.answers[i]?.trim()) fail(`${x.label} wajib diisi.`) })
    if (!f.consent) fail('Setujui syarat terlebih dahulu.')
    const method = q.total === 0 ? 'free' : f.method || fail('Pilih metode pembayaran.')
    if (method !== 'free' && !methods(q.total).some((m) => m.id === method)) fail('Pilih metode pembayaran.')
    let uniq = 0
    if (method === 'transfer' && db.payment.uniqueCode) {
      do uniq = 1 + Math.floor(Math.random() * 999)
      while (db.orders.some((o) => o.status === 'pending' && o.total === q.total + uniq))
    }
    if (f.voucher) voucherFor(f.voucher, p, q.subtotal).voucher.used++
    if (p.stock !== null) p.stock -= q.qty
    const o = {
      number: 'KL-261216-' + String(db.next.order++).padStart(4, '0'), secret: newCode(), email: f.email.trim().toLowerCase(),
      name: f.name, phone: f.phone, answers: f.answers, productId: p.id, title: p.title, price: q.unit, qty: q.qty,
      subtotal: q.subtotal, discount: q.discount, voucher: f.voucher ? f.voucher.toUpperCase() : '', uniq,
      total: q.total + uniq, method, status: method === 'free' ? 'paid' : 'pending', createdAt: TODAY, note: '', events: ['Pesanan dibuat'],
    }
    db.orders.push(o); save(); return o
  },

  /** Status changes of an order: report (buyer), confirm, reject, cancel, pay (Duitku). */
  act(number, action, data = {}) {
    const o = db.orders.find((x) => x.number === number)
    if (action === 'report') { if (!data.sender?.trim() || !data.bank?.trim()) fail('Nama pengirim dan bank wajib diisi.'); o.status = 'reported'; o.report = data; o.events.push('Pembeli melaporkan transfer') }
    if (action === 'confirm') { o.status = 'paid'; o.events.push('Pembayaran dikonfirmasi') }
    if (action === 'pay') { o.status = 'paid'; o.events.push('Dibayar lewat Duitku') }
    if (action === 'reject') { o.status = 'pending'; o.events.push('Laporan transfer ditolak') }
    if (action === 'cancel') {
      o.status = 'cancelled'; o.events.push('Pesanan dibatalkan')
      const p = productById(o.productId); if (p && p.stock !== null) p.stock += o.qty
      const v = db.vouchers.find((x) => x.code === o.voucher); if (v) v.used--
    }
    save()
  },

  saveVoucher(v) {
    if (!v.name?.trim()) fail('Nama wajib diisi.')
    v.code = String(v.code).trim().toUpperCase()
    if (!/^[A-Z0-9]{3,20}$/.test(v.code)) fail('Kode 3 sampai 20 huruf atau angka.')
    if (db.vouchers.some((x) => x.code === v.code && x.id !== v.id)) fail('Kode sudah dipakai.')
    if (v.type === 'persen' && (v.value < 1 || v.value > 100)) fail('Persentase 1 sampai 100.')
    if (v.type === 'nominal' && v.value < 1) fail('Nominal potongan wajib diisi.')
    if (v.start && v.end && v.end < v.start) fail('Tanggal berakhir harus setelah tanggal mulai.')
    if (v.id) Object.assign(db.vouchers.find((x) => x.id === v.id), v)
    else db.vouchers.push({ ...v, id: db.next.voucher++, used: 0 })
    save()
  },

  requestCode(email) {
    email = String(email).trim().toLowerCase()
    if (!isEmail(email)) fail('Email tidak valid.')
    const known = db.orders.some((o) => o.email === email)
    ui.code = { email, code: known ? String(Math.floor(100000 + Math.random() * 900000)) : null, tries: 0, until: Date.now() + 600000 }
    saveUi()
    return 'Jika email ini punya pesanan, kode sudah dikirim.'
  },
  verifyCode(code) {
    const c = ui.code
    if (!c || Date.now() > c.until || c.tries >= 5 || c.code !== String(code).trim()) { if (c) { c.tries++; saveUi() } fail('Kode salah atau kedaluwarsa.') }
    ui.buyer = c.email; ui.code = null; saveUi()
  },
}
})()
