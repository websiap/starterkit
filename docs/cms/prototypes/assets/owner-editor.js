// The entry editor: one screen for every content type. Articles and products get the visual text editor; pages are built
// from blocks with a preview beside them (SPEC §7.2, §7.4).
(() => {
const { db, esc, uid, slugify, safeUrl, when, icon, toast, dialog, confirmDialog, pickImage, sortable, moveIn, block, shell, paintSidebar, upgradePages, toBlocks, TYPES, STATUS, ME, OTHER } = window.O
const { render: renderSite, clean, textOf } = window.Site

const query = new URLSearchParams(location.search)
let entry = query.get('id') ? db.entry(query.get('id')) : null
const type = entry?.type || (TYPES[query.get('type')] ? query.get('type') : 'artikel')
const info = TYPES[type]
const isPage = type === 'halaman'
const blank = () => ({ judul: '', alamat: '', deskripsi: '', noindex: false, bagikan: null, cover: null, ...(isPage ? { parent: null, blocks: [] } : type === 'artikel' ? { ringkasan: '', kategori: null, isi: '' } : type === 'produk' ? { harga: '', isi: '' } : type === 'kategori' ? { ringkasan: '' } : { tanggal: '', tempat: '', isi: '' }) })

let work = entry ? structuredClone(entry.draft) : blank()
let base = entry ? entry.seq : 0
let dirty = false
let addressTouched = !!entry
let errors = {}
const open = new Set()
/** Deleted blocks, offered back in their place until the page is saved. */
let removed = []
/** A page written before blocks: it keeps the text editor until the pages are upgraded. */
const legacy = () => isPage && work.blocks === undefined
const $ = (selector, root = document) => root.querySelector(selector)

// ---------------------------------------------------------------- rules
function validate(d, publishing) {
  const out = {}
  if (!d.judul.trim()) out.judul = 'Judul wajib diisi.'
  if (!d.alamat) out.alamat = 'Alamat halaman wajib diisi.'
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(d.alamat)) out.alamat = 'Pakai huruf kecil, angka, dan tanda hubung saja.'
  else {
    const clash = db.entries(type).find((e) => e.id !== entry?.id && e.draft.alamat === d.alamat && (!isPage || e.draft.parent === d.parent))
    if (clash) out.alamat = `Alamat ini sudah dipakai “${db.title(clash)}”. Pilih alamat lain.`
  }
  if (type === 'produk' && d.harga !== '' && !/^\d{1,12}$/.test(d.harga)) out.harga = 'Harga hanya angka, tanpa titik atau “Rp”.'
  if (!publishing) return out
  if (type === 'artikel' && !textOf(d.isi) && !d.isi.includes('<img')) out.isi = 'Isi wajib diisi sebelum diterbitkan.'
  if (type === 'acara' && !d.tanggal) out.tanggal = 'Tanggal wajib diisi sebelum diterbitkan.'
  if (isPage && d.blocks === undefined && !textOf(d.isi)) out.isi = 'Isi wajib diisi sebelum diterbitkan.'
  if (isPage && d.blocks) {
    const count = {}
    for (const b of d.blocks) {
      const spec = BLOCKS[b.type]
      count[b.type] = (count[b.type] || 0) + 1
      if (!spec || b.hidden) continue
      const check = (fields, data, path, name) => {
        for (const [key, label, kind, required] of fields) {
          const value = String(data[key] ?? '')
          const where = `b.${b.id}.${path}${key}`
          if (required && !(kind === 'rich' ? textOf(value) : value.trim())) out[where] = `${name}: ${label} wajib diisi.`
          else if (kind === 'url' && value && !safeUrl(value)) out[where] = `${name}: alamat tombol harus diawali https:// atau “/”.`
          else if (kind === 'phone' && value && !/^\d{8,15}$/.test(value)) out[where] = `${name}: tulis nomor dengan kode negara, angka saja. Contoh 6281234567890.`
        }
      }
      check(spec.fields, b.data, '', `${spec.label} ${count[b.type]}`)
      if (spec.rows) {
        if (!b.data.items.length) out[`b.${b.id}.items`] = `${spec.label}: tambahkan paling sedikit satu ${spec.rows.label.toLowerCase()}.`
        b.data.items.forEach((item, i) => check(spec.rows.fields, item, `items.${i}.`, `${spec.rows.label} ${i + 1}`))
      }
      if (b.type === 'peta' && !b.data.alamat.trim() && !db.S.site.address) out[`b.${b.id}.alamat`] = `${spec.label}: tulis alamatnya, atau isi alamat di layar Tampilan.`
    }
  }
  return out
}

// ---------------------------------------------------------------- blocks
const F = (key, label, kind = 'text', required = false) => [key, label, kind, required]
const BLOCKS = {
  hero: { label: 'Pembuka', about: 'Judul besar, gambar, tombol', fields: [F('judul', 'Judul', 'text', true), F('teks', 'Kalimat pendek', 'area'), F('gambar', 'Gambar', 'image'), F('tombol', 'Tulisan tombol'), F('tautan', 'Tombol menuju', 'url')], art: '<rect x="20" y="8" width="60" height="22" rx="3" opacity=".35"/><rect x="25" y="35" width="50" height="6" rx="2"/><rect x="38" y="46" width="24" height="7" rx="3" opacity=".6"/>' },
  teks: { label: 'Teks', about: 'Tulisan dengan judul dan daftar', fields: [F('judul', 'Judul'), F('isi', 'Isi', 'rich', true)], art: '<rect x="15" y="10" width="40" height="7" rx="2"/><path d="M15 25h70v4H15zM15 34h70v4H15zM15 43h50v4H15z" opacity=".45"/>' },
  gambarteks: { label: 'Gambar dan teks', about: 'Foto di samping tulisan', fields: [F('gambar', 'Gambar', 'image', true), F('alt', 'Keterangan gambar untuk pembaca layar'), F('judul', 'Judul'), F('teks', 'Teks', 'area'), F('posisi', 'Posisi gambar', 'side')], art: '<rect x="10" y="12" width="36" height="36" rx="3" opacity=".35"/><rect x="54" y="16" width="34" height="6" rx="2"/><path d="M54 28h36v4H54zM54 36h30v4H54z" opacity=".45"/>' },
  galeri: { label: 'Galeri', about: 'Beberapa foto berjajar', fields: [F('judul', 'Judul')], rows: { label: 'Foto', compact: true, fields: [F('gambar', 'Gambar', 'image', true), F('keterangan', 'Keterangan foto')] }, art: '<path d="M10 15h24v30H10zM38 15h24v30H38zM66 15h24v30H66z" opacity=".35"/>' },
  keunggulan: { label: 'Keunggulan', about: 'Alasan memilih Anda, berjajar', fields: [F('judul', 'Judul')], rows: { label: 'Keunggulan', fields: [F('judul', 'Nama keunggulan', 'text', true), F('teks', 'Penjelasan singkat', 'area'), F('gambar', 'Gambar kecil', 'image')] }, art: '<circle cx="22" cy="18" r="8"/><circle cx="50" cy="18" r="8"/><circle cx="78" cy="18" r="8"/><path d="M12 34h20v4H12zM40 34h20v4H40zM68 34h20v4H68z"/><path d="M12 43h20v3H12zM40 43h20v3H40zM68 43h20v3H68z" opacity=".4"/>' },
  testimoni: { label: 'Testimoni', about: 'Kata pelanggan', fields: [F('judul', 'Judul')], rows: { label: 'Testimoni', fields: [F('nama', 'Nama', 'text', true), F('kutipan', 'Kata mereka', 'area', true), F('peran', 'Siapa mereka')] }, art: '<path d="M10 12h37v36H10zM53 12h37v36H53z" opacity=".25"/><path d="M16 20h25v4H16zM16 28h20v4H16zM59 20h25v4H59zM59 28h18v4H59z"/>' },
  faq: { label: 'Tanya jawab', about: 'Pertanyaan yang sering ditanyakan', fields: [F('judul', 'Judul')], rows: { label: 'Pertanyaan', fields: [F('tanya', 'Pertanyaan', 'text', true), F('jawab', 'Jawaban', 'area', true)] }, art: '<path d="M10 12h80v8H10zM10 26h80v8H10zM10 40h80v8H10z" opacity=".3"/><path d="M14 14h30v4H14zM14 28h38v4H14zM14 42h26v4H14z"/>' },
  harga: { label: 'Daftar harga', about: 'Paket atau menu beserta harganya', fields: [F('judul', 'Judul'), F('catatan', 'Catatan di bawah daftar', 'area'), F('tombol', 'Tulisan tombol'), F('tautan', 'Tombol menuju', 'url')], rows: { label: 'Paket', fields: [F('nama', 'Nama paket atau barang', 'text', true), F('harga', 'Harga', 'text', true), F('isi', 'Yang didapat, satu per baris', 'area'), F('unggulan', 'Tandai sebagai pilihan utama', 'check')] }, art: '<path d="M8 10h26v40H8zM37 6h26v48H37zM66 10h26v40H66z" opacity=".25"/><path d="M13 18h16v4H13zM42 14h16v4H42zM71 18h16v4H71z"/><path d="M13 27h16v7H13zM42 24h16v7H42zM71 27h16v7H71z" opacity=".6"/>' },
  terbaru: { label: 'Isi terbaru', about: 'Artikel atau produk terbaru, otomatis', fields: [F('judul', 'Judul'), F('jenis', 'Ambil dari', 'choice', true), F('jumlah', 'Banyaknya', 'choice'), F('semua', 'Tampilkan tautan “Lihat semua”', 'check')], art: '<path d="M8 12h26v20H8zM37 12h26v20H37zM66 12h26v20H66z" opacity=".35"/><path d="M8 37h22v4H8zM37 37h22v4H37zM66 37h22v4H66z"/><path d="M8 45h16v3H8zM37 45h16v3H37zM66 45h16v3H66z" opacity=".4"/>' },
  ajakan: { label: 'Ajakan', about: 'Kotak berwarna dengan tombol', fields: [F('judul', 'Judul', 'text', true), F('teks', 'Kalimat pendek', 'area'), F('tombol', 'Tulisan tombol', 'text', true), F('tautan', 'Tombol menuju', 'url', true)], art: '<rect x="8" y="8" width="84" height="44" rx="5" opacity=".3"/><rect x="28" y="18" width="44" height="6" rx="2"/><rect x="37" y="34" width="26" height="9" rx="3"/>' },
  wa: { label: 'Tombol WhatsApp', about: 'Pengunjung langsung mengirim pesan', fields: [F('tombol', 'Tulisan tombol', 'text', true), F('nomor', 'Nomor WhatsApp', 'phone', true), F('pesan', 'Pesan pembuka', 'area')], art: '<rect x="20" y="20" width="60" height="20" rx="10"/>' },
  peta: { label: 'Lokasi', about: 'Alamat dan tombol petunjuk arah', fields: [F('judul', 'Judul'), F('alamat', 'Alamat', 'area'), F('tautan', 'Tautan dari Google Maps', 'url'), F('gambar', 'Foto tempat', 'image')], art: '<path d="M50 8c-9 0-15 7-15 15 0 11 15 29 15 29s15-18 15-29c0-8-6-15-15-15Zm0 20a6 6 0 1 1 0-12 6 6 0 0 1 0 12Z"/>' },
  kontak: { label: 'Kontak', about: 'Jam buka, alamat, email, dan media sosial', fields: [F('judul', 'Judul'), F('jam', 'Jam buka', 'area'), F('alamat', 'Tampilkan alamat', 'check'), F('surel', 'Tampilkan email', 'check'), F('wa', 'Tampilkan nomor WhatsApp', 'check'), F('sosial', 'Tampilkan media sosial', 'check')], art: '<rect x="10" y="10" width="80" height="40" rx="5" opacity=".2"/><path d="M18 19h34v4H18zM18 29h50v4H18zM18 39h42v4H18z"/>' },
}
const ORDER = ['hero', 'teks', 'gambarteks', 'galeri', 'keunggulan', 'testimoni', 'faq', 'harga', 'terbaru', 'ajakan', 'wa', 'peta', 'kontak']
const typesWithPages = () => Object.entries(TYPES).filter(([id, t]) => t.list)
/** The ways to start an empty page. The blocks come empty, so nothing made up can be published. */
const STARTS = [
  ['Tentang usaha', 'Pembuka, gambar dan teks, testimoni, WhatsApp', ['hero', 'gambarteks', 'testimoni', 'wa']],
  ['Layanan dan harga', 'Pembuka, keunggulan, daftar harga, tanya jawab, ajakan', ['hero', 'keunggulan', 'harga', 'faq', 'ajakan']],
  ['Kontak dan lokasi', 'Teks, kontak, lokasi, WhatsApp', ['teks', 'kontak', 'peta', 'wa']],
]
const picture = (t) => `<svg viewBox="0 0 100 60" aria-hidden="true" fill="currentColor">${BLOCKS[t].art}</svg>`
const starters = {
  hero: () => ({ judul: '', teks: '', gambar: null, tombol: '', tautan: '' }), teks: () => ({ judul: '', isi: '' }),
  gambarteks: () => ({ gambar: null, alt: '', judul: '', teks: '', posisi: 'kiri' }), galeri: () => ({ judul: '', items: [{ gambar: null, keterangan: '' }] }),
  testimoni: () => ({ judul: '', items: [{ nama: '', kutipan: '', peran: '' }] }), faq: () => ({ judul: 'Tanya jawab', items: [{ tanya: '', jawab: '' }] }),
  ajakan: () => ({ judul: '', teks: '', tombol: '', tautan: '' }), wa: () => ({ tombol: 'Chat lewat WhatsApp', nomor: db.S.site.wa, pesan: '' }),
  keunggulan: () => ({ judul: '', items: [{ judul: '', teks: '', gambar: null }] }), harga: () => ({ judul: 'Daftar harga', catatan: '', tombol: '', tautan: '', items: [{ nama: '', harga: '', isi: '', unggulan: false }] }),
  terbaru: () => ({ judul: 'Terbaru', jenis: 'artikel', jumlah: '3', semua: true }), peta: () => ({ judul: 'Lokasi kami', alamat: '', tautan: '', gambar: null }),
  kontak: () => ({ judul: 'Hubungi kami', jam: '', alamat: true, surel: true, wa: true, sosial: true }),
}
function summary(b) {
  const d = b.data
  if (b.type === 'terbaru') return `${d.jumlah} ${(TYPES[d.jenis]?.one || 'isi')} terbaru`
  if (b.type === 'kontak') return d.judul || 'Diambil dari layar Tampilan'
  return d.judul || d.tombol || textOf(d.isi || '') || (d.items ? `${d.items.length} ${BLOCKS[b.type].rows.label.toLowerCase()}` : '') || 'Belum diisi'
}

// ---------------------------------------------------------------- the visual text editor
/** Builds a toolbar and an editable area in `host`. `value` and `onChange` use the stored form: images by media ID. */
function richText(host, { value, label, onChange, invalid }) {
  const id = uid('rt')
  host.innerHTML = `<div class="rich-box"><div class="toolbar" role="toolbar" aria-label="Format teks" aria-controls="${id}">
      <select aria-label="Jenis paragraf" data-block><option value="p">Teks biasa</option><option value="h2">Judul besar</option><option value="h3">Judul kecil</option></select>
      ${[['bold', 'bold', 'Tebal'], ['italic', 'italic', 'Miring'], ['insertUnorderedList', 'ul', 'Daftar berpoin'], ['insertOrderedList', 'ol', 'Daftar bernomor'], ['quote', 'quote', 'Kutipan'], ['link', 'link', 'Tautan'], ['table', 'table', 'Tabel'], ['image', 'image', 'Gambar']]
        .map(([command, name, title]) => `<button type="button" data-command="${command}" title="${title}" aria-label="${title}">${icon(name)}</button>`).join('')}
    </div><div class="rich" id="${id}" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(label)}" ${invalid ? 'aria-invalid="true"' : ''}></div></div><div class="stack tight" data-images></div>`
  const area = $('.rich', host), bar = $('.toolbar', host), images = $('[data-images]', host)
  area.innerHTML = clean(value, { resolve: true }) || '<p><br></p>'
  let range = null
  const remember = () => { const s = getSelection(); if (s.rangeCount && area.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange() }
  const restore = () => {
    area.focus()
    const s = getSelection()
    if (!range || !area.contains(range.startContainer)) { range = document.createRange(); range.selectNodeContents(area); range.collapse(false) }
    s.removeAllRanges(); s.addRange(range)
  }
  const paintImages = () => {
    const list = [...area.querySelectorAll('img[data-media]')]
    images.innerHTML = list.length ? `<span class="label">Gambar dalam tulisan</span>` + list.map((img, i) => `<div class="row"><img src="${img.src}" alt="" style="width:56px;height:42px;object-fit:cover;border-radius:6px">
      <input class="input grow" data-alt="${i}" value="${esc(img.alt)}" aria-label="Keterangan gambar ${i + 1} untuk pembaca layar" placeholder="Keterangan gambar (untuk pembaca layar)">
      <button type="button" class="btn sm quiet-danger" data-remove="${i}">${icon('trash')}Hapus</button></div>`).join('') : ''
  }
  const changed = () => { remember(); onChange(clean(area.innerHTML)) }
  const states = () => bar.querySelectorAll('[data-command]').forEach((b) => {
    if (['bold', 'italic', 'insertUnorderedList', 'insertOrderedList'].includes(b.dataset.command)) b.setAttribute('aria-pressed', String(document.queryCommandState(b.dataset.command)))
  })
  area.addEventListener('input', () => { changed(); paintImages() })
  area.addEventListener('keyup', () => { remember(); states() })
  area.addEventListener('mouseup', () => { remember(); states() })
  area.addEventListener('blur', remember)
  // Only the text of a paste: styles and outside images from other pages stay out.
  area.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')) })
  images.addEventListener('input', (e) => { const i = e.target.dataset.alt; if (i === undefined) return; area.querySelectorAll('img[data-media]')[i].alt = e.target.value; changed() })
  images.addEventListener('click', (e) => { const b = e.target.closest('[data-remove]'); if (!b) return; area.querySelectorAll('img[data-media]')[b.dataset.remove].remove(); changed(); paintImages() })
  bar.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault() })
  $('[data-block]', bar).addEventListener('change', (e) => { restore(); document.execCommand('formatBlock', false, e.target.value); changed() })
  bar.addEventListener('click', async (e) => {
    const command = e.target.closest('[data-command]')?.dataset.command
    if (!command) return
    remember()
    if (command === 'link') {
      let url = ''
      const answer = await dialog({ title: 'Tautan', body: `<label class="field"><span class="label">Alamat tujuan</span><input class="input" placeholder="https://… atau /tentang"><span class="err" hidden>Alamat harus diawali https://, mailto:, tel:, atau “/”.</span></label>`, actions: [{ value: 'no', label: 'Batal' }, { value: 'yes', label: 'Pasang', kind: 'primary' }],
        setup(el, done) {
          const input = $('input', el)
          const accept = (ev) => { url = input.value.trim(); if (!safeUrl(url)) { ev.stopImmediatePropagation(); ev.preventDefault(); $('.err', el).hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus() } }
          $('[data-value="yes"]', el).addEventListener('click', accept, true)
          input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { accept(ev); if (safeUrl(url)) done('yes') } })
          input.addEventListener('input', () => { $('.err', el).hidden = true; input.removeAttribute('aria-invalid') })
        } })
      if (answer !== 'yes') return
      restore()
      if (getSelection().isCollapsed) document.execCommand('insertHTML', false, `<a href="${esc(url)}">${esc(url)}</a>`)
      else document.execCommand('createLink', false, url)
    } else if (command === 'image') {
      const mediaId = await pickImage()
      if (!mediaId) return
      const media = db.media(mediaId)
      restore()
      document.execCommand('insertHTML', false, `<img data-media="${media.id}" alt="${esc(media.alt)}" src="${media.url}"><p><br></p>`)
      toast('Gambar masuk ke tulisan. Isi keterangannya di bawah.')
    } else {
      restore()
      if (command === 'quote') document.execCommand('formatBlock', false, 'blockquote')
      else if (command === 'table') document.execCommand('insertHTML', false, '<table><tbody><tr><td><strong>Judul</strong></td><td><strong>Judul</strong></td></tr><tr><td>Isi</td><td>Isi</td></tr><tr><td>Isi</td><td>Isi</td></tr></tbody></table><p><br></p>')
      else document.execCommand(command)
    }
    changed(); states(); paintImages()
  })
  paintImages()
}

// ---------------------------------------------------------------- the screen
const path = (data = work) => {
  if (info.prefix === null) return null
  if (!isPage) return info.prefix + data.alamat
  const chain = [data.alamat || '…']
  for (let p = data.parent, guard = 0; p && guard < 20; guard++) { const up = db.entry(p); if (!up) break; chain.unshift(up.draft.alamat); p = up.draft.parent }
  return chain.join('/')
}
const errorLine = (key) => errors[key] ? `<span class="err" id="err-${key}">${esc(errors[key])}</span>` : ''
const marks = (key) => `data-key="${key}" ${errors[key] ? `aria-invalid="true" aria-describedby="err-${key}"` : ''}`

const field = (label, control, { key, hint = '', id = '' } = {}) => `<div class="field" data-field="${key}"><label ${id ? `for="${id}"` : ''}>${label}</label>${control}${errorLine(key)}${hint ? `<span class="hint">${hint}</span>` : ''}</div>`
const imageControl = (key, mediaId, label) => {
  const media = db.media(mediaId)
  return `<div class="field" data-field="${key}"><span class="label">${label}</span><div class="row">
    ${media ? `<img src="${media.url}" alt="${esc(media.alt)}" style="width:96px;height:72px;object-fit:cover;border-radius:8px">` : '<span class="muted">Belum ada gambar.</span>'}
    <button type="button" class="btn outline sm" data-pick="${key}" ${marks(key)}>${icon('image')}${media ? 'Ganti' : 'Pilih gambar'}</button>
    ${media ? `<button type="button" class="btn sm" data-unpick="${key}">Lepas</button>` : ''}</div>${errorLine(key)}</div>`
}

function setDirty() {
  dirty = true
  $('#state').textContent = 'Ada perubahan yang belum disimpan.'
}
/** An error goes away when its field is edited. */
function clearError(key) {
  if (!errors[key]) return
  delete errors[key]
  const holder = document.querySelector(`[data-field="${key}"]`)
  holder?.querySelector('.err')?.remove()
  holder?.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid')
  paintSummary()
}
function paintSummary() {
  const box = $('#summary'), list = Object.entries(errors)
  box.hidden = !list.length
  const at = (key) => { const i = work.blocks?.findIndex((b) => key.startsWith(`b.${b.id}.`)) ?? -1; return i < 0 ? '' : `Blok ${i + 1}, ` }
  box.innerHTML = list.length ? `${icon('alert')}<div><strong>Belum bisa disimpan. Periksa isian yang ditandai.</strong><ul>${list.map(([key, message]) => `<li><button type="button" class="btn sm" data-goto="${key}" style="text-align:left;justify-content:flex-start;min-height:24px;padding:0">${esc(at(key) + message)}</button></li>`).join('')}</ul></div>` : ''
}
function goTo(key) {
  const match = key.match(/^b\.([^.]+)\./)
  if (match) { open.add(match[1]); showView('compose'); paintBlocks() }
  const holder = document.querySelector(`[data-field="${key}"]`)
  const target = holder?.querySelector('[contenteditable], input, textarea, select, button')
  holder?.scrollIntoView({ block: 'center' })
  target?.focus({ preventScroll: true })
}

function paintHead() {
  const status = entry ? STATUS[db.status(entry)] : '<span class="badge">Baru</span>'
  $('#title').textContent = work.judul || `${info.label} baru`
  $('#status').innerHTML = status
  $('#state').textContent = dirty ? 'Ada perubahan yang belum disimpan.' : entry ? `Disimpan ${when(entry.updatedAt)} oleh ${entry.updatedBy}.` : 'Belum disimpan.'
  const live = entry?.live && info.prefix !== null ? db.path(entry, 'live') : null
  const view = $('#view')
  view.hidden = live === null
  if (live !== null) view.href = `owner-site.html?path=${encodeURIComponent(live)}`
  $('#unpublish').hidden = !entry?.live
  $('#delete').hidden = !entry
}
function paintAddress() {
  const shown = path()
  $('#address-card').hidden = shown === null
  if (shown === null) return
  $('#prefix').textContent = `kopilereng.id/${shown.slice(0, shown.length - (work.alamat || (isPage ? '…' : '')).length)}`
  const moved = entry?.live && entry.live.alamat !== work.alamat
  $('#moved').hidden = !moved
}
function paintSearch() {
  const about = work.deskripsi || work.ringkasan || textOf(work.isi || '') || work.blocks?.filter((b) => !b.hidden).map((b) => b.data.teks || textOf(b.data.isi || '')).find(Boolean) || ''
  $('#snippet').innerHTML = work.noindex ? '<span class="muted">Tidak muncul di mesin pencari.</span>' : `<span style="color:var(--primary);font-size:16px">${esc(work.judul || 'Judul')} · ${esc(db.S.site.name)}</span><br><span class="small muted">kopilereng.id/${esc(path() || '')}</span><br><span class="small">${esc(about.slice(0, 160)) || '<span class="muted">Isi keterangan supaya pencari tahu isi halaman ini.</span>'}</span>`
  $('#count').textContent = `${work.deskripsi.length}/160`
  const share = db.media(work.bagikan || work.cover)
  $('#share').innerHTML = `${share ? `<img src="${share.url}" alt="" style="width:80px;height:52px;object-fit:cover;border-radius:6px">` : '<span class="muted small">Tanpa gambar</span>'}<button type="button" class="btn outline sm" data-pick="bagikan">Pilih</button>${work.bagikan ? '<button type="button" class="btn sm" data-unpick="bagikan">Pakai sampul</button>' : ''}`
}
function paintHistory() {
  const list = entry ? [...entry.history].reverse() : []
  $('#history').innerHTML = list.length ? list.map((h, i) => `<li class="row between" style="padding:6px 0;border-top:1px solid var(--border)"><span><strong>${esc(h.what)}</strong><br><span class="small muted">${when(h.at)} · ${esc(h.by)}</span></span>
    ${i ? `<button type="button" class="btn outline sm" data-restore="${entry.history.length - 1 - i}" aria-label="Kembalikan versi ${when(h.at)}">Kembalikan</button>` : '<span class="small muted">terbaru</span>'}</li>`).join('') : '<li class="muted small">Riwayat muncul setelah disimpan pertama kali.</li>'
}

function paintFields() {
  const box = $('#fields')
  const parts = [field('Judul', `<input class="input" id="f-judul" value="${esc(work.judul)}" ${marks('judul')} maxlength="160" style="font-size:18px;font-weight:600">`, { key: 'judul', id: 'f-judul' })]
  if (type === 'artikel') parts.push(field('Ringkasan', `<textarea class="input" id="f-ringkasan" rows="2" maxlength="300" ${marks('ringkasan')}>${esc(work.ringkasan)}</textarea>`, { key: 'ringkasan', id: 'f-ringkasan', hint: 'Tampil di daftar artikel.' }))
  if (type === 'kategori') parts.push(field('Deskripsi', `<textarea class="input" id="f-ringkasan" rows="3" ${marks('ringkasan')}>${esc(work.ringkasan)}</textarea>`, { key: 'ringkasan', id: 'f-ringkasan' }))
  if (type === 'artikel') parts.push(field('Kategori', `<select class="input" id="f-kategori"><option value="">Tanpa kategori</option>${db.entries('kategori').map((k) => `<option value="${k.id}" ${k.id === work.kategori ? 'selected' : ''}>${esc(db.title(k))}</option>`).join('')}</select>`, { key: 'kategori', id: 'f-kategori' }))
  if (type === 'produk') parts.push(field('Harga (Rp)', `<input class="input" id="f-harga" inputmode="numeric" value="${esc(work.harga)}" ${marks('harga')}>`, { key: 'harga', id: 'f-harga' }))
  if (type === 'acara') parts.push(field('Tanggal', `<input class="input" id="f-tanggal" type="date" value="${esc(work.tanggal)}" ${marks('tanggal')}>`, { key: 'tanggal', id: 'f-tanggal' }), field('Tempat', `<input class="input" id="f-tempat" value="${esc(work.tempat)}">`, { key: 'tempat', id: 'f-tempat' }))
  if (isPage) {
    const below = new Set([entry?.id])
    for (let grew = true; grew;) { grew = false; for (const e of db.entries('halaman')) if (below.has(e.draft.parent) && !below.has(e.id)) { below.add(e.id); grew = true } }
    parts.push(field('Di bawah halaman', `<select class="input" id="f-parent"><option value="">Tidak ada (halaman utama)</option>${db.entries('halaman').filter((e) => !below.has(e.id)).map((e) => `<option value="${e.id}" ${e.id === work.parent ? 'selected' : ''}>${esc(db.title(e))}</option>`).join('')}</select>`, { key: 'parent', id: 'f-parent' }))
  }
  if (!isPage && type !== 'kategori') parts.push(imageControl('cover', work.cover, 'Gambar sampul'))
  if (!isPage || legacy()) {
    if ('isi' in work) parts.push(`<div class="field" data-field="isi"><span class="label">${type === 'artikel' ? 'Isi' : 'Deskripsi'}</span><div id="body" class="stack tight"></div>${errorLine('isi')}</div>`)
  }
  box.innerHTML = parts.join('')
  if ($('#body', box)) richText($('#body', box), { value: work.isi, label: type === 'artikel' ? 'Isi artikel' : 'Deskripsi', invalid: !!errors.isi, onChange(html) { work.isi = html; setDirty(); clearError('isi'); paintSearch() } })
}

// ---------------------------------------------------------------- block composer
let previewTimer
const paintPreview = () => {
  if (!isPage) return
  clearTimeout(previewTimer)
  previewTimer = setTimeout(() => renderSite($('#preview-frame'), { preview: { entry: entry || { type }, data: work }, framed: true }), 120)
}
const blockControl = (b, where, [key, label, kind], data) => {
  const id = `c-${b.id}-${where}${key}`.replaceAll('.', '-'), name = `b.${b.id}.${where}${key}`, value = data[key] ?? ''
  if (kind === 'image') return imageControl(name, value, label)
  if (kind === 'rich') return `<div class="field" data-field="${name}"><span class="label">${label}</span><div class="stack tight" data-rich="${name}"></div>${errorLine(name)}</div>`
  if (kind === 'check') return `<div class="field" data-field="${name}"><label class="row"><input type="checkbox" id="${id}" data-input="${name}" ${value ? 'checked' : ''}> ${label}</label></div>`
  if (kind === 'choice') {
    const options = key === 'jenis' ? typesWithPages().map(([id, t]) => [id, t.label]) : [['3', '3'], ['6', '6'], ['12', '12']]
    return field(label, `<select class="input" id="${id}" data-input="${name}">${options.map(([v, t]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`, { key: name, id, hint: key === 'jenis' ? 'Yang terbit paling baru. Daftar ini berubah sendiri.' : '' })
  }
  if (kind === 'side') return field(label, `<select class="input" id="${id}" data-input="${name}"><option value="kiri" ${value === 'kiri' ? 'selected' : ''}>Kiri</option><option value="kanan" ${value === 'kanan' ? 'selected' : ''}>Kanan</option></select>`, { key: name, id })
  if (kind === 'area') return field(label, `<textarea class="input" rows="2" id="${id}" data-input="${name}" ${marks(name)}>${esc(value)}</textarea>`, { key: name, id })
  const extra = kind === 'url' ? 'list="site-pages" placeholder="Pilih halaman atau tempel alamat web"' : kind === 'phone' ? 'inputmode="numeric"' : ''
  const hint = kind === 'phone' ? 'Dengan kode negara, misalnya 6281234567890.' : b.type === 'peta' && key === 'tautan' ? 'Boleh kosong: tombol “Petunjuk arah” dibuat dari alamat.' : b.type === 'harga' && key === 'harga' ? 'Tulis bebas, misalnya “Rp 85.000 / 200 g” atau “Mulai Rp 50.000”.' : ''
  return field(label, `<input class="input" id="${id}" data-input="${name}" value="${esc(value)}" ${extra} ${marks(name)}>`, { key: name, id, hint })
}
/** One photo of a gallery: the picture and its caption on one line. */
function photoRow(b, item, i) {
  const pick = `b.${b.id}.items.${i}.gambar`, cap = `b.${b.id}.items.${i}.keterangan`, media = db.media(item.gambar)
  return `<div class="field" data-field="${pick}"><div class="row photo">
      <button type="button" class="thumb-btn" data-pick="${pick}" ${marks(pick)} aria-label="${media ? 'Ganti' : 'Pilih'} foto ${i + 1}">${media ? `<img src="${media.url}" alt="">` : icon('image')}</button>
      <input class="input grow" data-input="${cap}" value="${esc(item.keterangan)}" placeholder="Keterangan foto (boleh kosong)" aria-label="Keterangan foto ${i + 1}"></div>${errorLine(pick)}</div>`
}
const blankRow = (spec) => Object.fromEntries(spec.rows.fields.map((f) => [f[0], f[2] === 'image' ? null : f[2] === 'check' ? false : '']))
function blockBody(b) {
  const spec = BLOCKS[b.type]
  let html = b.type === 'kontak' ? '<p class="hint">Alamat, email, nomor, dan media sosial diambil dari layar <a href="owner-look.html">Tampilan</a>, jadi cukup diubah di satu tempat.</p>' : ''
  html += spec.fields.map((f) => blockControl(b, '', f, b.data)).join('')
  if (spec.rows) {
    const noun = spec.rows.label
    html += `<div class="field" data-field="b.${b.id}.items">${Rows.html({
      id: b.id, items: b.data.items, noun, compact: !!spec.rows.compact, addLabel: spec.rows.compact ? 'Tambah foto' : '',
      name: (item) => item.nama || item.judul || item.tanya || item.keterangan || db.media(item.gambar)?.name || '',
      body: (item, i) => spec.rows.compact ? photoRow(b, item, i) : spec.rows.fields.map((f) => blockControl(b, `items.${i}.`, f, item)).join(''),
    })}${errorLine(`b.${b.id}.items`)}</div>`
  }
  return html
}
const blockName = (b) => BLOCKS[b.type]?.label || 'Blok tidak dikenal'
const blockHole = (at) => removed.map((r, g) => Math.min(r.index, work.blocks.length) === at ? `<li class="removed"><span>Blok “${esc(blockName(r.block))}” dihapus.</span><button type="button" class="btn outline sm" data-act="undo" data-g="${g}">Urungkan</button></li>` : '').join('')
function blockCard(b, i) {
  const spec = BLOCKS[b.type], shown = open.has(b.id), n = `blok ${blockName(b)}, posisi ${i + 1}`
  const bad = Object.keys(errors).some((k) => k.startsWith(`b.${b.id}.`))
  const moves = `<button type="button" class="btn sm" data-act="up" ${i ? '' : 'disabled'} aria-label="Naik, ${n}">${icon('up')}Naik</button>
          <button type="button" class="btn sm" data-act="down" ${i < work.blocks.length - 1 ? '' : 'disabled'} aria-label="Turun, ${n}">${icon('down')}Turun</button>`
  const remover = `<button type="button" class="btn sm icon quiet-danger" data-act="remove" title="Hapus" aria-label="Hapus ${n}">${icon('trash')}</button>`
  const handle = `<button type="button" class="handle" data-drag tabindex="-1" aria-hidden="true" title="Seret untuk memindahkan">${icon('grip')}</button>`
  // Code for this block is gone: its contents are kept as they are, and can only be moved or deleted.
  if (!spec) return `<li class="block" data-sort data-id="${b.id}"><header>${handle}<span class="open"><span><b>Blok tidak dikenal</b><span class="small muted">Tidak tampil di situs</span></span></span><span class="row" style="gap:2px">${moves}${remover}</span></header>
      <div class="body"><p class="small muted">Blok ini dibuat dengan versi Ruang yang berbeda. Isinya tetap disimpan apa adanya; pengunjung tidak melihatnya. Hubungi pengembang situs, atau hapus kalau sudah tidak dipakai.</p></div></li>`
  return `<li class="block ${b.hidden ? 'is-hidden' : ''}" data-sort data-id="${b.id}">
      <header>${handle}
        <button type="button" class="open" data-act="open" aria-expanded="${shown}"><span><b>${spec.label}${b.hidden ? ' <span class="badge">Disembunyikan</span>' : ''}${bad ? ' <span class="badge warning">Perlu diperiksa</span>' : ''}</b><span class="small muted">${esc(summary(b))}</span></span></button>
        <span class="row" style="gap:2px">${moves}
          <button type="button" class="btn sm icon" data-act="copy" title="Duplikat" aria-label="Duplikat ${n}">${icon('copy')}</button>
          <button type="button" class="btn sm icon" data-act="hide" title="${b.hidden ? 'Tampilkan' : 'Sembunyikan'}" aria-label="${b.hidden ? 'Tampilkan' : 'Sembunyikan'} ${n}" aria-pressed="${b.hidden}">${icon(b.hidden ? 'eyeOff' : 'eye')}</button>
          ${remover}
        </span></header>
      ${shown ? `<div class="body">${blockBody(b)}</div>` : ''}</li>`
}
function paintBlocks() {
  if (!isPage || legacy()) return
  const list = $('#blocks')
  const empty = !work.blocks.length && !removed.length
  $('#no-blocks').hidden = !empty
  list.innerHTML = work.blocks.map((b, i) => blockHole(i) + blockCard(b, i)).join('') + blockHole(work.blocks.length)
  for (const host of list.querySelectorAll('[data-rich]')) {
    const [, blockId, key] = host.dataset.rich.split('.')
    const target = work.blocks.find((b) => b.id === blockId)
    richText(host, { value: target.data[key], label: 'Isi blok teks', invalid: !!errors[host.dataset.rich], onChange(html) { target.data[key] = html; setDirty(); clearError(host.dataset.rich); paintPreview() } })
  }
  for (const host of list.querySelectorAll('[data-rows]')) {
    const b = work.blocks.find((x) => x.id === host.dataset.rows), spec = BLOCKS[b.type]
    Rows.wire(host, {
      items: b.data.items, blank: () => blankRow(spec),
      add: spec.rows.compact ? async () => (await Rows.pickImages()).map((id) => ({ gambar: id, keterangan: '' })) : null,
      changed(focus) {
        // Errors name rows by position, so a change of order starts over.
        for (const key of Object.keys(errors)) if (key.startsWith(`b.${b.id}.items`)) delete errors[key]
        paintSummary(); blockChanged()
        document.querySelector(focus)?.focus({ preventScroll: true })
      },
    })
  }
}
const say = (message) => { $('#live').textContent = message }
const blockChanged = (focusId, act) => {
  setDirty(); paintBlocks(); paintPreview()
  if (!focusId) return
  const item = document.querySelector(`.block[data-id="${focusId}"]`)
  const button = item?.querySelector(`[data-act="${act}"]:not(:disabled)`) || item?.querySelector('[data-act="open"]')
  button?.focus()
}
function move(from, to) {
  const b = work.blocks[from]
  moveIn(work.blocks, from, to)
  blockChanged(b.id, to < from ? 'up' : 'down')
  say(`${blockName(b)} dipindah ke posisi ${to + 1} dari ${work.blocks.length}.`)
}
async function addBlock() {
  let chosen = null
  await dialog({ title: 'Tambah blok', wide: true, actions: [{ value: '', label: 'Batal' }],
    body: `<div class="picker">${ORDER.map((key) => `<button type="button" data-type="${key}">${picture(key)}<strong>${BLOCKS[key].label}</strong><span class="small muted">${BLOCKS[key].about}</span></button>`).join('')}</div>`,
    setup(el, done) { el.addEventListener('click', (e) => { const b = e.target.closest('[data-type]'); if (b) { chosen = b.dataset.type; done('') } }) } })
  if (!chosen) return
  const added = block(chosen, starters[chosen]())
  work.blocks.push(added); open.add(added.id)
  clearError('blocks'); blockChanged()
  const body = document.querySelector(`.block[data-id="${added.id}"] .body`)
  body.scrollIntoView({ block: 'nearest' })
  body.querySelector('input, [contenteditable], textarea, button')?.focus()
}
function startWith(types) {
  work.blocks.push(...types.map((t) => block(t, starters[t]())))
  open.clear(); open.add(work.blocks[0].id)
  blockChanged()
  toast('Blok kosong sudah disusun. Isi satu per satu; yang tidak perlu boleh dihapus.')
  document.querySelector(`.block[data-id="${work.blocks[0].id}"] [data-act="open"]`)?.focus()
}
async function blockAction(e) {
  // Rows have their own buttons (owner-rows.js).
  if (e.target.closest('[data-row]')) return
  const undo = e.target.closest('[data-act="undo"]')
  if (undo) {
    const [back] = removed.splice(+undo.dataset.g, 1)
    work.blocks.splice(Math.min(back.index, work.blocks.length), 0, back.block)
    blockChanged(back.block.id, 'open'); say(`${blockName(back.block)} dikembalikan.`)
    return
  }
  const item = e.target.closest('.block')
  if (!item) return
  const i = work.blocks.findIndex((b) => b.id === item.dataset.id), b = work.blocks[i]
  const act = e.target.closest('[data-act]')?.dataset.act
  if (act === 'open') { open.has(b.id) ? open.delete(b.id) : open.add(b.id); paintBlocks(); document.querySelector(`.block[data-id="${b.id}"] [data-act="open"]`).focus() }
  else if (act === 'up') move(i, i - 1)
  else if (act === 'down') move(i, i + 1)
  else if (act === 'copy') {
    const copy = { ...structuredClone(b), id: uid('b') }
    work.blocks.splice(i + 1, 0, copy); blockChanged(copy.id, 'open'); say(`${BLOCKS[b.type].label} diduplikat.`)
  } else if (act === 'hide') { b.hidden = !b.hidden; for (const key of Object.keys(errors)) if (key.startsWith(`b.${b.id}.`)) delete errors[key]; paintSummary(); blockChanged(b.id, 'hide'); say(b.hidden ? 'Blok disembunyikan dari situs.' : 'Blok tampil di situs.') }
  else if (act === 'remove') {
    // No question first: what held something can be taken back where it was.
    const keep = !BLOCKS[b.type] || Rows.filled(b.data)
    work.blocks.splice(i, 1)
    if (keep) removed.push({ block: b, index: i })
    for (const key of Object.keys(errors)) if (key.startsWith(`b.${b.id}.`)) delete errors[key]
    paintSummary(); blockChanged()
    ;(keep ? document.querySelector(`[data-act="undo"][data-g="${removed.length - 1}"]`) : $('#add-block'))?.focus()
    say(`Blok ${blockName(b)} dihapus.${keep ? ' Tombol Urungkan ada di tempatnya.' : ''}`)
  }
}
function showView(view) {
  if (!isPage) return
  $('#composer').classList.toggle('show-preview', view === 'preview')
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === view))
}

// ---------------------------------------------------------------- save, publish, history
function persist(what, publish) {
  const now = new Date().toISOString()
  const data = structuredClone(work)
  if (!entry) {
    entry = { id: db.S.next++, type, draft: data, live: null, publishedAt: null, updatedAt: now, updatedBy: ME, seq: 0, history: [] }
    db.S.entries.push(entry)
    history.replaceState(null, '', `?id=${entry.id}`)
  }
  Object.assign(entry, { draft: data, updatedAt: now, updatedBy: ME, seq: entry.seq + 1 })
  if (publish) { entry.live = structuredClone(data); entry.publishedAt ||= now }
  entry.history.push({ at: now, by: ME, what, data: structuredClone(data) })
  if (!db.save()) return false
  base = entry.seq; dirty = false; addressTouched = true
  removed = []; Rows.forget()
  paintHead(); paintAddress(); paintHistory(); paintSidebar(); paintBlocks()
  return true
}
/** False when someone else saved since this form was opened; shows what to do. */
async function fresh(retry) {
  if (!entry) return true
  db.reload()
  const stored = db.entry(entry.id)
  if (!stored) { toast('Konten ini sudah dihapus dari perangkat lain.', 'error'); return false }
  entry = stored
  if (stored.seq === base) return true
  const labels = { judul: 'Judul', alamat: 'Alamat halaman', ringkasan: 'Ringkasan', isi: 'Isi', blocks: 'Blok', cover: 'Gambar sampul', deskripsi: 'Keterangan mesin pencari', harga: 'Harga' }
  const differs = Object.keys(labels).filter((k) => k in work && JSON.stringify(stored.draft[k]) !== JSON.stringify(work[k])).map((k) => labels[k])
  const answer = await dialog({ title: `${info.label} ini baru saja diubah orang lain`,
    body: `<p><strong>${esc(stored.updatedBy)}</strong> menyimpan perubahan pada ${when(stored.updatedAt)}. Perubahan Anda belum disimpan.</p>${differs.length ? `<p>Yang berbeda: ${differs.join(', ')}.</p>` : ''}<p class="muted">Pilihan mana pun tidak menghapus riwayat: kedua versi bisa dikembalikan.</p>`,
    actions: [{ value: '', label: 'Kembali mengedit' }, { value: 'theirs', label: 'Pakai versi mereka' }, { value: 'mine', label: 'Simpan versi saya', kind: 'primary' }] })
  if (answer === 'theirs') { work = structuredClone(stored.draft); base = stored.seq; dirty = false; errors = {}; paintAll(); toast('Formulir sekarang berisi versi mereka.') }
  if (answer === 'mine') { base = stored.seq; retry() }
  return false
}
function show(found) {
  errors = found
  paintFields(); paintAlias(); paintBlocks(); paintSummary()
  const first = Object.keys(found)[0]
  if (first) { goTo(first); toast('Belum disimpan. Periksa isian yang ditandai.', 'error') }
}
/** The address field is outside #fields; its error is drawn here. */
function paintAlias() {
  const holder = $('[data-field="alamat"]')
  holder.querySelector('.err')?.remove()
  const input = $('#f-alamat')
  input.toggleAttribute('aria-invalid', false)
  if (errors.alamat) { input.setAttribute('aria-invalid', 'true'); holder.querySelector('.prefixed').insertAdjacentHTML('afterend', errorLine('alamat')) }
}
async function save() {
  const found = validate(work, false)
  if (Object.keys(found).length) { show(found); return false }
  if (!(await fresh(save))) return false
  show({})
  if (!persist('Draf disimpan', false)) return false
  toast(entry.live ? 'Draf disimpan. Situs belum berubah.' : 'Draf disimpan.')
  return true
}
async function publish() {
  const found = validate(work, true)
  if (Object.keys(found).length) return show(found)
  if (!(await fresh(publish))) return
  show({})
  if (persist('Diterbitkan', true)) toast(info.prefix === null ? 'Terbit.' : 'Terbit. Sudah bisa dilihat di situs.')
}
async function previewPage() {
  if (info.prefix === null) return dialog({ title: 'Pratinjau belum tersedia', body: '<p>Jenis konten ini belum punya halaman di situs.</p>', actions: [{ value: '', label: 'Mengerti', kind: 'primary' }] })
  // The tab is opened before saving: a browser blocks one opened after a wait.
  const tab = window.open('', '_blank')
  if ((dirty || !entry) && !(await save())) return tab?.close()
  const url = new URL(`owner-site.html?preview=${entry.id}`, location.href).href
  if (tab) { tab.opener = null; tab.location.replace(url) } else location.href = url
}
async function unpublish() {
  if (db.S.home.kind === 'page' && db.S.home.id === entry.id) return dialog({ title: 'Tidak bisa ditarik', body: '<p>Halaman ini dipakai sebagai beranda. Pilih beranda lain dulu.</p><p><a href="owner-home.html">Buka pengaturan beranda</a></p>', actions: [{ value: '', label: 'Mengerti', kind: 'primary' }] })
  if (!(await confirmDialog({ title: `Tarik “${db.title(entry)}” dari situs?`, body: '<p>Pengunjung tidak bisa lagi membukanya. Tulisan dan riwayatnya tetap ada di sini.</p>', ok: 'Tarik dari situs', danger: true }))) return
  entry.live = null; entry.seq += 1; base = entry.seq
  entry.history.push({ at: new Date().toISOString(), by: ME, what: 'Ditarik dari situs', data: structuredClone(entry.draft) })
  db.save(); paintHead(); paintHistory(); toast('Tidak lagi tampil di situs.')
}
const menuLinks = (items, id) => items.reduce((n, item) => n + (item.target.kind === 'entry' && item.target.id === id ? 1 : 0) + menuLinks(item.children || [], id), 0)
const dropLinks = (items, id) => items.filter((item) => !(item.target.kind === 'entry' && item.target.id === id)).map((item) => ({ ...item, children: dropLinks(item.children || [], id) }))
async function remove() {
  const name = db.title(entry)
  if (db.S.home.kind === 'page' && db.S.home.id === entry.id) return dialog({ title: 'Tidak bisa dihapus', body: '<p>Halaman ini dipakai sebagai beranda. Pilih beranda lain dulu.</p><p><a href="owner-home.html">Buka pengaturan beranda</a></p>', actions: [{ value: '', label: 'Mengerti', kind: 'primary' }] })
  const children = db.entries('halaman').filter((e) => e.draft.parent === entry.id)
  if (children.length) return dialog({ title: 'Tidak bisa dihapus', body: `<p>Halaman ini masih punya halaman di bawahnya: ${children.map((c) => `<strong>${esc(db.title(c))}</strong>`).join(', ')}. Pindahkan atau hapus dulu.</p>`, actions: [{ value: '', label: 'Mengerti', kind: 'primary' }] })
  const links = menuLinks(db.S.menus.header, entry.id) + menuLinks(db.S.menus.footer, entry.id)
  const users = type === 'kategori' ? db.entries('artikel').filter((a) => a.draft.kategori === entry.id) : []
  const parts = [`${info.label} “${esc(name)}” dan seluruh riwayatnya`, links && `${links} butir menu yang mengarah ke sini`, users.length && `kategori ini dari ${users.length} artikel (artikelnya tetap ada)`].filter(Boolean)
  if (!(await confirmDialog({ title: `Hapus “${name}”?`, body: `<p>Yang dihapus:</p><ul>${parts.map((p) => `<li>${p}</li>`).join('')}</ul><p>Tidak bisa dibatalkan.</p>`, ok: 'Hapus', danger: true }))) return
  for (const a of users) { a.draft.kategori = null; if (a.live) a.live.kategori = null }
  db.S.menus.header = dropLinks(db.S.menus.header, entry.id); db.S.menus.footer = dropLinks(db.S.menus.footer, entry.id)
  db.S.entries = db.S.entries.filter((e) => e !== db.entry(entry.id))
  db.save(); dirty = false
  location.href = `owner-content.html?type=${type}`
}
async function restore(index) {
  const version = entry.history[index]
  if (dirty && !(await confirmDialog({ title: 'Buang perubahan yang belum disimpan?', body: '<p>Formulir akan diisi versi lama.</p>', ok: 'Kembalikan' }))) return
  // A version from before blocks comes back as a text block, not as a field that no longer exists.
  work = isPage && entry.draft.blocks !== undefined ? toBlocks(structuredClone(version.data), entry.id) : structuredClone(version.data)
  if (!(await fresh(() => restore(index)))) return
  errors = {}
  persist('Versi lama dikembalikan', false)
  paintAll()
  toast(`Versi ${when(version.at)} dikembalikan sebagai draf. Situs belum berubah.`)
}

/** A page not yet upgraded has the text editor and an offer; a block page has the composer. */
function paintMode() {
  if (!isPage) return
  $('#composer').hidden = legacy()
  $('#view-tabs').hidden = legacy()
  $('#upgrade').hidden = !legacy()
  $('#layout').className = legacy() ? 'two' : 'stack'
  $('#try-legacy').hidden = legacy() || entry?.id !== 24
  $('#try-unknown').hidden = legacy()
}
function paintAll() {
  paintMode(); paintHead(); paintFields(); paintBlocks(); paintPreview(); paintSummary(); paintAlias()
  $('#f-alamat').value = work.alamat
  $('#f-deskripsi').value = work.deskripsi
  $('#f-noindex').checked = work.noindex
  paintAddress(); paintSearch(); paintHistory()
}

// ---------------------------------------------------------------- events
document.addEventListener('DOMContentLoaded', () => {
  shell('type:' + type, [['Konten'], [info.label, `owner-content.html?type=${type}`], [entry ? db.title(entry) : 'Baru']])
  if (query.get('id') && !entry) { $('#page').innerHTML = `<div class="empty">${icon('file')}<strong>Konten tidak ditemukan</strong><a class="btn outline" href="owner-content.html?type=artikel">Ke daftar artikel</a></div>`; return }
  $('#back').href = `owner-content.html?type=${type}`
  $('#back').textContent = `‹ ${info.label}`
  $('#layout').className = isPage ? 'stack' : 'two'
  $('#composer').hidden = !isPage
  $('#view-tabs').hidden = !isPage
  $('#try-blocks').hidden = !isPage
  $('#starts').innerHTML = STARTS.map(([label, about], i) => `<button type="button" class="choice" data-start="${i}"><span><strong>${label}</strong><br><span class="small muted">${about}</span></span></button>`).join('')
  $('#delete').insertAdjacentText('beforeend', `Hapus ${info.label.toLowerCase()}`)
  $('#site-pages').innerHTML = db.S.entries.filter((e) => e.live && TYPES[e.type].prefix !== null).map((e) => `<option value="/${esc(db.path(e, 'live'))}">${esc(e.live.judul)}</option>`).join('') + '<option value="/katalog">Daftar produk</option>'
  paintAll()

  const edits = $('#page')
  edits.addEventListener('input', (e) => {
    const t = e.target
    if (t.closest('.rich-box, [data-images]')) return
    if (t.dataset.input) {
      const [, blockId, ...rest] = t.dataset.input.split('.')
      const data = work.blocks.find((b) => b.id === blockId).data
      const value = t.type === 'checkbox' ? t.checked : t.value
      if (rest[0] === 'items') data.items[+rest[1]][rest[2]] = value
      else data[rest[0]] = value
      setDirty(); clearError(t.dataset.input); paintPreview()
      const b = work.blocks.find((x) => x.id === blockId)
      t.closest('.block').querySelector('.open .small').textContent = summary(b)
      return
    }
    const key = { 'f-judul': 'judul', 'f-ringkasan': 'ringkasan', 'f-harga': 'harga', 'f-tanggal': 'tanggal', 'f-tempat': 'tempat', 'f-alamat': 'alamat', 'f-deskripsi': 'deskripsi', 'f-noindex': 'noindex', 'f-kategori': 'kategori', 'f-parent': 'parent' }[t.id]
    if (!key) return
    work[key] = key === 'noindex' ? t.checked : ['kategori', 'parent'].includes(key) ? (+t.value || null) : t.value
    if (key === 'alamat') addressTouched = true
    if (key === 'judul') {
      $('#title').textContent = work.judul || `${info.label} baru`
      if (!addressTouched) { work.alamat = slugify(work.judul); $('#f-alamat').value = work.alamat; clearError('alamat') }
    }
    setDirty(); clearError(key); paintAddress(); paintSearch(); paintPreview()
  })
  edits.addEventListener('click', async (e) => {
    const pick = e.target.closest('[data-pick], [data-unpick]')
    if (pick) {
      const key = pick.dataset.pick || pick.dataset.unpick
      const value = pick.dataset.pick ? await pickImage() : null
      if (pick.dataset.pick && !value) return
      if (key.startsWith('b.')) {
        const [, blockId, ...rest] = key.split('.')
        const data = work.blocks.find((b) => b.id === blockId).data
        if (rest[0] === 'items') data.items[+rest[1]][rest[2]] = value
        else data[rest[0]] = value
        delete errors[key]; paintSummary(); blockChanged()
      } else { work[key] = value; delete errors[key]; paintSummary(); setDirty(); if (key === 'cover') paintFields(); paintSearch() }
      document.querySelector(`[data-pick="${key}"]`)?.focus({ preventScroll: true })
      return
    }
    const start = e.target.closest('[data-start]')
    if (start) return startWith(STARTS[+start.dataset.start][2])
    const goto = e.target.closest('[data-goto]')
    if (goto) return goTo(goto.dataset.goto)
    const old = e.target.closest('[data-restore]')
    if (old) return restore(+old.dataset.restore)
    const view = e.target.closest('[data-view]')
    if (view) return showView(view.dataset.view)
  })
  $('#save').addEventListener('click', save)
  $('#publish').addEventListener('click', publish)
  $('#preview').addEventListener('click', previewPage)
  $('#unpublish').addEventListener('click', unpublish)
  $('#delete').addEventListener('click', remove)
  if (isPage) {
    $('#blocks').addEventListener('click', blockAction)
    sortable($('#blocks'), move)
    $('#add-block').addEventListener('click', addBlock)
  }

  // Prototype only: ways to reach the states a review should see.
  $('#try-other').addEventListener('click', () => {
    if (!entry) return toast('Simpan dulu sebelum mencoba ini.', 'error')
    db.reload(); entry = db.entry(entry.id)
    const data = structuredClone(entry.draft)
    data.judul += ' (diperbarui Raka)'
    const now = new Date().toISOString()
    Object.assign(entry, { draft: data, updatedAt: now, updatedBy: OTHER, seq: entry.seq + 1 })
    entry.history.push({ at: now, by: OTHER, what: 'Draf disimpan', data: structuredClone(data) })
    db.save()
    toast(`${OTHER} baru saja menyimpan dari perangkat lain. Sekarang tekan “Simpan draf”.`)
  })
  $('#try-error').addEventListener('click', () => {
    work.judul = ''
    const other = db.entries(type).find((e) => e.id !== entry?.id)
    if (other) { work.alamat = other.draft.alamat; work.parent !== undefined && (work.parent = other.draft.parent) }
    if (isPage && !legacy()) { const b = block('testimoni', starters.testimoni()); work.blocks.push(b); open.add(b.id) }
    if (legacy()) work.isi = ''
    setDirty(); $('#f-alamat').value = work.alamat; paintFields(); paintBlocks(); paintPreview(); paintAddress()
    publish()
  })
  $('#do-upgrade').addEventListener('click', async () => {
    if (dirty && !(await save())) return
    if (!(await upgradePages())) return
    db.reload(); entry = db.entry(entry.id); work = structuredClone(entry.draft); base = entry.seq; dirty = false; errors = {}
    paintAll(); paintSidebar()
    $('#upgraded').hidden = false
    $('#upgraded-address').textContent = `kopilereng.id/${path()}`
    $('#upgraded').focus()
  })
  $('#try-legacy').addEventListener('click', () => {
    db.reload(); entry = db.entry(entry.id)
    for (const which of ['draft', 'live']) {
      const data = entry[which]
      if (!data?.blocks) continue
      data.isi = data.blocks.map((b) => b.data.isi || '').join('')
      delete data.blocks
    }
    db.save(); work = structuredClone(entry.draft); dirty = false; errors = {}; removed = []
    $('#upgraded').hidden = true
    paintAll()
  })
  $('#try-unknown').addEventListener('click', () => { work.blocks.push(block('lama', { judul: 'Blok dari versi lain' })); blockChanged(); document.querySelector('#blocks .block:last-child').scrollIntoView({ block: 'center' }) })
  addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault() })
})
})()
