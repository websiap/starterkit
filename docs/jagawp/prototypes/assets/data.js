// Prototype data, roles, and domain rules (../SPEC.md), kept in localStorage so an action on one page shows on the
// others. "Reset data" in the prototype bar restores the seed. Prototype only: the real rules run in the Durable
// Object, and contacting a site is simulated with timers. Site names other than zaduna.my.id are fictional.
// Bump the version in KEY when the seed's shape changes.
(() => {
const KEY = 'jagawp-proto-v1'
const TODAY = '2026-12-17'
const NOW = () => new Date().toISOString()
const ago = (minutes) => new Date(Date.now() - minutes * 60000).toISOString()

/** The app around the pages: its name, roles (the viewer switch), and sidebar (assets/shell.js). */
window.PROTO = {
  app: { name: 'Jagawp', tagline: 'Pengelola WordPress', home: 'app-situs.html' },
  roles: [
    { id: 'admin', label: 'Admin', user: { name: 'Pemilik', detail: 'Admin' } },
    { id: 'member', label: 'Member', user: { name: 'Akun Member', detail: 'Member' } },
  ],
  nav: [
    { label: null, items: [
      { id: 'situs', label: 'Situs', icon: 'globe', href: 'app-situs.html' },
      { id: 'pembaruan', label: 'Pembaruan', icon: 'refresh-cw', href: 'app-pembaruan.html' },
      { id: 'aktivitas', label: 'Aktivitas', icon: 'history', href: 'app-aktivitas.html' },
    ] },
    { label: 'Pengelolaan', roles: ['admin'], items: [
      { id: 'pengguna', label: 'Pengguna', icon: 'user-cog', href: '#' },
      { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: '#' },
      { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#' },
    ] },
  ],
}

const P_ = (slug, name, version, update = null, extra = {}) => ({ slug, name, version, active: true, update, ...extra })
function seed() {
  const sites = [
    { id: 1, name: 'Zaduna', url: 'https://zaduna.my.id', status: 'connected', tags: ['pribadi'], wp: '7.2', php: '8.3', connector: '0.1.0', fileMods: true,
      admins: ['zaduna', 'editor-utama'], loginUser: 'zaduna', lastSyncAt: ago(42), notes: 'Di belakang Cloudflare. ACF PRO berlisensi.',
      plugins: [P_('advanced-custom-fields-pro', 'Advanced Custom Fields PRO', '6.8.13.1', null, { premium: true }), P_('query-monitor', 'Query Monitor', '4.2.0'), P_('simple-history', 'Simple History', '5.38.0'), P_('cache-enabler', 'Cache Enabler', '1.8.17')],
      themes: [{ slug: 'oxygen-is-not-a-theme', name: 'Oxygen', version: '6.2.3', active: true, update: null }], core: null, translations: 0 },
    { id: 2, name: 'Toko Batik Sekar', url: 'https://batiksekar.co.id', status: 'connected', tags: ['klien', 'toko'], wp: '7.1.2', php: '8.3', connector: '0.1.0', fileMods: true,
      admins: ['sekar', 'jagawp-admin'], loginUser: 'jagawp-admin', lastSyncAt: ago(65), notes: '',
      plugins: [P_('woocommerce', 'WooCommerce', '10.3.1', '10.4.0'), P_('wordpress-seo', 'Yoast SEO', '27.1', '27.3'), P_('contact-form-7', 'Contact Form 7', '6.2.1', '6.2.2'), P_('litespeed-cache', 'LiteSpeed Cache', '7.6', null)],
      themes: [{ slug: 'astra', name: 'Astra', version: '4.12.0', active: true, update: '4.12.2' }], core: '7.2', translations: 3 },
    { id: 3, name: 'Klinik Gigi Senyum', url: 'https://klinikgigisenyum.id', status: 'connected', tags: ['klien'], wp: '7.2', php: '8.4', connector: '0.1.0', fileMods: true,
      admins: ['admin-klinik'], loginUser: 'admin-klinik', lastSyncAt: ago(70), notes: 'Pemilik minta update di luar jam praktik.',
      plugins: [P_('wordpress-seo', 'Yoast SEO', '27.1', '27.3'), P_('elementor', 'Elementor', '3.33.0', '3.34.1'), P_('elementor-pro', 'Elementor Pro', '3.33.0', '3.34.0', { premium: true, nopackage: true }), P_('wpforms-lite', 'WPForms Lite', '1.9.8', null)],
      themes: [{ slug: 'hello-elementor', name: 'Hello Elementor', version: '3.4.4', active: true, update: null }], core: null, translations: 1 },
    { id: 4, name: 'Pesantren Al-Hikmah', url: 'https://alhikmah.sch.id', status: 'connected', tags: ['klien', 'sekolah'], wp: '7.1.2', php: '8.3', connector: '0.1.0', fileMods: true,
      admins: ['operator', 'jagawp-admin'], loginUser: 'operator', lastSyncAt: ago(66), notes: '', breaksAfter: 'the-events-calendar',
      plugins: [P_('the-events-calendar', 'The Events Calendar', '6.15.0', '6.16.0'), P_('wordpress-seo', 'Yoast SEO', '27.1', '27.3'), P_('contact-form-7', 'Contact Form 7', '6.2.1', '6.2.2')],
      themes: [{ slug: 'generatepress', name: 'GeneratePress', version: '3.6.0', active: true, update: '3.6.1' }], core: '7.2', translations: 2 },
    { id: 5, name: 'Blog Resep Nusantara', url: 'https://resepnusantara.web.id', status: 'connected', tags: ['pribadi'], wp: '7.2', php: '8.3', connector: '0.1.0', fileMods: false,
      admins: ['dapur'], loginUser: 'dapur', lastSyncAt: ago(80), notes: 'Hosting mengunci file (DISALLOW_FILE_MODS).',
      plugins: [P_('wp-recipe-maker', 'WP Recipe Maker', '10.1.0', '10.2.0'), P_('akismet', 'Akismet Anti-spam', '5.7.2', null)],
      themes: [{ slug: 'kadence', name: 'Kadence', version: '1.4.2', active: true, update: null }], core: null, translations: 0 },
    { id: 6, name: 'Koperasi Maju Bersama', url: 'https://kopmajubersama.or.id', status: 'error', error: 'Diblokir firewall situs (403 dari Wordfence).', tags: ['klien'], wp: '7.0.4', php: '8.3', connector: '0.1.0', fileMods: true,
      admins: ['ketua'], loginUser: 'ketua', lastSyncAt: ago(60 * 24 * 3), notes: '',
      plugins: [P_('wordfence', 'Wordfence Security', '8.1.0', '8.1.2'), P_('wordpress-seo', 'Yoast SEO', '26.8', '27.3')],
      themes: [{ slug: 'twentytwentyfive', name: 'Twenty Twenty-Five', version: '1.3', active: true, update: '1.4' }], core: '7.2', translations: 0 },
    { id: 7, name: 'Portofolio Arsitek Rumah Kayu', url: 'https://rumahkayu.studio', status: 'paused', tags: ['klien'], wp: '7.2', php: '8.3', connector: '0.1.0', fileMods: true,
      admins: ['studio'], loginUser: 'studio', lastSyncAt: ago(60 * 24 * 12), notes: 'Dijeda: kontrak klien sedang diperpanjang.',
      plugins: [P_('wordpress-seo', 'Yoast SEO', '27.1', '27.3')], themes: [], core: null, translations: 0 },
  ]
  const activity = [
    { id: 3, at: ago(42), actor: 'Pemilik', siteId: 1, siteName: 'Zaduna', action: 'Sinkronkan', target: '', result: 'berhasil', detail: '' },
    { id: 2, at: ago(60 * 5), actor: 'Pemilik', siteId: 3, siteName: 'Klinik Gigi Senyum', action: 'Login WP Admin', target: 'admin-klinik', result: 'berhasil', detail: '' },
    { id: 1, at: ago(60 * 24 * 3), actor: 'Sistem', siteId: 6, siteName: 'Koperasi Maju Bersama', action: 'Sinkronkan', target: '', result: 'gagal', detail: 'Diblokir firewall situs (403 dari Wordfence).' },
  ]
  return { sites, activity, batches: [], pending: [], next: { site: 8, activity: 4, batch: 1 } }
}

const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && v.sites) return v } catch {} return seed() }
const db = load()
const save = () => localStorage.setItem(KEY, JSON.stringify(db))
const ui = (() => { try { return JSON.parse(localStorage.getItem(KEY + '-ui')) || {} } catch { return {} } })()
const saveUi = () => localStorage.setItem(KEY + '-ui', JSON.stringify(ui))
const fail = (message) => { throw new Error(message) }
const KIND_ORDER = { plugin: 0, theme: 1, translation: 2, core: 3 }
const KIND_LABEL = { plugin: 'Plugin', theme: 'Tema', translation: 'Terjemahan', core: 'WordPress' }

function log(site, action, target, result, detail = '') {
  db.activity.unshift({ id: db.next.activity++, at: NOW(), actor: S.role === 'admin' ? 'Pemilik' : 'Sistem', siteId: site?.id ?? null, siteName: site?.name ?? '', action, target, result, detail })
}
// SPEC §2: a site the user may not see, or that does not exist, answers 404.
function site(id) {
  const s = S.role === 'admin' ? db.sites.find((x) => x.id === Number(id)) : null
  return s || fail('Situs tidak ditemukan.')
}
function updatesOf(s) {
  const out = []
  for (const p of s.plugins) if (p.update) out.push({ siteId: s.id, kind: 'plugin', slug: p.slug, name: p.name, from: p.version, to: p.update })
  for (const t of s.themes) if (t.update) out.push({ siteId: s.id, kind: 'theme', slug: t.slug, name: t.name, from: t.version, to: t.update })
  if (s.translations) out.push({ siteId: s.id, kind: 'translation', slug: 'translations', name: `${s.translations} terjemahan`, from: '', to: '' })
  if (s.core) out.push({ siteId: s.id, kind: 'core', slug: 'wordpress', name: 'WordPress', from: s.wp, to: s.core })
  return out
}
const key = (u) => `${u.siteId}:${u.kind}:${u.slug}`
const httpsPublic = (url) => {
  let u; try { u = new URL(url) } catch { return false }
  return u.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname) && u.hostname.includes('.')
}
const newCode = (siteId) => 'JGW1.' + btoa(JSON.stringify({ d: location.host || 'jagawp.example', s: siteId, t: Math.random().toString(36).slice(2, 10) })).replace(/=+$/, '')

/** Shared markup of Jagawp pages. */
window.J = {
  status(s) {
    if (s.syncing) return '<span class="badge badge-secondary"><i data-lucide="loader" class="animate-spin"></i>Menyinkronkan</span>'
    return ({ connected: '<span class="badge badge-success">Terhubung</span>', pending: '<span class="badge badge-secondary">Menunggu kode</span>',
      error: '<span class="badge badge-destructive">Bermasalah</span>', paused: '<span class="badge badge-outline">Dijeda</span>' })[s.status]
  },
  tags: (s) => s.tags.map((t) => `<span class="badge badge-outline">${UI.esc(t)}</span>`).join(' '),
}

window.S = {
  db, today: TODAY, save, KIND_LABEL,
  reset() { [KEY, KEY + '-ui'].forEach((k) => localStorage.removeItem(k)); location.reload() },
  get role() { return ui.role ?? window.PROTO.roles[0].id }, set role(r) { ui.role = r; saveUi() },
  /** Sites this viewer may see (SPEC §2: a member sees none). */
  sites() { return S.role === 'admin' ? db.sites : [] },
  site,
  updatesOf,
  updates() { return S.sites().filter((s) => s.status === 'connected').flatMap(updatesOf) },
  key,
  /** Relative time in Indonesian. */
  ago(iso) {
    if (!iso) return 'belum pernah'
    const m = Math.round((Date.now() - new Date(iso)) / 60000)
    if (m < 1) return 'baru saja'
    if (m < 60) return `${m} menit lalu`
    if (m < 60 * 24) return `${Math.round(m / 60)} jam lalu`
    return `${Math.round(m / 60 / 24)} hari lalu`
  },
  time: (iso) => new Date(iso).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),

  /** SPEC §4 step 1: a new site and its connection code, shown once, valid 30 minutes. */
  addSite(name) {
    name = String(name || '').trim()
    if (!name) fail('Nama situs wajib diisi.')
    if (S.role !== 'admin') fail('Situs tidak ditemukan.')
    const s = { id: db.next.site++, name, url: '', status: 'pending', tags: [], admins: [], loginUser: '', lastSyncAt: null, notes: '', plugins: [], themes: [], core: null, translations: 0, fileMods: true }
    db.sites.push(s)
    db.pending.push({ siteId: s.id, expiresAt: new Date(Date.now() + 30 * 60000).toISOString() })
    log(s, 'Tambah situs', '', 'berhasil'); save()
    return { site: s, code: newCode(s.id) }
  },
  /** Simulates the connector's enrolment (SPEC §4 steps 3–4) with the address the site reports. */
  simulateEnroll(siteId, url, outcome = 'ok') {
    const s = site(siteId)
    const p = db.pending.find((x) => x.siteId === s.id)
    if (!p || new Date(p.expiresAt) < new Date()) fail('Kode koneksi tidak berlaku. Buat kode baru di dashboard.')
    url = String(url || '').trim().replace(/\/+$/, '')
    if (!httpsPublic(url)) fail('Alamat situs harus HTTPS dan bisa dibuka dari internet.')
    if (db.sites.some((x) => x.id !== s.id && x.status !== 'pending' && x.url === url)) fail('Situs ini sudah terhubung.')
    db.pending = db.pending.filter((x) => x !== p)
    s.url = url
    if (outcome === 'ok') {
      Object.assign(s, { status: 'connected', error: '', wp: '7.2', php: '8.3', connector: '0.1.0', admins: ['admin'], loginUser: 'admin', lastSyncAt: NOW(),
        plugins: [P_('wordpress-seo', 'Yoast SEO', '27.1', '27.3'), P_('akismet', 'Akismet Anti-spam', '5.7.2')], themes: [{ slug: 'astra', name: 'Astra', version: '4.12.2', active: true, update: null }] })
      log(s, 'Hubungkan', url, 'berhasil')
    } else {
      Object.assign(s, { status: 'error', error: 'Waktu habis: situs tidak menjawab dalam 120 detik.' })
      log(s, 'Hubungkan', url, 'gagal', s.error)
    }
    save(); return s
  },
  /** SPEC §4: a new key pair and code for the same site; history stays. */
  reconnect(siteId) {
    const s = site(siteId)
    db.pending = db.pending.filter((x) => x.siteId !== s.id)
    db.pending.push({ siteId: s.id, expiresAt: new Date(Date.now() + 30 * 60000).toISOString() })
    log(s, 'Hubungkan ulang', '', 'berhasil'); save()
    return newCode(s.id)
  },
  /** SPEC §4: removed either way; the message says whether the connector forgot its key. */
  removeSite(siteId) {
    const s = site(siteId)
    const reached = s.status === 'connected'
    db.sites = db.sites.filter((x) => x !== s)
    db.pending = db.pending.filter((x) => x.siteId !== s.id)
    log(s, 'Hapus situs', '', 'berhasil', reached ? 'Connector menghapus kuncinya.' : 'Connector tidak bisa dihubungi; kuncinya tetap ada di situs.')
    save()
    return reached ? `${s.name} dihapus. Connector di situs sudah menghapus kuncinya.` : `${s.name} dihapus dari dashboard. Situs tidak bisa dihubungi, jadi hapus plugin Connector Jagawp di sana secara manual.`
  },
  setPaused(siteId, paused) {
    const s = site(siteId)
    if (paused && s.status !== 'connected' && s.status !== 'error') fail('Hanya situs yang terhubung yang bisa dijeda.')
    s.status = paused ? 'paused' : 'connected'
    if (!paused) s.error = ''
    log(s, paused ? 'Jeda' : 'Lanjutkan', '', 'berhasil'); save()
  },
  setLoginUser(siteId, user) { const s = site(siteId); if (!s.admins.includes(user)) fail('Pengguna login bukan administrator di situs ini. Pilih pengguna lain.'); s.loginUser = user; log(s, 'Ubah pengguna login', user, 'berhasil'); save() },
  setNotes(siteId, notes) { const s = site(siteId); s.notes = String(notes || '').slice(0, 2000); save() },
  setTags(siteId, text) {
    const s = site(siteId)
    s.tags = [...new Set(String(text || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))].slice(0, 10); save()
  },
  /** SPEC §6: a signed link, 60 seconds, once. The prototype only logs it. */
  login(siteId) {
    const s = site(siteId)
    if (s.status === 'paused') fail('Situs sedang dijeda.')
    if (s.status !== 'connected') fail('Situs tidak terhubung. Coba sinkronkan atau hubungkan ulang.')
    log(s, 'Login WP Admin', s.loginUser, 'berhasil'); save()
    return `Membuka ${s.url}/wp-admin sebagai ${s.loginUser} (di aplikasi: tab baru, tautan sekali pakai 60 detik).`
  },
  /** SPEC §5: start syncs; the page finishes them with finishSync after a delay (simulated site call). */
  startSync(ids) {
    const list = ids.map(site)
    const skipped = list.filter((s) => s.status === 'paused' || s.status === 'pending')
    const run = list.filter((s) => !skipped.includes(s))
    run.forEach((s) => { s.syncing = true })
    save()
    return { run: run.map((s) => s.id), skipped: skipped.length }
  },
  finishSync(id) {
    const s = db.sites.find((x) => x.id === id); if (!s) return
    s.syncing = false
    if (s.id === 6) { s.error = 'Diblokir firewall situs (403 dari Wordfence).'; log(s, 'Sinkronkan', '', 'gagal', s.error) }
    else { s.status = 'connected'; s.error = ''; s.lastSyncAt = NOW(); log(s, 'Sinkronkan', '', 'berhasil') }
    save()
  },

  /** SPEC §7: one job per item, per site in the order plugin, theme, translation, core. */
  startBatch(keys) {
    if (S.role !== 'admin') fail('Situs tidak ditemukan.')
    const chosen = S.updates().filter((u) => keys.includes(key(u)))
    if (!chosen.length) fail('Pilih minimal satu pembaruan.')
    chosen.sort((a, b) => a.siteId - b.siteId || KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    const b = { id: db.next.batch++, createdAt: NOW(), items: chosen.map((u) => ({ ...u, status: 'queued', message: '' })), homeChecked: [] }
    db.batches.unshift(b)
    for (const sid of new Set(chosen.map((u) => u.siteId))) log(db.sites.find((s) => s.id === sid), 'Mulai pembaruan', `${chosen.filter((u) => u.siteId === sid).length} item`, 'berhasil', `Tugas #${b.id}`)
    save(); return b
  },
  batch(id) { return db.batches.find((b) => b.id === Number(id)) || fail('Tugas tidak ditemukan.') },
  /**
   * One step of the simulated alarm: at most four sites at once, one job per site. A running item finishes; the
   * home page is opened again; a page that was fine and now breaks cancels the rest of that site (SPEC §7).
   */
  tick(id) {
    const b = S.batch(id)
    const bySite = [...new Set(b.items.map((i) => i.siteId))]
    let active = 0
    for (const sid of bySite) {
      if (active >= 4) break
      const items = b.items.filter((i) => i.siteId === sid)
      const s = db.sites.find((x) => x.id === sid)
      const running = items.find((i) => i.status === 'running')
      if (running) {
        active++
        const plugin = s?.plugins.find((p) => p.slug === running.slug)
        if (!s) { running.status = 'failed'; running.message = 'Situs sudah dihapus.' }
        else if (!s.fileMods) { running.status = 'failed'; running.message = 'Situs ini melarang perubahan file (DISALLOW_FILE_MODS).' }
        else if (plugin?.nopackage) { running.status = 'failed'; running.message = 'Lisensi plugin ini tidak aktif atau pembaruannya harus dilakukan manual.' }
        else {
          running.status = 'done'
          if (running.kind === 'plugin') { plugin.version = plugin.update; plugin.update = null }
          if (running.kind === 'theme') { const t = s.themes.find((x) => x.slug === running.slug); t.version = t.update; t.update = null }
          if (running.kind === 'translation') s.translations = 0
          if (running.kind === 'core') { s.wp = s.core; s.core = null }
          if (s.breaksAfter === running.slug) {
            running.message = 'Diperbarui, tetapi beranda menjawab 500 sesudahnya.'
            for (const rest of items.filter((i) => i.status === 'queued')) { rest.status = 'cancelled'; rest.message = `Dihentikan: beranda bermasalah setelah memperbarui ${running.name}.` }
          }
        }
        if (s) log(s, `Perbarui ${KIND_LABEL[running.kind].toLowerCase()}`, `${running.name}${running.to ? ' ' + running.to : ''}`, running.status === 'done' ? 'berhasil' : 'gagal', running.message)
        continue
      }
      const next = items.find((i) => i.status === 'queued')
      if (next) {
        active++
        if (!b.homeChecked.includes(sid)) b.homeChecked.push(sid)
        next.status = 'running'
      }
    }
    save()
    return b.items.every((i) => !['queued', 'running'].includes(i.status))
  },
}

// A message carried over a page change (after removing a site, say).
document.addEventListener('DOMContentLoaded', () => {
  const m = sessionStorage.getItem('toast')
  if (m) { sessionStorage.removeItem('toast'); setTimeout(() => P.toast(m), 300) }
})
})()
