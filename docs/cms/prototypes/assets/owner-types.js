// What the content type screens share: the kinds of field in the owner's words, the ready examples, the generated entry
// form, what a saved change does to existing entries, and what still uses a type. Needs owner.js and owner-site.js.
(() => {
const { db, esc, uid, icon, pickImage, field, safeUrl, TYPES } = window.O
const { clean, textOf, shows } = window.Site

const pic = (inner) => `<svg viewBox="0 0 150 90" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
const box = (y, h = 24) => `<rect x="20" y="${y}" width="110" height="${h}" rx="6" opacity=".45"/>`

// The kinds of the definition contract. The last seven come with Phase 10.
const KINDS = {
  text: { label: 'Teks pendek', about: 'Satu baris: nama, ukuran, tempat.', example: 'Gayo Wine Process', pic: pic(box(33) + '<path d="M32 45h55"/>') },
  textarea: { label: 'Teks panjang', about: 'Beberapa baris, tanpa gaya.', example: 'Fermentasi panjang. 200 gram.', pic: pic(box(14, 62) + '<path d="M32 30h84M32 45h70M32 60h80"/>') },
  markdown: { label: 'Tulisan berformat', about: 'Tebal, judul kecil, daftar, gambar di dalam tulisan.', example: 'Penjelasan lengkap sebuah layanan', pic: pic('<path d="M22 22h50" stroke-width="7"/><path d="M22 44h106M22 58h90M22 72h100"/>') },
  integer: { label: 'Angka', about: 'Angka bulat, tanpa koma: harga, stok, lama.', example: '85.000', pic: pic(box(33) + '<text x="32" y="51" font-size="17" fill="currentColor" stroke="none">85.000</text>') },
  boolean: { label: 'Ya atau tidak', about: 'Satu sakelar.', example: 'Tersedia: Ya', pic: pic('<rect x="45" y="31" width="60" height="28" rx="14" fill="currentColor" opacity=".35"/><circle cx="90" cy="45" r="10" fill="currentColor" stroke="none"/>') },
  date: { label: 'Tanggal', about: 'Dipilih dari kalender.', example: '17 Januari 2027', pic: pic('<rect x="45" y="18" width="60" height="56" rx="7"/><path d="M45 34h60M62 12v12M88 12v12"/><path d="M62 50h.1M75 50h.1M88 50h.1M62 63h.1M75 63h.1"/>') },
  select: { label: 'Pilihan', about: 'Pilih satu dari daftar yang Anda tulis.', example: '200 gram, 500 gram, 1 kg', pic: pic(box(33) + '<path d="M32 45h40M108 42l6 6 6-6"/>') },
  image: { label: 'Gambar', about: 'Satu gambar dari Media.', example: 'Foto produk', pic: pic('<rect x="35" y="16" width="80" height="58" rx="7"/><circle cx="58" cy="34" r="6"/><path d="m35 66 26-20 18 14 14-12 22 18"/>') },
  relation: { label: 'Ambil dari konten lain', about: 'Pilih satu isi dari jenis konten lain.', example: 'Kategori untuk artikel', pic: pic('<rect x="14" y="28" width="46" height="34" rx="6"/><rect x="90" y="28" width="46" height="34" rx="6"/><path d="M62 45h24M78 38l8 7-8 7"/>') },
  relations: { label: 'Ambil beberapa dari konten lain', about: 'Pilih beberapa isi dari jenis konten lain.', example: 'Produk terkait', pic: pic('<rect x="14" y="28" width="46" height="34" rx="6"/><rect x="90" y="12" width="46" height="28" rx="6"/><rect x="90" y="50" width="46" height="28" rx="6"/><path d="M62 45h12l12-19M74 45l12 19"/>') },
  group: { label: 'Kelompok isian', about: 'Beberapa isian yang selalu bersama.', example: 'Ukuran: panjang, lebar, tinggi', pic: pic('<rect x="20" y="12" width="110" height="66" rx="8" stroke-dasharray="7 7"/><path d="M34 32h82M34 46h82M34 60h50"/>') },
  repeater: { label: 'Daftar berbaris', about: 'Baris yang bisa ditambah, diurutkan, dan dihapus.', example: 'Varian: ukuran dan harga', pic: pic(box(8, 20) + box(34, 20) + box(60, 20) + '<path d="M32 18h50M32 44h60M32 70h40"/>') },
  gallery: { label: 'Galeri', about: 'Beberapa gambar berurutan.', example: 'Foto produk dari beberapa sisi', pic: pic('<rect x="14" y="24" width="56" height="44" rx="7"/><rect x="80" y="24" width="56" height="44" rx="7"/><path d="m14 60 18-14 16 14M80 60l18-14 16 14"/>') },
  link: { label: 'Tautan', about: 'Alamat web, atau halaman di situs ini.', example: 'Toko online Anda', pic: pic('<path d="M62 50a14 14 0 0 0 20 0l12-12a14 14 0 0 0-20-20l-4 4M88 40a14 14 0 0 0-20 0L56 52a14 14 0 0 0 20 20l4-4"/>') },
  email: { label: 'Email', about: 'Satu alamat email.', example: 'halo@usaha.id', pic: pic('<rect x="35" y="22" width="80" height="48" rx="7"/><path d="m38 28 37 24 37-24"/>') },
  file: { label: 'Berkas', about: 'Berkas PDF untuk diunduh pengunjung.', example: 'Brosur atau daftar harga', pic: pic('<path d="M52 12h32l14 14v52H52ZM84 12v14h14"/><path d="M62 52h26M62 64h18"/>') },
}
/** The kinds a field inside a group or a row may have: no list inside a list. */
const SUB = ['text', 'textarea', 'integer', 'boolean', 'date', 'select', 'image', 'link', 'email']
const nested = (f) => f.type === 'group' || f.type === 'repeater'
const noun = (f) => { const n = (f.noun || f.label || 'baris').trim(); return n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() }
const isEmail = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)
const fileSize = (bytes) => bytes > 1048576 ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
const MAX = { text: [200, 2000], textarea: [2000, 20000], markdown: [20000, 100000] }
// Which kinds a saved field may become: one entry per converter of the migration contract.
const CHANGES = {
  text: ['integer', 'textarea', 'markdown', 'date', 'boolean', 'select'], textarea: ['integer', 'text', 'markdown'],
  markdown: ['text', 'textarea'], integer: ['text', 'textarea', 'boolean'], date: ['text', 'textarea'],
  select: ['integer', 'text', 'textarea', 'boolean'], boolean: ['text'], image: ['gallery'], relation: ['relations'],
  relations: [], group: [], repeater: [], gallery: [], link: ['text', 'textarea'], email: ['text', 'textarea'], file: [],
}
CHANGES.text.push('link', 'email')

const title = (label) => field('judul', 'text', label, { required: true })
const EXAMPLES = [
  { key: 'produk', icon: 'box', label: 'Produk', one: 'produk', address: 'produk', about: 'Barang yang Anda jual.', fields: () => [title('Nama'), field('harga', 'integer', 'Harga (Rp)', { min: 0 }), field('foto', 'image', 'Foto'), field('penjelasan', 'markdown', 'Penjelasan')] },
  { key: 'layanan', icon: 'shapes', label: 'Layanan', one: 'layanan', address: 'layanan', about: 'Jasa yang bisa dipesan.', fields: () => [title('Nama'), field('ringkasan', 'textarea', 'Ringkasan'), field('foto', 'image', 'Gambar'),
    field('cara', 'select', 'Cara menentukan harga', { options: ['Harga tetap', 'Tanya dulu'], public: false, required: true }),
    field('harga', 'integer', 'Harga (Rp)', { min: 0, showIf: { field: 'cara', value: 'Harga tetap' } }), field('penjelasan', 'markdown', 'Penjelasan')] },
  { key: 'tim', icon: 'users', label: 'Tim', one: 'anggota tim', address: 'tim', about: 'Orang-orang di usaha Anda.', fields: () => [title('Nama'), field('jabatan', 'text', 'Jabatan'), field('foto', 'image', 'Foto'), field('cerita', 'textarea', 'Cerita singkat')] },
  { key: 'testimoni', icon: 'quote', label: 'Testimoni', one: 'testimoni', address: null, about: 'Kata pelanggan. Tanpa halaman sendiri.', fields: () => [title('Nama pelanggan'), field('kutipan', 'textarea', 'Kutipan', { required: true, maxLength: 500 }), field('asal', 'text', 'Asal'), field('foto', 'image', 'Foto')] },
  { key: 'acara', icon: 'calendar', label: 'Acara', one: 'acara', address: 'acara', about: 'Kegiatan dengan tanggal.', fields: () => [title('Nama acara'), field('tanggal', 'date', 'Tanggal', { required: true }), field('tempat', 'text', 'Tempat'),
    field('biaya', 'select', 'Biaya', { options: ['Gratis', 'Berbayar'] }), field('tiket', 'integer', 'Harga tiket (Rp)', { min: 0, showIf: { field: 'biaya', value: 'Berbayar' } }), field('keterangan', 'markdown', 'Keterangan')] },
]
const emptyType = () => ({ label: '', one: '', icon: 'shapes', titleField: 'judul', page: { address: '', nested: false }, rev: 1, fields: [title('Judul')] })

/** A type of the owner or a built-in one, or null. */
const typeOf = (id) => db.S.types[id] || db.S.builtin[id] || null
const isBuiltin = (id) => Object.hasOwn(db.S.builtin, id)
const address = (path) => `kopilereng.example/${path}`
const filled = (v) => Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.values(v).some(filled) : v !== undefined && v !== null && v !== ''
const number = (v) => Number(v).toLocaleString('id-ID')
const dateText = (v) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(v + 'T00:00:00Z'))
const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))
const digits = (v) => /^(?:rp\.?|idr)?\s*(?:\d{1,3}(?:[.,\s]\d{3})+|\d+)$/i.test(String(v).trim())

/** A value as a person reads it. */
function show(f, v) {
  if (!filled(v)) return 'kosong'
  if (f.type === 'boolean') return v === true ? 'Ya' : 'Tidak'
  if (f.type === 'integer') return number(v)
  if (f.type === 'date') return isDate(v) ? dateText(v) : String(v)
  if (f.type === 'image') return db.media(v)?.name || 'gambar'
  if (f.type === 'gallery') return `${v.length} gambar`
  if (f.type === 'relations') return v.map((id) => db.entry(id)).filter(Boolean).map((e) => db.title(e)).join(', ') || 'kosong'
  if (f.type === 'repeater') return `${v.length} baris`
  if (f.type === 'group') return f.fields.filter((x) => filled(v[x.name])).map((x) => `${x.label}: ${show(x, v[x.name])}`).join(', ') || 'kosong'
  if (f.type === 'file') return v.name
  if (f.type === 'relation') return db.entry(v) ? db.title(db.entry(v)) : 'kosong'
  const text = f.type === 'markdown' ? textOf(v) : String(v)
  return `“${text.length > 60 ? text.slice(0, 60) + '…' : text}”`
}

/* ---- The entry form made from a type, used by the preview and by the entry dialog ---- */

function control(f, v, id, described, path) {
  const a = `id="${id}" data-name="${esc(path)}" ${described}`
  if (f.type === 'link') return `<input class="input" ${a} list="site-pages" placeholder="https://… atau /nama-halaman" value="${esc(v ?? '')}">`
  if (f.type === 'email') return `<input class="input" type="email" ${a} maxlength="254" value="${esc(v ?? '')}">`
  if (f.type === 'file') return `<div class="row">${v ? `<span>${icon('file')} ${esc(v.name)} <span class="muted small">${fileSize(v.size)}</span></span>` : ''}<label class="btn outline sm">${v ? 'Ganti' : 'Pilih berkas PDF'}<input type="file" accept="application/pdf" class="sr" ${a}></label>${v ? `<button type="button" class="btn sm" data-unpick="${esc(path)}">Lepas</button>` : ''}</div>`
  if (f.type === 'relations') {
    const options = db.entries(f.target)
    return `<div class="stack tight" role="group" aria-label="${esc(f.label)}">${options.map((e, n) => `<label class="row"><input type="checkbox" ${n ? '' : `id="${id}"`} data-name="${esc(path)}" value="${e.id}" ${v?.includes(e.id) ? 'checked' : ''}> ${esc(db.title(e))}</label>`).join('') || '<span class="muted small">Belum ada yang bisa dipilih.</span>'}</div>`
  }
  if (f.type === 'text') return `<input class="input" ${a} maxlength="${f.maxLength || 200}" value="${esc(v ?? '')}">`
  if (f.type === 'textarea') return `<textarea class="input" rows="3" ${a} maxlength="${f.maxLength || 2000}">${esc(v ?? '')}</textarea>`
  if (f.type === 'integer') return `<input class="input" ${a} inputmode="numeric" value="${esc(v ?? '')}">`
  if (f.type === 'date') return `<input type="date" class="input" ${a} value="${esc(v ?? '')}">`
  if (f.type === 'boolean') return `<label class="row"><input type="checkbox" role="switch" class="switch" ${a} aria-label="${esc(f.label)}" ${v === true ? 'checked' : ''}><span data-word>${v === true ? 'Ya' : 'Tidak'}</span></label>`
  if (f.type === 'select') return `<select class="input" ${a}><option value="">Pilih…</option>${(f.options || []).map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
  if (f.type === 'relation') return `<select class="input" ${a}><option value="">Pilih…</option>${db.entries(f.target).map((e) => `<option value="${e.id}" ${e.id === v ? 'selected' : ''}>${esc(db.title(e))}</option>`).join('')}</select>`
  if (f.type === 'image') {
    const m = db.media(v)
    return `<div class="row">${m ? `<img src="${m.url}" alt="" style="width:96px;height:64px;object-fit:cover;border-radius:8px">` : ''}<button type="button" class="btn outline sm" ${a} data-pick>${icon('image')}${m ? 'Ganti' : 'Pilih gambar'}</button>${m ? `<button type="button" class="btn sm" data-unpick="${esc(path)}">Lepas</button>` : ''}</div>`
  }
  const bar = [['bold', 'Tebal', 'bold'], ['italic', 'Miring', 'italic'], ['insertUnorderedList', 'Daftar', 'ul']].map(([c, t, i]) => `<button type="button" data-command="${c}" title="${t}" aria-label="${t}">${icon(i)}</button>`).join('')
  return `<div class="rich-box"><div class="toolbar" role="toolbar" aria-label="Format ${esc(f.label)}" style="position:static">${bar}</div><div class="rich" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${esc(f.label)}" style="min-height:90px" ${a}>${clean(v || '', { resolve: true })}</div></div>`
}

/**
 * Draws the entry form of `def` into `host` and keeps `data` in step. Fields hidden by "show only when" disappear as the
 * answers change. Fields inside a group or a row are known by a path (`varian.1.harga`).
 * Returns {validate()} which marks what is wrong and returns how many fields are.
 */
function renderForm(host, def, data, { prefix = 'e', onChange = () => {} } = {}) {
  const whole = (f, value, path, id, hidden) => {
    const described = f.help ? `aria-describedby="${id}-help"` : ''
    const grouped = ['boolean', 'image', 'markdown', 'file', 'relations', 'group', 'repeater', 'gallery'].includes(f.type)
    const tag = grouped ? 'span class="label"' : `label for="${id}"`
    return `<div class="field" data-field="${esc(path)}" ${hidden ? 'hidden' : ''}><${tag}>${esc(f.label || 'Isian tanpa nama')}${f.required ? ' <span class="small muted">(wajib)</span>' : ''}</${grouped ? 'span' : 'label'}>${
      nested(f) || f.type === 'gallery' ? many(f, id) : control(f, value, id, described, path)}${f.help ? `<span class="hint" id="${id}-help">${esc(f.help)}</span>` : ''}</div>`
  }
  const inside = (f, item, path, id) => f.fields.map((x, n) => whole(x, item[x.name], `${path}.${x.name}`, `${id}-${n}`, false)).join('')
  const many = (f, id) => {
    if (f.type === 'group') return `<div class="sub">${inside(f, data[f.name], f.name, id)}</div>`
    const items = data[f.name]
    if (f.type === 'gallery') return Rows.html({
      id: `${prefix}-${f.name}`, items, noun: 'Gambar', compact: true, addLabel: 'Tambah gambar', name: (m) => db.media(m)?.name || '',
      body: (m) => `<div class="row photo"><span class="thumb-btn"><img src="${db.media(m)?.url || ''}" alt=""></span><span class="grow small">${esc(db.media(m)?.name || 'Gambar sudah dihapus')}</span></div>`,
    })
    return Rows.html({
      id: `${prefix}-${f.name}`, items, noun: noun(f), name: (item) => { const first = f.fields.find((x) => filled(item[x.name])); return first ? String(item[first.name]) : '' },
      body: (item, i) => inside(f, item, `${f.name}.${i}`, `${id}-${i}`),
    })
  }
  const paint = () => {
    for (const f of def.fields) {
      if ((f.type === 'repeater' || f.type === 'gallery') && !Array.isArray(data[f.name])) data[f.name] = []
      if (f.type === 'group' && !data[f.name]) data[f.name] = {}
    }
    host.innerHTML = def.fields.map((f, i) => whole(f, data[f.name], f.name, `${prefix}-${i}`, !shows(f, data))).join('')
    for (const el of host.querySelectorAll('[data-rows]')) {
      const f = def.fields.find((x) => `${prefix}-${x.name}` === el.dataset.rows)
      Rows.wire(el, {
        items: data[f.name], blank: () => ({}), add: f.type === 'gallery' ? Rows.pickImages : null,
        changed(focus) { paint(); onChange(); host.querySelector(focus)?.focus() },
      })
    }
  }
  const apply = () => { for (const f of def.fields) host.querySelector(`[data-field="${CSS.escape(f.name)}"]`).hidden = !shows(f, data) }
  /** The field at a path, and the object that holds its value. */
  const resolve = (path) => {
    const [name, a, b] = path.split('.')
    const f = def.fields.find((x) => x.name === name)
    if (a === undefined) return { f, holder: data, key: name }
    if (f.type === 'group') return { f: f.fields.find((x) => x.name === a), holder: data[name], key: a }
    return { f: f.fields.find((x) => x.name === b), holder: data[name][Number(a)], key: b }
  }
  const set = (path, value) => { const at = resolve(path); at.holder[at.key] = value; apply(); onChange() }
  const read = (el) => {
    const { f } = resolve(el.dataset.name)
    if (f.type === 'boolean') { el.parentElement.querySelector('[data-word]').textContent = el.checked ? 'Ya' : 'Tidak'; return el.checked }
    if (f.type === 'markdown') return textOf(el.innerHTML) || el.querySelector('img') ? clean(el.innerHTML) : ''
    if (f.type === 'integer') return digits(el.value) ? Number(el.value.replace(/\D/g, '')) : el.value
    if (f.type === 'relation') return el.value ? +el.value : ''
    if (f.type === 'relations') return [...host.querySelectorAll(`input[data-name="${CSS.escape(el.dataset.name)}"]:checked`)].map((c) => +c.value)
    return el.value
  }
  host.oninput = (e) => {
    const el = e.target.closest('[data-name]')
    if (!el || el.type === 'file') return
    const wrap = el.closest('[data-field]')
    wrap.querySelector(':scope > .err')?.remove(); el.removeAttribute('aria-invalid')
    set(el.dataset.name, read(el))
  }
  host.onchange = (e) => {
    const el = e.target
    if (el.type !== 'file' || !el.files[0]) return
    const file = el.files[0], path = el.dataset.name
    if (file.type !== 'application/pdf' || file.size > 5 * 1024 * 1024) return window.O.toast('Pilih berkas PDF, paling besar 5 MB.', 'error')
    set(path, { name: file.name, size: file.size }); paint()
  }
  host.onclick = async (e) => {
    const command = e.target.closest('[data-command]')
    if (command) { const editor = command.closest('.rich-box').querySelector('.rich'); editor.focus(); document.execCommand(command.dataset.command); set(editor.dataset.name, read(editor)); return }
    const pick = e.target.closest('[data-pick]'), unpick = e.target.closest('[data-unpick]')
    if (!pick && !unpick) return
    const path = pick ? pick.dataset.name : unpick.dataset.unpick
    const value = pick ? await pickImage() : ''
    if (pick && !value) return
    set(path, value); paint(); host.querySelector(`[data-name="${CSS.escape(path)}"]`)?.focus()
  }
  paint()
  /** Why a filled or missing value cannot be saved, or ''. */
  const problem = (f, v) => f.required && !filled(v) ? `${f.label} wajib diisi.`
    : !filled(v) ? ''
    : f.type === 'integer' && typeof v !== 'number' ? 'Tulis angka bulat, misalnya 85000.'
    : f.type === 'integer' && filled(f.min) && v < +f.min ? `Paling kecil ${number(f.min)}.`
    : f.type === 'integer' && filled(f.max) && v > +f.max ? `Paling besar ${number(f.max)}.`
    : f.type === 'select' && !f.options.includes(v) ? 'Pilih salah satu dari daftar.'
    : f.type === 'link' && !safeUrl(v) ? 'Alamat harus diawali https:// atau “/”.'
    : f.type === 'email' && !isEmail(v) ? 'Alamat email belum lengkap.' : ''
  return {
    validate() {
      let first = null, count = 0
      for (const el of host.querySelectorAll('.err')) el.remove()
      for (const el of host.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid')
      const mark = (path, message) => {
        if (!message) return
        count += 1
        const wrap = host.querySelector(`[data-field="${CSS.escape(path)}"]`)
        wrap.insertAdjacentHTML('beforeend', `<span class="err">${esc(message)}</span>`)
        const el = wrap.querySelector('input, textarea, select, button, [contenteditable]')
        el.setAttribute('aria-invalid', 'true'); first ||= el
      }
      for (const f of def.fields) {
        if (!shows(f, data)) continue
        if (f.type === 'group') for (const x of f.fields) mark(`${f.name}.${x.name}`, problem(x, data[f.name][x.name]))
        else if (f.type === 'repeater') {
          if (f.required && !data[f.name].length) mark(f.name, `${f.label}: tambahkan paling sedikit satu ${noun(f).toLowerCase()}.`)
          data[f.name].forEach((item, i) => { for (const x of f.fields) { const m = problem(x, item[x.name]); mark(`${f.name}.${i}.${x.name}`, m && `${noun(f)} ${i + 1}: ${m}`) } })
        } else mark(f.name, problem(f, data[f.name]))
      }
      first?.focus()
      return count
    },
  }
}

/* ---- What saving a type does to the entries it has ---- */

/** Reads an old value as the new kind. Returns undefined when it cannot be read. */
function convert(from, to, v, options) {
  if (!filled(v)) return ''
  if (from === to) return v
  if (from === 'image' && to === 'gallery') return [v]
  if (from === 'relation' && to === 'relations') return [v]
  const text = from === 'markdown' ? textOf(v) : String(v).trim()
  if (to === 'link') return safeUrl(text) ? text : undefined
  if (to === 'email') return isEmail(text) ? text : undefined
  if (to === 'integer') return digits(text) ? Number(text.replace(/\D/g, '')) : undefined
  if (to === 'text' || to === 'textarea') return from === 'boolean' ? (v ? 'ya' : 'tidak') : text
  if (to === 'markdown') return `<p>${esc(text)}</p>`
  if (to === 'boolean') return ['ya', 'true', '1'].includes(text.toLowerCase()) ? true : ['tidak', 'false', '0'].includes(text.toLowerCase()) ? false : undefined
  if (to === 'select') return (options || []).includes(text) ? text : undefined
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  const iso = match ? `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}` : text
  return to === 'date' && isDate(iso) ? iso : undefined
}

/** Why a converted value does not fit the new rules, or ''. */
function misfit(f, v) {
  if (f.required && !filled(v)) return 'belum diisi'
  if (!filled(v)) return ''
  if (f.type === 'select' && !f.options.includes(v)) return 'tidak ada lagi di pilihan'
  if (f.type === 'integer' && ((filled(f.min) && v < +f.min) || (filled(f.max) && v > +f.max))) return 'di luar batas angka'
  if (['text', 'textarea'].includes(f.type) && String(v).length > (f.maxLength || MAX[f.type][0])) return 'terlalu panjang'
  return ''
}

const versions = (e) => {
  if (!e.live) return [['draft', '']]
  return JSON.stringify(e.live) === JSON.stringify(e.draft) ? [['both', '']] : [['live', 'yang tampil di situs'], ['draft', 'perubahan yang belum terbit']]
}

/**
 * Compares the saved type with the edited one (the same field names for fields that stayed). `lines` say what happens in
 * plain words; `questions` are the values Ruang cannot make by itself; `rewrites` says whether entries change.
 */
/** The rows that hold a group's or a repeated field's values in one version. */
const rowsOf = (f, data) => f.type === 'group' ? (data[f.name] ? [data[f.name]] : []) : data[f.name] || []
const tightens = (o, f) => !o || o.type !== f.type || (f.required && !o.required) || JSON.stringify([o.options, o.maxLength, o.min, o.max]) !== JSON.stringify([f.options, f.maxLength, f.min, f.max])

/** What changes inside a group or the rows of a repeated field: the same sentences as for a field, naming the row. */
function compareInside(entries, word, before, after, out) {
  const old = new Map(before.fields.map((x) => [x.name, x])), now = new Map(after.fields.map((x) => [x.name, x]))
  const place = (x) => `“${after.label} › ${x.label}”`
  const where = (i) => after.type === 'group' ? '' : `${noun(after)} ${i + 1}`
  for (const x of before.fields) {
    if (now.has(x.name)) continue
    let rows = 0
    const used = entries.filter((e) => {
      const count = rowsOf(before, e.draft).filter((r) => filled(r[x.name])).length
      rows += count
      return count || (e.live && rowsOf(before, e.live).some((r) => filled(r[x.name])))
    }).length
    out.lines.push(`Isian ${`“${before.label} › ${x.label}”`} dihapus.${used ? ` Isinya ${after.type === 'repeater' ? `di ${rows} baris pada ` : 'di '}${used} ${word} hilang dari formulir dan situs; riwayat tiap isi masih menyimpannya.` : ''}`)
    out.rewrites ||= used > 0
  }
  for (const x of after.fields) {
    const o = old.get(x.name)
    if (!o) out.lines.push(`Isian baru ${place(x)} (${KINDS[x.type].label.toLowerCase()}).`)
    else {
      if (o.label !== x.label) out.lines.push(`“${before.label} › ${o.label}” sekarang bernama ${place(x)}. Isinya tidak berubah.`)
      if (o.type !== x.type) out.lines.push(`${place(x)} berubah dari ${KINDS[o.type].label.toLowerCase()} menjadi ${KINDS[x.type].label.toLowerCase()}.`)
      if (!o.required && x.required) out.lines.push(`${place(x)} menjadi wajib.`)
      if (o.public !== x.public) out.lines.push(`${place(x)} ${x.public ? 'mulai' : 'berhenti'} tampil di situs.`)
    }
    if (!tightens(o, x)) continue
    const converted = []
    let asked = 0
    for (const e of entries) {
      for (const [which, note] of versions(e)) {
        rowsOf(before, which === 'draft' ? e.draft : e.live).forEach((row, i) => {
          const raw = o ? row[x.name] : ''
          const value = o ? convert(o.type, x.type, raw, x.options) : ''
          const problem = value === undefined ? 'tidak bisa diubah sendiri' : misfit(x, value)
          if (problem) { asked += 1; out.questions.push({ entry: e, which, note, field: x, parent: after.name, row: i, where: where(i), raw: o ? show(o, raw) : 'kosong', problem }) }
          else if (o && o.type !== x.type && filled(raw)) { converted.push([`${db.title(e)}${where(i) ? `, ${where(i)}` : ''}`, show(o, raw), show(x, value), note]); out.rewrites = true }
        })
      }
    }
    // A row that is the same in the published version and in the unpublished changes is shown, and asked, once.
    const once = [...new Map(converted.map((row) => {
      const key = row.slice(0, 3).join('|')
      return [key, converted.filter((other) => other.slice(0, 3).join('|') === key).length > 1 ? row.slice(0, 3) : row]
    })).values()]
    for (let i = out.questions.length - 1; i > 0; i--) {
      const q = out.questions[i]
      const first = out.questions.find((p) => p !== q && p.entry === q.entry && p.row === q.row && p.field === q.field && p.raw === q.raw)
      if (first && q.field === x) { Object.assign(first, { which: 'both', note: '' }); out.questions.splice(i, 1); asked -= 1 }
    }
    if (once.length) out.lines.push({ text: `Diubah otomatis (${once.length}):`, rows: once })
    if (asked) { out.lines.push(`${place(x)}: ${asked} baris perlu Anda tentukan di bawah.`); out.rewrites = true }
  }
  if (before.fields.filter((x) => now.has(x.name)).map((x) => x.name).join() !== after.fields.filter((x) => old.has(x.name)).map((x) => x.name).join()) out.lines.push(`Urutan isian di dalam “${after.label}” berubah.`)
}

function compare(id, before, after) {
  const entries = db.entries(id), lines = [], questions = [], blocked = []
  const old = new Map(before.fields.map((f) => [f.name, f])), now = new Map(after.fields.map((f) => [f.name, f]))
  const word = (before.one || before.label).toLowerCase()
  const count = (n) => `${n} ${word}`
  let rewrites = false
  if (before.label !== after.label) lines.push(`Nama di menu berubah dari “${before.label}” menjadi “${after.label}”.`)
  if (before.one !== after.one) lines.push(`Tombol akan berbunyi “Tambah ${after.one.toLowerCase()}”.`)
  const was = before.page?.address, is = after.page?.address
  if (!before.page && after.page) lines.push(`Situs mendapat halaman daftar di ${address(is)} dan satu halaman untuk tiap ${word} yang terbit.`)
  else if (before.page && !after.page) lines.push(`Halaman daftar ${address(was)} dan halaman tiap ${word} dihapus dari situs. Isinya tetap tersimpan.`)
  else if (before.page && was !== is) lines.push(`Alamat di situs berubah dari ${address(was)} menjadi ${address(is)}. Alamat lama diteruskan ke yang baru.`)
  if (before.page && after.page && before.page.nested !== after.page.nested) {
    const below = entries.filter((e) => e.draft.parent || e.live?.parent).length
    if (after.page.nested) lines.push(`Halaman ${word} bisa ditaruh di bawah halaman ${word} lain.`)
    else if (below) blocked.push(`${count(below)} masih berada di bawah halaman lain. Keluarkan dulu dari induknya.`)
    else lines.push(`Halaman ${word} tidak lagi bisa bertingkat.`)
  }
  if (before.titleField !== after.titleField) lines.push(`Judul tiap ${word} sekarang diambil dari “${now.get(after.titleField).label}”.`)

  for (const f of before.fields) {
    if (now.has(f.name)) continue
    const used = entries.filter((e) => filled(e.draft[f.name]) || filled(e.live?.[f.name])).length
    lines.push(`Isian “${f.label}” dihapus.${used ? ` Isinya di ${count(used)} hilang dari formulir dan situs; riwayat tiap isi masih menyimpannya.` : ''}`)
    rewrites ||= used > 0
  }
  for (const f of after.fields) {
    const o = old.get(f.name)
    if (!o) {
      lines.push(`Isian baru “${f.label}” (${KINDS[f.type].label.toLowerCase()}).${entries.length && !f.required ? ` ${count(entries.length)} yang sudah ada belum mengisinya.` : ''}`)
    } else {
      if (o.label !== f.label) lines.push(`“${o.label}” sekarang bernama “${f.label}”. Isinya tidak berubah.`)
      if (o.type !== f.type) lines.push(`“${f.label}” berubah dari ${KINDS[o.type].label.toLowerCase()} menjadi ${KINDS[f.type].label.toLowerCase()}.`)
      if (!o.required && f.required) lines.push(`“${f.label}” menjadi wajib.`)
      if (o.required && !f.required) lines.push(`“${f.label}” tidak wajib lagi.`)
      if (after.page && before.page && o.public !== f.public) lines.push(`“${f.label}” ${f.public ? 'mulai' : 'berhenti'} tampil di situs.`)
      if (JSON.stringify(o.showIf || null) !== JSON.stringify(f.showIf || null)) lines.push(f.showIf ? `“${f.label}” hanya tampil kalau “${now.get(f.showIf.field).label}” berisi “${f.showIf.value === 'true' ? 'Ya' : f.showIf.value === 'false' ? 'Tidak' : f.showIf.value}”.` : `“${f.label}” selalu tampil.`)
      if (o.type === f.type && ['help', 'options', 'maxLength', 'min', 'max', 'def', 'target', 'onDelete'].some((k) => JSON.stringify(o[k] ?? '') !== JSON.stringify(f[k] ?? ''))) lines.push(`Petunjuk, pilihan, atau batas “${f.label}” diperbarui.`)
    }
    if (o && o.type === f.type && nested(f)) {
      const out = { lines, questions, rewrites }
      compareInside(entries, word, o, f, out)
      rewrites = out.rewrites
      continue
    }
    if (!entries.length) continue
    if (!o && !f.required) continue
    const converted = []
    let asked = 0
    for (const e of entries) {
      for (const [which, note] of versions(e)) {
        const data = which === 'draft' ? e.draft : e.live
        const raw = o ? data[f.name] : ''
        let value = o ? convert(o.type, f.type, raw, f.options) : ''
        // Only a field that changed can make a value stop fitting.
        if (!tightens(o, f)) continue
        const hidden = !shows(f, data)
        const problem = value === undefined ? 'tidak bisa diubah sendiri' : hidden ? '' : misfit(f, value)
        if (problem) { asked += 1; questions.push({ entry: e, which, note, field: f, raw: o ? show(o, raw) : 'kosong', problem }) }
        else if (o && o.type !== f.type && filled(raw)) { converted.push([db.title(e), show(o, raw), show(f, value), note]); rewrites = true }
      }
    }
    if (converted.length) lines.push({ text: `Diubah otomatis (${converted.length}):`, rows: converted })
    if (asked) { lines.push(`“${f.label}”: ${asked} isi perlu Anda tentukan di bawah.`); rewrites = true }
  }
  if (before.fields.filter((f) => now.has(f.name)).map((f) => f.name).join() !== after.fields.filter((f) => old.has(f.name)).map((f) => f.name).join()) lines.push('Urutan isian di formulir berubah.')
  return { lines, questions, blocked, rewrites, entries: entries.length }
}

/** Writes the change to the entries: removed fields go, changed kinds are converted, answers fill the rest. */
function rewrite(id, before, after, answers) {
  const old = new Map(before.fields.map((f) => [f.name, f]))
  const names = new Set(after.fields.map((f) => f.name))
  for (const e of db.entries(id)) {
    let touched = false
    for (const which of ['draft', 'live']) {
      const data = e[which]
      if (!data) continue
      const next = { ...data }
      for (const name of old.keys()) if (!names.has(name)) delete next[name]
      for (const f of after.fields) {
        const o = old.get(f.name)
        if (o && o.type !== f.type) next[f.name] = convert(o.type, f.type, data[f.name], f.options) ?? ''
        const mine = answers.filter((a) => a.entry === e.id && (a.which === which || a.which === 'both'))
        if (o && o.type === f.type && nested(f) && data[f.name] && JSON.stringify(o.fields) !== JSON.stringify(f.fields)) {
          const rows = rowsOf(f, data).map((row, i) => {
            const out = {}
            for (const x of f.fields) {
              const was = o.fields.find((y) => y.name === x.name)
              const answer = mine.find((a) => a.parent === f.name && a.field === x.name && a.row === i)
              if (answer) out[x.name] = answer.value
              else if (was && row[x.name] !== undefined) out[x.name] = convert(was.type, x.type, row[x.name], x.options) ?? ''
            }
            return out
          })
          next[f.name] = f.type === 'group' ? rows[0] : rows
        }
        const answer = mine.find((a) => a.field === f.name && !a.parent)
        if (answer) next[f.name] = answer.value
      }
      if (!after.page?.nested) delete next.parent
      if (JSON.stringify(next) !== JSON.stringify(data)) { e[which] = next; touched = true }
    }
    if (touched) {
      e.history.push({ at: new Date().toISOString(), by: window.O.ME, what: 'Disesuaikan karena jenis konten berubah', data: structuredClone(e.draft) })
      e.seq += 1
    }
  }
}

/** What still uses a type, as reasons it cannot be deleted. */
function uses(id) {
  const reasons = [], entries = db.entries(id).length, def = typeOf(id)
  if (entries) reasons.push({ text: `Masih ada ${entries} ${def.one.toLowerCase()}. Hapus dulu isinya.`, href: `owner-content.html?type=${id}`, link: 'Lihat isinya' })
  for (const [other, t] of Object.entries({ ...db.S.builtin, ...db.S.types })) {
    for (const f of t.fields) if (other !== id && f.type === 'relation' && f.target === id) reasons.push({ text: `Isian “${f.label}” di ${t.label} mengambil dari sini.`, href: `owner-type.html?id=${other}`, link: `Buka ${t.label}` })
  }
  const points = (item) => (item.target.kind === 'list' && item.target.type === id) || (item.children || []).some(points)
  const menus = [['header', 'Menu atas'], ['footer', 'Menu bawah']].filter(([k]) => db.S.menus[k].some(points)).map(([, name]) => name)
  if (menus.length) reasons.push({ text: `${menus.join(' dan ')} memuat daftar ${def.label.toLowerCase()}.`, href: 'owner-menu.html', link: 'Buka Menu' })
  if (db.S.home.kind === 'list' && db.S.home.type === id) reasons.push({ text: `Beranda menampilkan daftar ${def.label.toLowerCase()}.`, href: 'owner-home.html', link: 'Buka Beranda' })
  return reasons
}

/** Why an address cannot be used for the type `id`, or ''. */
function addressProblem(value, id) {
  if (!value) return 'Alamat wajib diisi kalau jenis ini punya halaman.'
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(value) || value.length > 60) return 'Pakai huruf kecil, angka, dan tanda hubung, paling panjang 60.'
  if (['admin', 'api', 'app', 'assets', 'login', 'mcp', 'media', 'notes', 'oauth', 'setup'].includes(value)) return `“${value}” dipakai oleh sistem. Pilih alamat lain.`
  for (const [other, t] of Object.entries({ ...db.S.builtin, ...db.S.types })) if (other !== id && t.page?.address === value) return `Alamat ini sudah dipakai ${t.label}.`
  const page = db.entries('halaman').find((e) => !e.draft.parent && (e.draft.alamat === value || e.live?.alamat === value))
  return page ? `Alamat ini sudah dipakai halaman “${db.title(page)}”.` : ''
}

window.Types = { KINDS, SUB, MAX, CHANGES, EXAMPLES, nested, noun, fileSize, emptyType, typeOf, isBuiltin, address, filled, show, renderForm, convert, compare, rewrite, uses, addressProblem }
})()
