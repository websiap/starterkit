// The screen that makes and changes one content type (owner-type.html).
(() => {
const { db, TYPES, syncTypes, field, esc, uid, slugify, icon, toast, dialog, confirmDialog, sortable, moveIn, shell, paintSidebar, OTHER } = window.O
const { KINDS, SUB, MAX, CHANGES, EXAMPLES, nested, noun, emptyType, typeOf, isBuiltin, address, filled, show, renderForm, convert, compare, rewrite, uses, addressProblem } = window.Types
const $ = (s, root = document) => root.querySelector(s)
const query = new URLSearchParams(location.search)
const example = EXAMPLES.find((x) => x.key === query.get('baru'))
let id = query.get('id')
let isNew = !id
let many = false

const fresh = () => example
  ? { label: example.label, one: example.one, icon: example.icon, titleField: 'judul', page: example.address ? { address: example.address, nested: false } : null, rev: 1, fields: example.fields() }
  : emptyType()
let saved = isNew ? fresh() : structuredClone(typeOf(id))
if (!saved) {
  shell('jenis', [['Jenis konten', 'owner-types.html'], ['Tidak ada']])
  $('#editor').hidden = true; $('#missing').hidden = false; $('#h').textContent = ''
  return
}
const builtin = !isNew && isBuiltin(id)
shell('jenis', [['Jenis konten', 'owner-types.html'], [isNew ? 'Baru' : saved.label]])

/* ---- The draft being edited. Fields are known by `key`; saved fields use their name as the key. ---- */
const edit = (type) => ({
  label: type.label, one: type.one, icon: type.icon, titleField: type.titleField,
  pages: !!type.page, address: type.page?.address ?? '', nested: !!type.page?.nested,
  fields: type.fields.map((f) => ({ ...structuredClone(f), ...(f.fields ? { fields: f.fields.map((x) => ({ ...structuredClone(x), key: isNew ? uid('f') : x.name, name: isNew ? null : x.name })) } : {}), key: isNew ? uid('f') : f.name, name: isNew ? null : f.name })),
})
let work, base, touched
function load(type) {
  saved = type
  work = edit(type)
  if (isNew) work.titleField = work.fields[0].key
  // Conditions of the examples name fields; the editor works with keys.
  for (const f of work.fields) if (f.showIf) f.showIf = { field: work.fields.find((x) => (x.name || type.fields[work.fields.indexOf(x)].name) === f.showIf.field)?.key, value: f.showIf.value }
  base = JSON.stringify(work)
  touched = { one: !isNew || !!type.one, address: !isNew || !!type.page?.address }
}
load(saved)
const entries = () => isNew ? [] : db.entries(id)
const dirty = () => JSON.stringify(work) !== base
const errors = new Map()
const open = new Set()
const savedField = (f) => (f.name ? saved.fields.find((x) => x.name === f.name) : null)

/* ---- Basics ---- */
const errorLine = (key) => errors.has(key) ? `<span class="err" id="err-${key}">${esc(errors.get(key))}</span>` : ''
const marks = (key) => errors.has(key) ? `aria-invalid="true" aria-describedby="err-${key}"` : ''
const addressHint = () => {
  const path = work.address || 'alamat'
  return `Daftar: ${address(path)}<br>Satu ${esc(work.one.toLowerCase() || 'isi')}: ${address(`${path}/nama-${slugify(work.one) || 'isi'}`)}`
}
function paintBasics() {
  if (builtin) {
    $('#basics').innerHTML = `<p><strong>${esc(saved.label)}</strong> adalah jenis bawaan. Nama, sebutan, dan halamannya sudah diatur Ruang.</p>`
    return
  }
  $('#basics').innerHTML = `
    <div class="field"><label for="t-label">Nama jenis konten</label><input class="input" id="t-label" maxlength="100" value="${esc(work.label)}" ${marks('label')}><span class="hint">Muncul di menu samping. Contoh: Produk.</span>${errorLine('label')}</div>
    <div class="field"><label for="t-one">Sebutan untuk satu isi</label><input class="input" id="t-one" maxlength="100" value="${esc(work.one)}" ${marks('one')}><span class="hint" id="one-hint">Tombolnya berbunyi “Tambah ${esc(work.one.toLowerCase() || '…')}”.</span>${errorLine('one')}</div>
    <label class="opt"><input type="checkbox" role="switch" class="switch" id="t-pages" ${work.pages ? 'checked' : ''}><span class="grow"><strong>Punya halaman di situs</strong><br><span class="muted small">Satu halaman daftar, dan satu halaman untuk tiap isi yang terbit. Tampilannya standar, memakai warna dan huruf situs Anda.</span></span></label>
    <div class="stack" ${work.pages ? '' : 'hidden'}>
      <div class="field"><label for="t-address">Alamat di situs</label><div class="prefixed"><span>kopilereng.example/</span><input class="input" id="t-address" maxlength="60" autocapitalize="off" spellcheck="false" value="${esc(work.address)}" ${marks('address')}></div><span class="hint" id="address-hint">${addressHint()}</span>${errorLine('address')}</div>
      <label class="opt"><input type="checkbox" id="t-nested" ${work.nested ? 'checked' : ''}><span><strong>Halaman bisa berada di bawah halaman lain</strong><br><span class="muted small">Misalnya ${address('layanan/sangrai/untuk-kafe')}. Saat mengisi, Anda memilih induknya.</span></span></label>
    </div>`
}

/* ---- Fields ---- */
const conditionSources = (f) => work.fields.slice(0, work.fields.indexOf(f)).filter((x) => ['select', 'boolean'].includes(x.type) && !x.showIf)
const conditionValues = (source) => source.type === 'boolean' ? [['true', 'Ya'], ['false', 'Tidak']] : (source.options || []).map((o) => [o, o])
const allowedKinds = (f) => {
  const old = savedField(f)
  return old && entries().length ? [old.type, ...CHANGES[old.type]] : Object.keys(KINDS)
}
const targets = () => Object.entries({ ...db.S.builtin, ...db.S.types })
const note = (f) => [
  KINDS[f.type].label,
  nested(f) && `${f.fields.length} isian di dalamnya`,
  f.key === work.titleField && '<span class="badge success">Judul</span>',
  f.required && '<span class="badge">Wajib</span>',
  work.pages && !f.public && '<span class="badge warning">Tidak tampil di situs</span>',
  f.showIf && '<span class="badge">Tampil bersyarat</span>',
  f.locked && '<span class="badge">Bawaan</span>',
  !isNew && !f.name && '<span class="badge warning">Baru, belum disimpan</span>',
].filter(Boolean).join(' · ')

function settings(f) {
  const k = `f-${f.key}`, old = savedField(f), isTitle = f.key === work.titleField, locked = !!f.locked
  const kinds = allowedKinds(f)
  const sources = conditionSources(f)
  const source = f.showIf && work.fields.find((x) => x.key === f.showIf.field)
  const lengths = MAX[f.type]
  const limit = (key, label, value, attrs = '') => `<div class="field grow" style="min-width:120px"><label for="${k}-${key}">${label}</label><input class="input" id="${k}-${key}" data-prop="${key}" value="${esc(value ?? '')}" ${attrs}></div>`
  const initial = ['image', 'relation', 'markdown', 'relations', 'group', 'repeater', 'gallery', 'link', 'email', 'file'].includes(f.type) ? ''
    : f.type === 'boolean' ? `<div class="field grow" style="min-width:140px"><label for="${k}-def">Isi awal</label><select class="input" id="${k}-def" data-prop="def"><option value="">Tidak ada</option><option value="true" ${f.def === 'true' ? 'selected' : ''}>Ya</option><option value="false" ${f.def === 'false' ? 'selected' : ''}>Tidak</option></select></div>`
    : f.type === 'select' ? `<div class="field grow" style="min-width:140px"><label for="${k}-def">Pilihan awal</label><select class="input" id="${k}-def" data-prop="def"><option value="">Tidak ada</option>${(f.options || []).map((o) => `<option ${o === f.def ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`
    : limit('def', 'Isi awal', f.def, f.type === 'date' ? 'type="date"' : f.type === 'integer' ? 'inputmode="numeric"' : '')
  const bounds = lengths ? limit('maxLength', 'Paling banyak huruf', f.maxLength, `inputmode="numeric" placeholder="${lengths[0]}"`)
    : f.type === 'integer' ? limit('min', 'Angka paling kecil', f.min, 'inputmode="numeric"') + limit('max', 'Angka paling besar', f.max, 'inputmode="numeric"') : ''
  return `
    <div class="field"><label for="${k}-label">Nama isian</label><input class="input" id="${k}-label" data-prop="label" maxlength="100" value="${esc(f.label)}" ${marks(`${f.key}-label`)}>${errorLine(`${f.key}-label`)}</div>
    <div class="field"><label for="${k}-type">Jenis isian</label><select class="input" id="${k}-type" data-prop="type" ${locked || kinds.length === 1 ? 'disabled' : ''}>${Object.entries(KINDS).map(([key, kind]) => `<option value="${key}" ${key === f.type ? 'selected' : ''} ${kinds.includes(key) ? '' : 'disabled'}>${kind.label}${kinds.includes(key) ? '' : ' (isi lama tidak bisa dipindah)'}</option>`).join('')}</select>
      <span class="hint">${locked ? 'Isian bawaan: jenis dan wajibnya tetap, karena situs memakainya.' : kinds.length === 1 ? 'Sudah ada isinya, jadi jenisnya tidak bisa diubah. Buat isian baru kalau perlu.' : old && entries().length ? 'Sudah ada isinya: hanya jenis yang bisa menerima isi lama yang bisa dipilih.' : esc(KINDS[f.type].about)}</span></div>
    ${f.type === 'select' ? `<div class="field"><label for="${k}-options">Pilihan, satu per baris</label><textarea class="input" rows="3" id="${k}-options" data-prop="options" ${marks(`${f.key}-options`)}>${esc((f.options || []).join('\n'))}</textarea>${errorLine(`${f.key}-options`)}</div>` : ''}
    ${nested(f) ? insideSettings(f) : ''}
    ${f.type === 'relation' || f.type === 'relations' ? `<div class="field"><label for="${k}-target">Ambil dari</label><select class="input" id="${k}-target" data-prop="target" ${locked || (old && entries().length) ? 'disabled' : ''} ${marks(`${f.key}-target`)}><option value="">Pilih jenis konten…</option>${targets().map(([t, d]) => `<option value="${t}" ${t === f.target ? 'selected' : ''}>${esc(d.label)}</option>`).join('')}</select>${errorLine(`${f.key}-target`)}</div>
      <fieldset class="stack tight" style="border:0;padding:0;margin:0"><legend class="label">Kalau yang sedang dipilih mau dihapus</legend>
        <label class="opt"><input type="radio" name="${k}-del" id="${k}-restrict" data-prop="onDelete" value="restrict" ${f.onDelete !== 'clear' ? 'checked' : ''} ${locked ? 'disabled' : ''}><span>Cegah. Tidak bisa dihapus selama masih dipilih di sini.</span></label>
        <label class="opt"><input type="radio" name="${k}-del" id="${k}-clear" data-prop="onDelete" value="clear" ${f.onDelete === 'clear' ? 'checked' : ''} ${locked || f.required ? 'disabled' : ''}><span>Boleh, isian ini jadi kosong.${f.required ? ' <span class="muted">Tidak bisa untuk isian wajib.</span>' : ''}</span></label></fieldset>` : ''}
    <div class="field"><label for="${k}-help">Petunjuk pengisian <span class="muted">(boleh kosong)</span></label><input class="input" id="${k}-help" data-prop="help" maxlength="200" value="${esc(f.help || '')}"><span class="hint">Tampil di bawah isian, untuk yang mengisi.</span></div>
    <label class="opt"><input type="checkbox" id="${k}-required" data-prop="required" ${f.required ? 'checked' : ''} ${isTitle || locked ? 'disabled' : ''}><span><strong>Wajib diisi</strong></span></label>
    <label class="opt"><input type="checkbox" id="${k}-public" data-prop="public" ${f.public ? 'checked' : ''} ${(isTitle && work.pages) || locked ? 'disabled' : ''}><span><strong>Tampilkan di situs</strong><br><span class="muted small">${!work.pages ? 'Jenis ini belum punya halaman, jadi belum ada yang tampil.' : f.public ? (f.type === 'boolean' ? 'Di situs tampil sebagai tanda kecil, hanya kalau jawabannya Ya.' : 'Dilihat pengunjung di halaman tiap isi.') : 'Hanya terlihat di admin.'}</span></span></label>
    ${f.type === 'text' ? `<label class="opt"><input type="checkbox" id="${k}-title" data-prop="title" ${isTitle ? 'checked disabled' : ''} ${builtin ? 'disabled' : ''}><span><strong>Jadikan judul</strong><br><span class="muted small">${isTitle ? 'Dipakai di daftar dan sebagai judul halaman. Untuk menggantinya, centang isian teks pendek lain.' : 'Dipakai di daftar dan sebagai judul halaman.'}</span></span></label>` : ''}
    ${isTitle || locked ? '' : `<div class="stack tight"><label class="opt"><input type="checkbox" role="switch" class="switch" id="${k}-if" data-prop="if" ${f.showIf ? 'checked' : ''} ${sources.length || f.showIf ? '' : 'disabled'}><span><strong>Tampilkan hanya jika…</strong><br><span class="muted small">${sources.length || f.showIf ? 'Isian ini muncul di formulir hanya untuk jawaban tertentu. Saat tersembunyi, tidak wajib dan tidak tampil di situs.' : 'Perlu isian “Pilihan” atau “Ya atau tidak” di atasnya.'}</span></span></label>
      ${f.showIf ? `<div class="row" style="align-items:flex-start"><div class="field grow" style="min-width:140px"><label for="${k}-iffield">Isian</label><select class="input" id="${k}-iffield" data-prop="iffield">${sources.map((x) => `<option value="${x.key}" ${x.key === f.showIf.field ? 'selected' : ''}>${esc(x.label)}</option>`).join('')}</select></div>
        <div class="field grow" style="min-width:140px"><label for="${k}-ifvalue">Berisi</label><select class="input" id="${k}-ifvalue" data-prop="ifvalue" ${marks(`${f.key}-if`)}>${source ? conditionValues(source).map(([v, t]) => `<option value="${esc(v)}" ${v === f.showIf.value ? 'selected' : ''}>${esc(t)}</option>`).join('') : ''}</select></div></div>${errorLine(`${f.key}-if`)}` : ''}</div>`}
    ${bounds || initial ? `<details class="limits" id="${k}-limits" ${open.has(`${f.key}-limits`) || errors.has(`${f.key}-limits`) ? 'open' : ''}><summary>Batas dan isi awal</summary><div class="row" style="align-items:flex-start">${bounds}${initial}</div>${errorLine(`${f.key}-limits`)}</details>` : ''}`
}

/** The fields inside a group or a row: the same acts as for a field, with fewer settings. */
const blankInside = () => ({ key: uid('f'), name: null, type: 'text', label: '', required: false, public: work.pages })
const savedInside = (f, x) => (x.name ? savedField(f)?.fields?.find((y) => y.name === x.name) : null)
function insideSettings(f) {
  const repeated = f.type === 'repeater'
  const body = (x, i) => {
    const k = `f-${f.key}-${x.key}`, old = savedInside(f, x)
    const kinds = old && entries().length ? SUB.filter((t) => t === old.type || CHANGES[old.type].includes(t)) : SUB
    return `<div class="row" style="align-items:flex-start">
        <div class="field grow" style="min-width:130px"><label for="${k}-label">Nama isian</label><input class="input" id="${k}-label" data-inside="${i}" data-sub="label" maxlength="100" value="${esc(x.label)}"></div>
        <div class="field grow" style="min-width:130px"><label for="${k}-type">Jenis isian</label><select class="input" id="${k}-type" data-inside="${i}" data-sub="type">${kinds.map((t) => `<option value="${t}" ${t === x.type ? 'selected' : ''}>${KINDS[t].label}</option>`).join('')}</select></div></div>
      ${x.type === 'select' ? `<div class="field"><label for="${k}-options">Pilihan, satu per baris</label><textarea class="input" rows="3" id="${k}-options" data-inside="${i}" data-sub="options">${esc((x.options || []).join('\n'))}</textarea></div>` : ''}
      <div class="row"><label class="row"><input type="checkbox" id="${k}-required" data-inside="${i}" data-sub="required" ${x.required ? 'checked' : ''}> Wajib diisi</label>
        <label class="row"><input type="checkbox" id="${k}-public" data-inside="${i}" data-sub="public" ${x.public ? 'checked' : ''}> Tampilkan di situs</label></div>`
  }
  return `${repeated ? `<div class="field"><label for="f-${f.key}-noun">Sebutan untuk satu baris</label><input class="input" id="f-${f.key}-noun" data-prop="noun" maxlength="40" value="${esc(f.noun || '')}" placeholder="varian"><span class="hint">Tombolnya berbunyi “Tambah ${esc(noun(f).toLowerCase())}”.</span></div>` : ''}
    <div class="field"><span class="label">${repeated ? 'Isian di tiap baris' : 'Isian di dalam kelompok'}</span>
      ${Rows.html({ id: `in-${f.key}`, items: f.fields, noun: 'Isian', body, addLabel: 'Tambah isian di dalamnya', max: 20, name: (x) => x.label, fixed: () => f.fields.length < 2 })}
      ${errorLine(`${f.key}-inside`)}</div>`
}
function wireInside() {
  for (const host of $('#fields').querySelectorAll('[data-rows^="in-"]')) {
    const f = work.fields.find((x) => `in-${x.key}` === host.dataset.rows)
    Rows.wire(host, {
      items: f.fields, blank: blankInside, max: 20,
      // A copy is a new field: it takes its own name when the type is saved.
      changed(focus) {
        const seen = new Set()
        for (const x of f.fields) { if (seen.has(x.key)) { x.key = uid('f'); x.name = null; x.label = `${x.label} (salinan)`.slice(0, 100) } seen.add(x.key) }
        errors.delete(`${f.key}-inside`); paint(); $('#fields').querySelector(focus)?.focus()
      },
    })
  }
}

const card = (f, i) => {
  const shown = open.has(f.key), name = esc(f.label || 'Isian tanpa nama'), isTitle = f.key === work.titleField
  const bad = [...errors.keys()].some((k) => k.startsWith(`${f.key}-`))
  const why = f.locked ? 'Isian bawaan tidak bisa dihapus' : isTitle ? 'Pilih judul lain dulu' : 'Hapus'
  return `<li class="block" data-sort data-key="${f.key}">
    <header>
      <button type="button" class="handle" data-drag tabindex="-1" aria-hidden="true" title="Seret untuk memindahkan">${icon('grip')}</button>
      <button type="button" class="open" id="a-open-${f.key}" data-act="open" aria-expanded="${shown}" aria-controls="b-${f.key}"><span><b>${name}</b><span class="small muted">${note(f)}</span>${bad ? '<span class="small err">Perlu diperbaiki</span>' : ''}</span></button>
      <span class="row" style="gap:2px;margin-left:auto">
        <button type="button" class="btn sm" id="a-up-${f.key}" data-act="up" ${i ? '' : 'disabled'} aria-label="Naik, ${name}">${icon('up')}Naik</button>
        <button type="button" class="btn sm" id="a-down-${f.key}" data-act="down" ${i < work.fields.length - 1 ? '' : 'disabled'} aria-label="Turun, ${name}">${icon('down')}Turun</button>
        <button type="button" class="btn sm icon" id="a-copy-${f.key}" data-act="copy" title="Duplikat" aria-label="Duplikat ${name}">${icon('copy')}</button>
        <button type="button" class="btn sm icon quiet-danger" id="a-remove-${f.key}" data-act="remove" title="${why}" aria-label="Hapus ${name}" ${f.locked || isTitle ? 'disabled' : ''}>${icon('trash')}</button>
      </span>
    </header>
    <div class="body" id="b-${f.key}" ${shown ? '' : 'hidden'}>${shown ? settings(f) : ''}</div>
  </li>`
}

function paintFields() {
  $('#fields').innerHTML = work.fields.map(card).join('')
  wireInside()
}

/* ---- Preview ---- */
let pane = 'form'
const tried = {}
const previewDef = () => ({
  label: work.label || 'Tanpa nama', titleField: work.titleField, page: work.pages ? { address: work.address || 'alamat', nested: work.nested } : null,
  fields: work.fields.map((f) => ({ ...f, name: f.key, options: (f.options || []).filter(Boolean), showIf: f.showIf, ...(f.fields ? { fields: f.fields.map((x) => ({ ...x, name: x.key, label: x.label || 'Isian tanpa nama' })) } : {}) })),
})
const inside = (f) => Object.fromEntries(f.fields.map((x) => [x.key, placeholder(x)]))
const placeholder = (f) => ({
  link: 'https://contoh.id', email: 'halo@contoh.id', file: { name: 'brosur.pdf', size: 245760 },
  gallery: db.S.media.slice(0, 3).map((m) => m.id), relations: db.entries(f.target).slice(0, 2).map((e) => e.id),
  group: f.type === 'group' ? inside(f) : {}, repeater: f.type === 'repeater' ? [inside(f), inside(f)] : [],
  text: `Contoh ${f.label.toLowerCase()}`, textarea: `Contoh ${f.label.toLowerCase()} yang agak panjang, dua atau tiga kalimat.`,
  markdown: '<p>Contoh <strong>tulisan berformat</strong>.</p><ul><li>Butir pertama</li><li>Butir kedua</li></ul>', integer: 85000, boolean: true, date: '2027-01-17',
  select: f.options?.find(Boolean) || '', image: db.S.media[0]?.id || '', relation: db.entries(f.target)[0]?.id || '',
})[f.type]
function sample(entry) {
  const data = {}
  for (const f of work.fields) {
    const old = savedField(f)
    const value = entry && old ? convert(old.type, f.type, entry.draft[f.name], f.options) : undefined
    // A copy: the preview's form may be typed in, which must not reach the entry.
    data[f.key] = entry ? structuredClone(value ?? '') : placeholder(f)
    if (Object.hasOwn(tried, f.key)) data[f.key] = tried[f.key]
  }
  if (!entry && !filled(tried[work.titleField])) data[work.titleField] = `Contoh ${work.one.toLowerCase() || 'isi'}`
  return data
}
/** Records for the list preview: the entries there are, or two made-up ones. */
function records() {
  const live = entries().filter((e) => e.live)
  const list = live.length ? live.map((e) => ({ path: '', data: sample(e) })) : [1, 2].map((n) => ({ path: '', data: { ...sample(), [work.titleField]: `Contoh ${work.one.toLowerCase() || 'isi'} ${n}` } }))
  return { list, made: !live.length }
}
function paintPreview() {
  const host = $('#preview'), def = previewDef()
  const about = $('#pane-about')
  host.className = ''; host.removeAttribute('style'); delete host.dataset.wired; host.onclick = host.oninput = host.onchange = null
  document.querySelectorAll('[data-pane]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pane === pane)))
  if (pane === 'form') {
    about.textContent = 'Beginilah formulirnya saat mengisi. Boleh dicoba; yang diketik di sini tidak disimpan.'
    host.className = 'card stack'
    const data = {}
    for (const f of work.fields) data[f.key] = Object.hasOwn(tried, f.key) ? tried[f.key] : nested(f) || f.type === 'gallery' || f.type === 'relations' ? undefined : f.def ? (f.type === 'boolean' ? f.def === 'true' : f.def) : ''
    renderForm(host, def, data, { prefix: 'p', onChange: () => Object.assign(tried, data) })
    return
  }
  if (!work.pages) {
    about.textContent = ''
    host.className = 'empty'
    host.innerHTML = '<strong>Jenis ini tidak punya halaman</strong><span>Nyalakan “Punya halaman di situs” untuk melihat tampilannya.</span>'
    return
  }
  const { list, made } = records()
  const first = entries()[0]
  about.textContent = pane === 'list' ? (made ? 'Contoh isi, belum ada di situs.' : 'Yang sudah terbit.') : first ? `Memakai isi “${db.title(first)}”.` : 'Contoh isi, belum ada di situs.'
  const content = pane === 'list' ? Site.standard.list(def, list) : Site.standard.detail(def, sample(first))
  Site.render(host, { content, framed: true })
}

/* ---- Painting and keeping the focus ---- */
let timer
const soon = () => { clearTimeout(timer); timer = setTimeout(paintPreview, 200) }
function paintState() {
  $('#h').textContent = isNew ? `Buat jenis konten${work.label ? `: ${work.label}` : ''}` : work.label || saved.label
  $('#badge').innerHTML = builtin ? '<span class="badge">Bawaan</span>' : ''
  $('#save').textContent = isNew ? 'Buat jenis konten' : 'Simpan'
  $('#save').disabled = !isNew && !dirty()
  $('#cancel').disabled = !dirty()
  $('#entries').hidden = isNew
  $('#entries').href = `owner-content.html?type=${id}`
  $('#state').textContent = dirty() && !isNew ? 'Belum disimpan. Belum ada yang berubah.' : isNew ? 'Belum dibuat.' : ''
}
function paint(focus) {
  const active = focus || document.activeElement?.id
  paintBasics(); paintFields(); paintState(); paintDanger(); paintPreview()
  if (active) { const el = document.getElementById(active); if (el && !el.disabled) el.focus(); else if (active.startsWith('a-')) document.getElementById(`a-open-${active.split('-').at(-1)}`)?.focus() }
}
function paintDanger() {
  $('#danger').hidden = isNew
  $('#danger').innerHTML = isNew ? '' : builtin
    ? '<h2 style="margin:0">Hapus jenis konten</h2><p class="muted small">Jenis bawaan tidak bisa dihapus: daftar artikel, halaman, dan kategori di situs bergantung padanya.</p>'
    : `<h2 style="margin:0">Hapus jenis konten</h2><p class="muted small">Hanya bisa kalau sudah tidak ada isinya dan tidak dipakai di mana pun.</p><div class="row"><button type="button" class="btn outline quiet-danger" id="delete">${icon('trash')}Hapus jenis konten…</button></div>`
}
const clearError = (key, el) => { if (errors.delete(key)) { $(`#err-${key}`)?.remove(); el?.removeAttribute('aria-invalid'); if (!errors.size) $('#summary').hidden = true } }

/* ---- Events ---- */
$('#basics').addEventListener('input', (e) => {
  const el = e.target
  if (el.id === 't-label') {
    work.label = el.value; clearError('label', el)
    if (!touched.one) { work.one = el.value.toLowerCase(); $('#t-one').value = work.one }
    if (!touched.address) { work.address = slugify(el.value); $('#t-address').value = work.address }
  } else if (el.id === 't-one') { work.one = el.value; touched.one = true; clearError('one', el) }
  else if (el.id === 't-address') { el.value = el.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'); work.address = el.value; touched.address = true; clearError('address', el) }
  else return
  $('#one-hint').textContent = `Tombolnya berbunyi “Tambah ${work.one.toLowerCase() || '…'}”.`
  $('#address-hint').innerHTML = addressHint()
  paintState(); soon()
})
$('#basics').addEventListener('change', (e) => {
  if (e.target.id === 't-pages') {
    work.pages = e.target.checked
    if (work.pages) { const t = work.fields.find((f) => f.key === work.titleField); t.public = true; if (!work.address) work.address = slugify(work.label) }
    paint()
  } else if (e.target.id === 't-nested') { work.nested = e.target.checked; paintState(); soon() }
})

/** Keeps the selects that list a field's options in step while they are typed, without redrawing the form. */
function refreshChoices(f) {
  const initial = document.getElementById(`f-${f.key}-def`)
  if (initial) initial.innerHTML = `<option value="">Tidak ada</option>${f.options.map((o) => `<option ${o === f.def ? 'selected' : ''}>${esc(o)}</option>`).join('')}`
  for (const other of work.fields) {
    if (other.showIf?.field !== f.key) continue
    if (!f.options.includes(other.showIf.value)) other.showIf.value = f.options[0] ?? ''
    const select = document.getElementById(`f-${other.key}-ifvalue`)
    if (select) select.innerHTML = f.options.map((o) => `<option value="${esc(o)}" ${o === other.showIf.value ? 'selected' : ''}>${esc(o)}</option>`).join('')
  }
}
const fieldOf = (el) => work.fields.find((f) => f.key === el.closest('[data-key]').dataset.key)
/** A setting of a field inside a group or a row. */
function insideChange(e) {
  const el = e.target, f = fieldOf(el), x = f.fields[+el.dataset.inside], prop = el.dataset.sub
  if (e.type === 'input' && (el.tagName === 'SELECT' || el.type === 'checkbox')) return
  if (e.type === 'change' && !(el.tagName === 'SELECT' || el.type === 'checkbox')) return
  if (prop === 'options') x.options = el.value.split('\n').map((o) => o.trim()).filter(Boolean)
  else if (prop === 'required' || prop === 'public') x[prop] = el.checked
  else x[prop] = el.value
  if (prop === 'type' && x.type === 'select' && !x.options?.length) x.options = []
  errors.delete(`${f.key}-inside`); delete tried[f.key]
  if (e.type === 'change') paint(); else { paintState(); soon() }
}
$('#fields').addEventListener('input', (e) => {
  if (e.target.dataset.inside !== undefined) return insideChange(e)
  const el = e.target, prop = el.dataset.prop
  if (!prop || el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT') return
  const f = fieldOf(el)
  if (prop === 'options') { f.options = el.value.split('\n').map((o) => o.trim()).filter(Boolean); clearError(`${f.key}-options`, el); refreshChoices(f) }
  else f[prop] = el.value
  if (prop === 'label') { clearError(`${f.key}-label`, el); el.closest('[data-key]').querySelector('.open b').textContent = f.label || 'Isian tanpa nama' }
  if (['maxLength', 'min', 'max', 'def'].includes(prop)) clearError(`${f.key}-limits`, el)
  paintState(); soon()
})
$('#fields').addEventListener('change', (e) => {
  if (e.target.dataset.inside !== undefined) return insideChange(e)
  const el = e.target, prop = el.dataset.prop
  if (!prop) return
  const f = fieldOf(el)
  if (prop === 'type') {
    const old = savedField(f)
    f.type = el.value
    delete tried[f.key]
    f.def = ''; delete f.maxLength; delete f.min; delete f.max
    if (nested(f)) f.fields ||= [{ ...blankInside(), label: 'Nama' }]
    if (f.type === 'relations') { f.target ||= ''; f.onDelete ||= 'restrict' }
    if (f.type === 'select' && !f.options?.length) {
      // Saved values become the first options, so nothing is lost.
      f.options = old ? [...new Set(entries().map((x) => String(x.draft[f.name] ?? '')).filter(Boolean))] : []
    }
    for (const other of work.fields) if (other.showIf?.field === f.key && !['select', 'boolean'].includes(f.type)) delete other.showIf
  } else if (prop === 'required') { f.required = el.checked; if (f.required && f.onDelete === 'clear') f.onDelete = 'restrict' }
  else if (prop === 'public') f.public = el.checked
  else if (prop === 'title') { work.titleField = f.key; f.required = true; if (work.pages) f.public = true; delete f.showIf }
  else if (prop === 'if') f.showIf = el.checked ? { field: conditionSources(f)[0].key, value: conditionValues(conditionSources(f)[0])[0]?.[0] ?? '' } : undefined
  else if (prop === 'iffield') { const source = work.fields.find((x) => x.key === el.value); f.showIf = { field: el.value, value: conditionValues(source)[0]?.[0] ?? '' } }
  else if (prop === 'ifvalue') { f.showIf.value = el.value; clearError(`${f.key}-if`, el) }
  else if (prop === 'onDelete') f.onDelete = el.value
  else if (prop === 'target') { f.target = el.value; f.onDelete ||= 'restrict'; clearError(`${f.key}-target`, el) }
  else if (prop === 'def' && el.tagName === 'SELECT') f.def = el.value
  else return
  paint()
})
$('#fields').addEventListener('toggle', (e) => {
  if (!e.target.matches('details.limits')) return
  const key = `${fieldOf(e.target).key}-limits`
  e.target.open ? open.add(key) : open.delete(key)
}, true)

const announce = (text) => { $('#live').textContent = text }
$('#fields').addEventListener('click', async (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act
  if (!act) return
  const f = fieldOf(e.target), i = work.fields.indexOf(f)
  if (act === 'open') { open.has(f.key) ? open.delete(f.key) : open.add(f.key); paint() }
  else if (act === 'up' || act === 'down') { moveIn(work.fields, i, i + (act === 'up' ? -1 : 1)); paint(); announce(`${f.label} dipindah ke urutan ${work.fields.indexOf(f) + 1}.`) }
  else if (act === 'copy') {
    if (work.fields.length >= 50) return toast('Satu jenis konten paling banyak 50 isian.', 'error')
    const copy = { ...structuredClone(f), key: uid('f'), name: null, label: `${f.label} (salinan)`.slice(0, 100), locked: false }
    work.fields.splice(i + 1, 0, copy); open.add(copy.key); paint(`f-${copy.key}-label`)
  } else if (act === 'remove') {
    const used = f.name ? entries().filter((x) => filled(x.draft[f.name]) || filled(x.live?.[f.name])).length : 0
    const dependents = work.fields.filter((x) => x.showIf?.field === f.key)
    if ((used || dependents.length) && !(await confirmDialog({
      title: `Hapus isian “${f.label}”?`, ok: 'Hapus', danger: true,
      body: `${used ? `<p>${used} ${esc((saved.one || '').toLowerCase())} sudah mengisinya. Isinya baru hilang setelah Anda menekan <strong>Simpan</strong>.</p>` : ''}${dependents.length ? `<p>${dependents.map((x) => `“${esc(x.label)}”`).join(', ')} tampil bergantung pada isian ini, jadi akan selalu tampil.</p>` : ''}`,
    }))) return
    for (const x of dependents) delete x.showIf
    work.fields.splice(i, 1); delete tried[f.key]
    paint(); announce(`${f.label} dihapus.`)
    ;(document.getElementById(`a-open-${work.fields[Math.min(i, work.fields.length - 1)].key}`)).focus()
  }
})
sortable($('#fields'), (from, to) => { moveIn(work.fields, from, to); paint() })

$('#add').addEventListener('click', async () => {
  if (work.fields.length >= 50) return toast('Satu jenis konten paling banyak 50 isian.', 'error')
  const kind = await dialog({
    title: 'Tambah isian', wide: true, actions: [{ value: '', label: 'Batal' }],
    body: `<div class="kinds">${Object.entries(KINDS).map(([key, k]) => `<button type="button" data-value="${key}">${k.pic}<strong>${k.label}</strong><span class="small muted">${k.about}</span><span class="small">Contoh: ${k.example}</span></button>`).join('')}</div><p class="proto">Prototipe: “Berkas” masih usulan. Saran saya menyusul sesudah blok (lihat SPEC §7.4).</p>`,
  })
  if (!kind) return
  const added = { ...field(null, kind, ''), key: uid('f'), public: work.pages, ...(kind === 'select' ? { options: [] } : {}), ...(kind === 'relation' || kind === 'relations' ? { target: '', onDelete: 'restrict' } : {}),
    ...(kind === 'group' || kind === 'repeater' ? { fields: [{ ...blankInside(), label: 'Nama', required: kind === 'repeater' }] } : {}), ...(kind === 'repeater' ? { noun: '' } : {}) }
  work.fields.push(added); open.add(added.key); paint(`f-${added.key}-label`)
})

document.querySelectorAll('[data-pane]').forEach((b) => b.addEventListener('click', () => { pane = b.dataset.pane; paintPreview() }))
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
  $('#composer').classList.toggle('show-preview', b.dataset.view === 'preview')
  document.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)))
  if (b.dataset.view === 'preview') paintPreview()
}))

/* ---- Checking and saving ---- */
const whole = (v) => /^-?\d{1,12}$/.test(String(v).trim())
function validate() {
  errors.clear()
  const name = work.label.trim()
  if (!builtin) {
    if (!name) errors.set('label', 'Beri nama jenis konten, misalnya Produk.')
    else if (Object.entries(TYPES).some(([t, d]) => t !== id && d.label.toLowerCase() === name.toLowerCase())) errors.set('label', `Sudah ada jenis konten bernama “${name}”.`)
    if (!work.one.trim()) errors.set('one', 'Isi sebutannya, misalnya produk.')
    const problem = work.pages && addressProblem(work.address, id)
    if (problem) errors.set('address', problem)
  }
  const seen = new Set()
  for (const f of work.fields) {
    const label = f.label.trim().toLowerCase()
    if (!label) errors.set(`${f.key}-label`, 'Beri nama isian ini.')
    else if (seen.has(label)) errors.set(`${f.key}-label`, `Sudah ada isian bernama “${f.label.trim()}”.`)
    seen.add(label)
    if (f.type === 'select') {
      const options = f.options || []
      if (!options.length) errors.set(`${f.key}-options`, 'Tulis minimal satu pilihan.')
      else if (new Set(options).size !== options.length) errors.set(`${f.key}-options`, 'Ada pilihan yang ditulis dua kali.')
      else if (options.length > 100 || options.some((o) => o.length > 200)) errors.set(`${f.key}-options`, 'Paling banyak 100 pilihan, masing-masing 200 huruf.')
    }
    if ((f.type === 'relation' || f.type === 'relations') && !f.target) errors.set(`${f.key}-target`, 'Pilih dari jenis konten mana.')
    if (nested(f)) {
      const names = f.fields.map((x) => x.label.trim().toLowerCase())
      if (names.some((n) => !n)) errors.set(`${f.key}-inside`, 'Beri nama tiap isian di dalamnya.')
      else if (new Set(names).size !== names.length) errors.set(`${f.key}-inside`, 'Ada dua isian di dalamnya dengan nama yang sama.')
      else if (f.fields.some((x) => x.type === 'select' && !x.options?.length)) errors.set(`${f.key}-inside`, 'Tulis minimal satu pilihan.')
    }
    if (f.showIf && f.showIf.value === '') errors.set(`${f.key}-if`, 'Pilih jawaban yang memunculkan isian ini.')
    if (f.showIf && !conditionSources(f).some((x) => x.key === f.showIf.field)) errors.set(`${f.key}-if`, 'Isian syaratnya harus berada di atas isian ini.')
    const most = MAX[f.type]?.[1]
    if (filled(f.maxLength) && (!whole(f.maxLength) || +f.maxLength < 1 || +f.maxLength > most)) errors.set(`${f.key}-limits`, `Paling banyak huruf harus angka 1 sampai ${most.toLocaleString('id-ID')}.`)
    if (f.type === 'integer') {
      if ([f.min, f.max, f.def].some((v) => filled(v) && !whole(v))) errors.set(`${f.key}-limits`, 'Tulis angka bulat.')
      else if (filled(f.min) && filled(f.max) && +f.min > +f.max) errors.set(`${f.key}-limits`, 'Angka paling kecil lebih besar dari yang paling besar.')
      else if (filled(f.def) && ((filled(f.min) && +f.def < +f.min) || (filled(f.max) && +f.def > +f.max))) errors.set(`${f.key}-limits`, 'Isi awal di luar batas.')
    }
    if (f.type === 'select' && f.def && !f.options?.includes(f.def)) f.def = ''
  }
  for (const key of errors.keys()) if (key.includes('-')) { open.add(key.slice(0, key.indexOf('-'))); if (key.endsWith('-limits')) open.add(key) }
  paint()
  const box = $('#summary')
  box.hidden = !errors.size
  if (!errors.size) return true
  box.innerHTML = `${icon('alert')}<div><strong>Belum bisa disimpan. Periksa ${errors.size} isian yang ditandai.</strong><ul>${[...errors.values()].map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`
  const first = document.querySelector('#composer [aria-invalid="true"]')
  if (first) first.focus(); else box.focus()
  return false
}

const freeName = (label, taken) => {
  let root = slugify(label).replaceAll('-', '_').slice(0, 30) || 'isian'
  if (!/^[a-z]/.test(root)) root = `isian_${root}`
  let name = root
  for (let n = 2; taken.has(name) || ['id', 'slug', 'parent', 'status', 'revision', 'created_at', 'updated_at', 'published_at', 'alamat', 'deskripsi', 'noindex', 'bagikan', 'cover', 'blocks'].includes(name); n++) name = `${root}_${n}`
  return name
}
/** The draft as a stored type: new fields get their names, which then stay. */
function asType() {
  const taken = new Set(isNew ? [] : [...saved.fields.map((f) => f.name), ...work.fields.map((f) => f.name)].filter(Boolean))
  const names = new Map()
  for (const f of work.fields) { const name = f.name || freeName(f.label, taken); taken.add(name); names.set(f.key, name) }
  const fields = work.fields.map(({ key, ...f }) => {
    const out = { ...f, name: names.get(key), label: f.label.trim() }
    if (nested(out)) {
      const used = new Set(out.fields.map((x) => x.name).filter(Boolean))
      for (const x of savedField({ name: f.name })?.fields || []) used.add(x.name)
      out.fields = out.fields.map(({ key: _, ...x }) => { const name = x.name || freeName(x.label, used); used.add(name); return { ...x, name, label: x.label.trim() } })
    } else delete out.fields
    if (out.showIf) out.showIf = { field: names.get(out.showIf.field), value: out.showIf.value }
    else delete out.showIf
    for (const k of ['maxLength', 'min', 'max']) { if (filled(out[k])) out[k] = +out[k]; else delete out[k] }
    return out
  })
  return {
    label: work.label.trim(), one: work.one.trim(), icon: work.icon, titleField: names.get(work.titleField),
    page: work.pages ? { address: work.address, nested: work.nested } : null, rev: saved.rev, fields,
  }
}

const line = (x) => typeof x === 'string' ? `<li>${esc(x)}</li>`
  : `<li>${esc(x.text)}<table>${x.rows.slice(0, 5).map(([name, from, to, which]) => `<tr><td>${esc(name)}${which ? `<br><span class="muted">${which}</span>` : ''}</td><td>${esc(from)}</td><td>menjadi ${esc(to)}</td></tr>`).join('')}</table>${x.rows.length > 5 ? `<span class="small muted">dan ${x.rows.length - 5} lagi.</span>` : ''}</li>`
const list = (lines) => `<ul class="changes">${lines.map(line).join('')}</ul>`

/** The summary before saving an existing type, with the questions. Resolves with the answers, or null. */
async function review(after) {
  const result = compare(id, saved, after)
  const tooMany = (many ? 250 : result.entries) > 200 && result.rewrites
  const blocked = [...result.blocked, ...(tooMany ? [`Perubahan ini mengubah isi yang sudah ada, dan sekali simpan hanya bisa untuk 200 isi. Jenis ini punya ${many ? 250 : result.entries}. Batalkan penghapusan atau perubahan jenisnya; nama, petunjuk, dan isian baru tetap bisa disimpan.`] : [])]
  if (blocked.length) {
    await dialog({ title: 'Belum bisa disimpan', actions: [{ value: '', label: 'Kembali', kind: 'primary' }], body: `<ul class="changes">${blocked.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` })
    return null
  }
  let answers = null
  const count = result.entries
  const effect = !count ? 'Belum ada isi, jadi tidak ada yang perlu disesuaikan.'
    : result.rewrites ? `${count} ${after.one.toLowerCase()} yang sudah ada ikut disesuaikan. Yang terbit tetap terbit.`
    : `${count} ${after.one.toLowerCase()} yang sudah ada tetap seperti sekarang.`
  const pages = saved.page && after.page ? ' Halaman di situs ikut menyesuaikan dalam satu menit.' : ''
  await dialog({
    title: 'Sebelum disimpan', wide: true,
    body: `${list(result.lines)}<p><strong>${esc(effect)}</strong>${pages}</p>
      ${result.questions.length ? `<div class="stack"><h3>Yang perlu Anda tentukan (${result.questions.length})</h3>${result.questions.map((q, i) => `<div class="card stack tight" data-q="${i}">
        <div><strong>${esc(db.title(q.entry))}${q.where ? `, ${esc(q.where)}` : ''}</strong>${q.note ? ` <span class="small muted">(${q.note})</span>` : ''}<br><span class="small muted">“${esc(q.field.label)}” sekarang: ${esc(q.raw)}. Itu ${esc(q.problem)}.</span></div>
        <div data-answer></div>
        ${q.field.required ? '' : '<label class="opt"><input type="checkbox" data-blank><span>Kosongkan saja</span></label>'}</div>`).join('')}</div>` : ''}
      <div class="row end"><button type="button" class="btn outline" data-value="">Batal</button><button type="button" class="btn primary" data-go>Simpan perubahan</button></div>`,
    setup(el, done) {
      const forms = result.questions.map((q, i) => {
        const data = {}
        const single = { ...q.field, name: 'v', label: `${q.field.label} untuk ${db.title(q.entry)}${q.where ? `, ${q.where}` : ''}`, help: '', showIf: undefined }
        const box = $(`[data-q="${i}"]`, el)
        const form = renderForm($('[data-answer]', box), { fields: [single] }, data, { prefix: `q${i}` })
        return { q, data, box, form }
      })
      $('[data-go]', el).addEventListener('click', () => {
        let bad = null
        for (const { box, form, data, q } of forms) {
          const blank = $('[data-blank]', box)?.checked
          if (blank) { data.v = ''; continue }
          const wrong = form.validate()
          if (!wrong && !filled(data.v)) { $('[data-answer] .field', box).insertAdjacentHTML('beforeend', `<span class="err">Isi nilainya${q.field.required ? '' : ', atau centang “Kosongkan saja”'}.</span>`) }
          if (wrong || !filled(data.v)) bad ||= box
        }
        if (bad) { bad.scrollIntoView({ block: 'center' }); bad.querySelector('[data-name]')?.focus(); return }
        answers = forms.map(({ q, data }) => ({ entry: q.entry.id, which: q.which, field: q.field.name, parent: q.parent, row: q.row, value: data.v }))
        done('')
      })
    },
  })
  return answers && { answers }
}

async function conflict(current) {
  const theirs = compare(id, saved, current).lines
  const mine = compare(id, saved, asType()).lines
  const choice = await dialog({
    title: `${OTHER} baru saja mengubah jenis ini`, actions: [{ value: '', label: 'Kembali ke punya saya' }, { value: 'load', label: 'Muat yang terbaru', kind: 'primary' }],
    body: `<p>Supaya perubahannya tidak tertimpa, punya Anda belum disimpan.</p><h3>Perubahan ${esc(OTHER)}</h3>${list(theirs)}<h3>Perubahan Anda</h3>${mine.length ? list(mine) : '<p class="muted">Tidak ada.</p>'}<p class="muted small">“Muat yang terbaru” membuang perubahan Anda. Catat dulu yang ingin diulang.</p>`,
  })
  if (choice === 'load') { load(structuredClone(current)); errors.clear(); $('#summary').hidden = true; paint('save'); toast('Sudah memakai perubahan terbaru.') }
}

const store = (type) => { (builtin ? db.S.builtin : db.S.types)[id] = type }

async function save() {
  if (!validate()) return
  if (!isNew) {
    db.reload()
    const current = typeOf(id)
    if (!current) { await dialog({ title: 'Jenis konten sudah dihapus', actions: [{ value: '', label: 'Tutup', kind: 'primary' }], body: '<p>Orang lain menghapusnya. Perubahan Anda tidak bisa disimpan.</p>' }); return }
    if (current.rev !== saved.rev) return conflict(current)
  }
  const after = asType()
  const newPages = after.page && (isNew || !saved.page)
  if (isNew) {
    const ok = await confirmDialog({
      title: `Buat jenis konten “${after.label}”?`, ok: 'Buat',
      body: list([`Menu “${after.label}” muncul di samping, dengan tombol “Tambah ${after.one.toLowerCase()}”.`, `Formulirnya berisi: ${after.fields.map((f) => f.label).join(', ')}.`,
        after.page ? `Situs mendapat halaman daftar di ${address(after.page.address)} dan satu halaman untuk tiap ${after.one.toLowerCase()} yang terbit.` : 'Tidak ada halaman baru di situs.']),
    })
    if (!ok) return
    let next = slugify(after.label).slice(0, 35) || 'jenis'
    if (!/^[a-z]/.test(next)) next = `jenis-${next}`
    for (let n = 2, root = next; typeOf(next); n++) next = `${root}-${n}`
    id = next
  } else {
    if (JSON.stringify(after) === JSON.stringify({ ...asStored(), rev: saved.rev })) return toast('Tidak ada perubahan.')
    const result = await review(after)
    if (!result) return
    db.reload()
    if (typeOf(id)?.rev !== saved.rev) return conflict(typeOf(id))
    rewrite(id, saved, after, result.answers)
    after.rev += 1
    // Addresses in menus and the home page follow the type; a list page that is gone leaves them.
    if (saved.page && !after.page) {
      const drop = (items) => items.filter((x) => !(x.target.kind === 'list' && x.target.type === id)).map((x) => ({ ...x, children: drop(x.children || []) }))
      db.S.menus.header = drop(db.S.menus.header); db.S.menus.footer = drop(db.S.menus.footer)
      if (db.S.home.kind === 'list' && db.S.home.type === id) db.S.home = { kind: 'list', type: 'artikel' }
    }
  }
  store(after)
  syncTypes()
  if (!db.save()) return
  const created = isNew
  isNew = false
  history.replaceState(null, '', `owner-type.html?id=${id}`)
  load(structuredClone(after))
  document.querySelector('.top .crumbs span:last-child').textContent = after.label
  for (const key of Object.keys(tried)) delete tried[key]
  open.clear(); errors.clear(); paintSidebar(); paint()
  if (created || newPages) done(created)
  else toast('Perubahan disimpan.')
}
/** The saved type put through the editor and back, to tell whether anything differs. */
function asStored() {
  const keep = work
  work = edit(saved)
  const out = asType()
  work = keep
  return out
}

/* ---- After making a type, or giving one its pages ---- */
function done(created) {
  const box = $('#done'), type = saved
  const inMenu = () => db.S.menus.header.some((x) => x.target.kind === 'list' && x.target.type === id)
  box.innerHTML = `<div class="card stack" role="status">
      <h2 id="done-h" tabindex="-1" style="margin:0">${created ? `“${esc(type.label)}” sudah dibuat` : `Halaman ${esc(type.label.toLowerCase())} sudah disiapkan`}</h2>
      <p>${type.page ? `Halaman daftarnya ada di <strong>${address(type.page.address)}</strong>. Pengunjung belum melihat tautan ke sana.` : 'Isinya sudah bisa dicatat. Jenis ini tidak punya halaman, jadi belum tampil di situs.'}</p>
      <div class="row">
        <a class="btn primary" href="owner-content.html?type=${id}&tambah=1">Tambah ${esc(type.one.toLowerCase())} pertama</a>
        ${type.page ? '<button type="button" class="btn outline" id="to-menu"></button>' : ''}
        <button type="button" class="btn" id="back-edit">Atur isiannya lagi</button>
      </div></div>
    ${type.page ? '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:20px;align-items:start"><div class="stack tight"><span class="label">Halaman daftar (contoh)</span><div id="done-list"></div></div><div class="stack tight"><span class="label">Halaman satu isi (contoh)</span><div id="done-detail"></div></div></div>' : ''}`
  box.hidden = false
  $('#editor').hidden = true
  if (type.page) {
    const def = previewDef()
    Site.render($('#done-list'), { content: Site.standard.list(def, records().list), framed: true })
    Site.render($('#done-detail'), { content: Site.standard.detail(def, sample(entries()[0])), framed: true })
    const button = $('#to-menu')
    const label = () => { button.disabled = inMenu(); button.textContent = inMenu() ? '✓ Ada di menu atas' : `Tambahkan “${type.label}” ke menu atas` }
    label()
    button.addEventListener('click', () => {
      db.S.menus.header.push({ id: uid('n'), label: type.label, target: { kind: 'list', type: id }, children: [] })
      if (!db.save()) return
      label(); toast('Ditambahkan ke menu atas. Urutannya bisa diubah di layar Menu.')
      Site.render($('#done-list'), { content: Site.standard.list(def, records().list), framed: true })
      $('#done-h').focus()
    })
  }
  $('#back-edit').addEventListener('click', () => { box.hidden = true; $('#editor').hidden = false; paint(); $('#h-fields').scrollIntoView() })
  scrollTo(0, 0); $('#done-h').focus()
}

$('#save').addEventListener('click', save)
$('#cancel').addEventListener('click', () => {
  load(isNew ? fresh() : structuredClone(saved)); errors.clear(); open.clear(); $('#summary').hidden = true
  for (const key of Object.keys(tried)) delete tried[key]
  paint(); toast('Perubahan dibatalkan.')
})
let leaving = false
addEventListener('beforeunload', (e) => { if (!leaving && dirty()) e.preventDefault() })

$('#danger').addEventListener('click', async (e) => {
  if (!e.target.closest('#delete')) return
  db.reload(); syncTypes()
  const type = typeOf(id), reasons = uses(id)
  if (reasons.length) {
    await dialog({
      title: `“${type.label}” belum bisa dihapus`, actions: [{ value: '', label: 'Mengerti', kind: 'primary' }],
      body: `<p>Masih dipakai:</p><ul class="changes">${reasons.map((r) => `<li>${esc(r.text)} <a href="${r.href}">${esc(r.link)}</a></li>`).join('')}</ul>`,
    })
    return
  }
  const ok = await confirmDialog({
    title: `Hapus jenis konten “${type.label}”?`, ok: 'Hapus', danger: true,
    body: `<p>Yang ikut hilang:</p>${list([`Menu “${type.label}” di samping dan formulirnya (${type.fields.length} isian).`,
      ...(type.page ? [`Halaman daftar ${address(type.page.address)} dan tampilan halaman tiap ${type.one.toLowerCase()}.`] : [])])}<p>Gambar di Media tidak ikut terhapus. Tindakan ini tidak bisa dibatalkan.</p>`,
  })
  if (!ok) return
  delete db.S.types[id]
  syncTypes()
  if (!db.save()) return
  leaving = true
  location.href = `owner-types.html?dihapus=${encodeURIComponent(type.label)}`
})

/* ---- Prototype helpers ---- */
$('#sim-other').addEventListener('click', () => {
  if (isNew) return toast('Simpan dulu, lalu coba lagi.', 'error')
  db.reload()
  const type = typeOf(id)
  const taken = new Set(type.fields.map((f) => f.name))
  type.fields.push({ ...field(freeName('Catatan Raka', taken), 'textarea', `Catatan ${type.rev}`), public: false })
  type.rev += 1
  db.save()
  toast(`${OTHER} menambah satu isian. Sekarang coba ubah sesuatu lalu Simpan.`)
})
$('#sim-many').addEventListener('change', (e) => { many = e.target.checked })
$('#proto-note').textContent = builtin ? 'Di prototipe ini editor artikel, halaman, dan kategori belum menampilkan isian tambahan.' : ''

paint()
})()
