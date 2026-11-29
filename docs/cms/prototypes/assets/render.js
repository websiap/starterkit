// The template contract and renderer (SPEC §3), as the Worker would run them: a fixed node catalog, typed bindings
// to public fields, bounded lists, escaped text, checked URL schemes, and Markdown without raw HTML.
// The renderer only receives the public projection built by `publicData`; private fields never reach it.
(() => {
const C = window.CMS
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const GAP = { sm: 'gap-2', md: 'gap-4', lg: 'gap-8' }
const WIDTH = { sm: 'max-w-2xl', md: 'max-w-3xl', lg: 'max-w-5xl' }
const COLS = { 1: 'grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'grid-cols-2 lg:grid-cols-4' }
const SPAN = { 1: '', 2: 'sm:col-span-2', 3: 'sm:col-span-3' }
const RATIO = { '1:1': 'aspect-square', '4:3': 'aspect-[4/3]', '16:9': 'aspect-video' }
const TONE = { default: '', muted: 'text-stone-500', accent: 'text-amber-700 font-medium uppercase tracking-wide text-xs' }
const SIZE = { sm: 'text-sm', md: '', lg: 'text-xl font-semibold' }
const enumOf = (o) => Object.keys(o)

// Node catalog: allowed props (with allowed values), bindings (with the field kinds they accept), and children.
const TEXTY = ['text', 'textarea', 'integer', 'select', 'date', 'relation']
const CATALOG = {
  section: { props: { width: enumOf(WIDTH) }, children: true },
  stack: { props: { gap: enumOf(GAP), span: ['1', '2', '3'] }, children: true },
  grid: { props: { columns: ['1', '2', '3', '4'], gap: enumOf(GAP) }, children: true },
  heading: { props: { level: ['1', '2', '3'], text: 'string' }, bind: { text: TEXTY } },
  text: { props: { tone: enumOf(TONE), size: enumOf(SIZE), text: 'string', format: ['date'] }, bind: { text: TEXTY } },
  image: { props: { ratio: enumOf(RATIO), rounded: 'boolean' }, bind: { image: ['image'] } },
  link: { props: { tone: ['default', 'accent'], text: 'string', href: 'url' }, bind: { href: ['url', 'relation'], text: TEXTY }, children: true },
  markdown: { props: {}, bind: { source: ['markdown', 'textarea', 'text'] } },
  list: { props: { limit: 'limit', columns: ['1', '2', '3', '4'], gap: enumOf(GAP) }, bind: { items: ['list'] }, children: true, scope: 'item' },
  badge: { props: { text: 'string', tone: ['success', 'muted'] }, bind: { show: ['boolean'] } },
  button: { props: { text: 'string', href: 'url' } },
  breadcrumb: { props: {}, bind: { items: ['list'] } },
}
const safeUrl = (u) => typeof u === 'string' && (/^(https?:|mailto:|tel:)/i.test(u) || (/^\/(?!\/)/.test(u) && !/[\s\\]/.test(u)))

/** Kinds of the paths a template can bind, for one content type and view. */
function bindable(typeId, view) {
  const d = C.def(typeId), out = {}
  const add = (prefix) => { for (const f of d.fields) if (f.public) out[`${prefix}.${f.name}`] = f.type; out[`${prefix}.url`] = 'url' }
  if (view === 'detail') { add('entry'); if (d.hierarchical) { out['entry.ancestors'] = 'list'; out['entry.children'] = 'list' } }
  else out.items = 'list'
  add('item')
  return out
}
/** Validates a template document. Returns [{ path, msg }] in Indonesian; empty means it can be published. */
function validateTemplate(doc, { typeId, view }) {
  const errs = [], err = (path, msg) => errs.push({ path, msg })
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || !doc.type) return [{ path: 'layout', msg: 'Layout harus satu node dengan “type”.' }]
  const paths = bindable(typeId, view), privateFields = C.def(typeId).fields.filter((f) => !f.public).map((f) => f.name)
  let count = 0
  const walk = (n, p, depth, inList) => {
    if (++count > C.LIMITS.nodes) { if (count === C.LIMITS.nodes + 1) err(p, `Template paling banyak ${C.LIMITS.nodes} node.`); return }
    if (depth > C.LIMITS.depth) return err(p, `Kedalaman paling banyak ${C.LIMITS.depth} tingkat.`)
    if (!n || typeof n !== 'object') return err(p, 'Node harus objek.')
    const spec = CATALOG[n.type]
    if (!spec) return err(`${p}.type`, `Node “${n.type}” tidak dikenal. Pilihan: ${Object.keys(CATALOG).join(', ')}.`)
    for (const k of Object.keys(n)) if (!['type', 'props', 'bind', 'children', 'when'].includes(k)) err(`${p}.${k}`, `Kunci “${k}” tidak dikenal. HTML, skrip, dan gaya mentah tidak didukung.`)
    for (const [k, v] of Object.entries(n.props || {})) {
      const rule = spec.props[k]
      if (!rule) { err(`${p}.props.${k}`, `${n.type} tidak menerima prop “${k}”.`); continue }
      if (rule === 'string' && typeof v !== 'string') err(`${p}.props.${k}`, `${k} harus teks.`)
      else if (rule === 'boolean' && typeof v !== 'boolean') err(`${p}.props.${k}`, `${k} harus true atau false.`)
      else if (rule === 'url' && !safeUrl(v)) err(`${p}.props.${k}`, `URL “${v}” ditolak. Pakai https:, mailto:, tel:, atau path yang diawali “/”.`)
      else if (rule === 'limit' && (!Number.isInteger(v) || v < 1 || v > C.LIMITS.listItems)) err(`${p}.props.${k}`, `limit antara 1 dan ${C.LIMITS.listItems}.`)
      else if (Array.isArray(rule) && !rule.includes(String(v))) err(`${p}.props.${k}`, `${k} harus salah satu: ${rule.join(', ')}.`)
    }
    for (const [k, path] of Object.entries(n.bind || {})) {
      const kinds = spec.bind?.[k]
      if (!kinds) { err(`${p}.bind.${k}`, `${n.type} tidak punya binding “${k}”.`); continue }
      if (typeof path !== 'string') { err(`${p}.bind.${k}`, 'Binding harus path teks, misalnya “entry.judul”. Ekspresi tidak didukung.'); continue }
      if (path.startsWith('item.') && !inList) { err(`${p}.bind.${k}`, `“${path}” hanya bisa dipakai di dalam list.`); continue }
      const field = path.split('.')[1]
      if (privateFields.includes(field)) { err(`${p}.bind.${k}`, `Field “${field}” privat. Jadikan public: true di definisi tipe kalau memang boleh tampil.`); continue }
      const kind = paths[path]
      if (!kind) { err(`${p}.bind.${k}`, `“${path}” tidak ada di data ${view === 'list' ? 'daftar' : 'detail'} ${C.def(typeId).label}.`); continue }
      if (!kinds.includes(kind)) err(`${p}.bind.${k}`, `“${path}” bertipe ${C.FIELD_LABEL[kind] || kind}, sedangkan ${n.type}.${k} butuh ${kinds.map((x) => C.FIELD_LABEL[x] || x).join('/')}.`)
    }
    if (n.when !== undefined && (typeof n.when !== 'string' || !paths[n.when])) err(`${p}.when`, `when harus path yang ada, misalnya “entry.foto”.`)
    if (n.type === 'list' && !n.bind?.items) err(`${p}.bind`, 'list butuh binding “items”.')
    if (n.children !== undefined) {
      if (!spec.children) err(`${p}.children`, `${n.type} tidak punya anak.`)
      else if (!Array.isArray(n.children)) err(`${p}.children`, 'children harus daftar.')
      else n.children.forEach((c, i) => walk(c, `${p}.children[${i}]`, depth + 1, inList || spec.scope === 'item'))
    }
  }
  walk(doc, 'layout', 1, false)
  return errs
}

/** URL of a published entry, from the route bindings (detail patterns). */
function entryUrl(e, r, mode) {
  for (const b of C.S.bindings) {
    const t = C.template(b.template); if (!t || t.type !== e.type || t.view !== 'detail') continue
    if (b.pattern.includes('*path')) { const p = C.path(e, r, mode); return p ? b.pattern.replace('*path', p) : null }
    return b.pattern.replace(':slug', r.slug)
  }
  return null
}
/** The public projection: public fields only, media as {url, alt}, relations as {text, url} of a published target. */
function publicData(e, mode = 'published') {
  const r = mode === 'preview' ? C.draft(e) : C.published(e); if (!r) return null
  const d = C.def(e.type), out = { url: entryUrl(e, r, mode === 'preview' ? 'draft' : 'published') }
  for (const f of d.fields) {
    if (!f.public) continue
    const v = r.data[f.name]
    if (f.type === 'image') { const m = C.mediaById(v); out[f.name] = m ? { url: m.url, alt: m.alt } : null }
    else if (f.type === 'relation') { const t = C.entry(v), tp = t && C.published(t); out[f.name] = tp ? { text: C.title(t, tp), url: entryUrl(t, tp, 'published') } : null }
    else out[f.name] = v
  }
  if (d.hierarchical) {
    out.ancestors = C.ancestorsOf(e, r).map((a) => ({ judul: C.title(a, C.published(a) || C.draft(a)), url: entryUrl(a, C.published(a) || C.draft(a), 'published') }))
    out.children = C.entries(e.type).filter((c) => C.published(c)?.parent === e.id && C.path(c)).map((c) => ({ judul: C.title(c, C.published(c)), url: entryUrl(c, C.published(c), 'published') }))
  }
  return out
}
function listData(typeId, limit, mode) {
  return C.entries(typeId).map((e) => publicData(e, mode)).filter((x) => x && x.url)
    .sort((a, b) => String(b.tanggal || '').localeCompare(String(a.tanggal || ''))).slice(0, Math.min(limit, C.LIMITS.listItems))
}

// Markdown without raw HTML: everything is escaped first, then a small, fixed syntax is applied.
function markdown(src) {
  const inline = (s) => esc(s)
    .replace(/\\([*_#`>\[\]])/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|\W)_(.+?)_(?=\W|$)/g, '$1<em>$2</em>')
    .replace(/`(.+?)`/g, '<code class="rounded bg-stone-100 px-1 text-[0.9em]">$1</code>')
    .replace(/\[(.+?)\]\((.+?)\)/g, (m, t, u) => (safeUrl(u.replace(/&amp;/g, '&')) ? `<a class="text-amber-800 underline underline-offset-2" href="${u}" data-nav>${t}</a>` : t))
  const out = []; let list = null
  const flush = () => { if (list) { out.push(`<${list.tag} class="${list.tag === 'ul' ? 'list-disc' : 'list-decimal'} space-y-1 pl-6">${list.items.join('')}</${list.tag}>`); list = null } }
  for (const block of String(src || '').split(/\n{2,}/)) {
    for (const line of block.split('\n')) {
      const ul = line.match(/^\s*[-*]\s+(.*)/), ol = line.match(/^\s*\d+\.\s+(.*)/), h = line.match(/^(#{2,3})\s+(.*)/)
      if (ul || ol) { const tag = ul ? 'ul' : 'ol'; if (list?.tag !== tag) { flush(); list = { tag, items: [] } } list.items.push(`<li>${inline((ul || ol)[1])}</li>`); continue }
      flush()
      if (h) out.push(h[1].length === 2 ? `<h2 class="mt-6 text-xl font-semibold">${inline(h[2])}</h2>` : `<h3 class="mt-4 font-semibold">${inline(h[2])}</h3>`)
      else if (line.trim()) out.push(`<p>${inline(line)}</p>`)
    }
    flush()
  }
  return `<div class="space-y-3 leading-relaxed text-stone-700">${out.join('')}</div>`
}

const get = (ctx, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), ctx)
const present = (v) => !(v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length))
const DATE = (s) => { if (!s) return ''; const [y, m, d] = s.split('-'); return `${+d} ${['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'][+m - 1]} ${y}` }
const textOf = (v) => (v && typeof v === 'object' ? v.text ?? '' : v ?? '')

/** Renders a validated layout with server-supplied data. Unknown nodes render nothing. */
function render(n, ctx) {
  if (!n || !CATALOG[n.type]) return ''
  if (n.when && !present(get(ctx, n.when))) return ''
  const p = n.props || {}, b = n.bind || {}, kids = (c = ctx) => (n.children || []).map((x) => render(x, c)).join('')
  switch (n.type) {
    case 'section': return `<section class="mx-auto w-full ${WIDTH[p.width] || WIDTH.md} space-y-5 px-5 py-10">${kids()}</section>`
    case 'stack': return `<div class="flex flex-col ${GAP[p.gap] || GAP.md} ${SPAN[p.span] || ''}">${kids()}</div>`
    case 'grid': return `<div class="grid grid-cols-1 ${COLS[p.columns] || COLS[2]} ${GAP[p.gap] || GAP.md}">${kids()}</div>`
    case 'heading': { const t = b.text ? textOf(get(ctx, b.text)) : p.text; if (!present(t)) return ''; const lv = +p.level || 2; const cls = { 1: 'text-3xl md:text-4xl font-semibold tracking-tight', 2: 'text-xl font-semibold', 3: 'font-semibold' }[lv]; return `<h${lv} class="${cls} text-stone-900">${esc(t)}</h${lv}>` }
    case 'text': { let t = b.text ? textOf(get(ctx, b.text)) : p.text; if (!present(t)) return ''; if (p.format === 'date') t = DATE(t); if (typeof t === 'number') t = 'Rp ' + t.toLocaleString('id'); return `<p class="${TONE[p.tone] || ''} ${SIZE[p.size] || ''}">${esc(t)}</p>` }
    case 'image': { const m = get(ctx, b.image); if (!m?.url) return `<div class="${RATIO[p.ratio] || RATIO['4:3']} ${p.rounded ? 'rounded-xl' : ''} flex items-center justify-center bg-stone-200 text-xs text-stone-400">Tanpa gambar</div>`; return `<img src="${esc(m.url)}" alt="${esc(m.alt)}" class="${RATIO[p.ratio] || RATIO['4:3']} w-full object-cover ${p.rounded ? 'rounded-xl' : ''}">` }
    case 'link': {
      const h = b.href ? get(ctx, b.href) : p.href, href = h && typeof h === 'object' ? h.url : h
      const t = b.text ? textOf(get(ctx, b.text)) : p.text, inner = n.children?.length ? kids() : esc(t)
      if (!present(inner)) return ''
      if (!safeUrl(href)) return `<span>${inner}</span>`
      return `<a href="${esc(href)}" data-nav class="${n.children?.length ? 'group block' : p.tone === 'accent' ? 'text-xs font-medium uppercase tracking-wide text-amber-700 hover:underline' : 'text-amber-800 underline-offset-2 hover:underline'}">${inner}</a>`
    }
    case 'markdown': return markdown(get(ctx, b.source))
    case 'list': {
      const items = (get(ctx, b.items) || []).slice(0, Math.min(p.limit || 12, C.LIMITS.listItems))
      if (!items.length) return `<p class="text-stone-500">Belum ada isi.</p>`
      const layout = p.columns ? `grid grid-cols-1 ${COLS[p.columns]}` : 'flex flex-col'
      return `<div class="${layout} ${GAP[p.gap] || GAP.md}">${items.map((item) => `<div>${kids({ ...ctx, item })}</div>`).join('')}</div>`
    }
    case 'badge': return b.show && !get(ctx, b.show) ? '' : `<span class="inline-flex w-fit rounded-full px-2.5 py-0.5 text-xs font-medium ${p.tone === 'success' ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-600'}">${esc(p.text)}</span>`
    case 'button': return safeUrl(p.href) ? `<a href="${esc(p.href)}" class="inline-flex w-fit items-center rounded-full bg-stone-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-stone-700" target="_blank" rel="noopener">${esc(p.text)}</a>` : ''
    case 'breadcrumb': { const items = get(ctx, b.items) || []; if (!items.length) return ''; return `<nav class="flex flex-wrap gap-1.5 text-sm text-stone-500">${items.map((a) => `<a href="${esc(a.url)}" data-nav class="hover:text-stone-800">${esc(a.judul)}</a><span>/</span>`).join('')}</nav>` }
  }
  return ''
}
/** Builds the context the server gives a template: `entry` for detail, `items` for list. */
function context(t, layout, e, mode) {
  if (t.view === 'detail') return { entry: e ? publicData(e, mode) : null }
  const lim = JSON.stringify(layout).match(/"limit":(\d+)/); return { items: listData(t.type, lim ? +lim[1] : 12, mode) }
}

window.R = { CATALOG, bindable, validateTemplate, publicData, listData, render, context, markdown, safeUrl, esc, entryUrl }
})()
