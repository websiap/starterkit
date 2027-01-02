// The public site as a visitor sees it, used by the site view and by every preview. It follows the menus, the home page
// choice, the appearance, and the blocks of the pages (SPEC §7.3, §7.4).
(() => {
const { db, esc, safeUrl, day, TYPES } = window.O

const FONTS = {
  sans: { label: 'Bersih', stack: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" },
  serif: { label: 'Klasik', stack: "Georgia, 'Times New Roman', serif" },
  round: { label: 'Ramah', stack: "ui-rounded, 'SF Pro Rounded', 'Trebuchet MS', system-ui, sans-serif" },
  mono: { label: 'Mesin tik', stack: "ui-monospace, 'Courier New', monospace" },
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** Black or white, whichever reads better on the accent color. */
const onColor = (hex) => (luminance(hex) + 0.05) / 0.05 > 1.05 / (luminance(hex) + 0.05) ? '#000000' : '#ffffff'

const TAGS = new Set(['P', 'H2', 'H3', 'STRONG', 'B', 'EM', 'I', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'BR', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH', 'IMG', 'DIV'])
/** Keeps only the text formats the editor offers. Images stay references to the media library. */
function clean(html, { resolve = false } = {}) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html')
  const walk = (node) => {
    for (const child of [...node.children]) {
      walk(child)
      if (!TAGS.has(child.tagName)) { child.replaceWith(...child.childNodes); continue }
      const keep = {}
      if (child.tagName === 'A' && safeUrl(child.getAttribute('href'))) keep.href = child.getAttribute('href')
      if (child.tagName === 'IMG') {
        const media = db.media(child.getAttribute('data-media'))
        if (!media) { child.remove(); continue }
        keep['data-media'] = media.id
        keep.alt = child.getAttribute('alt') || ''
        if (resolve) keep.src = media.url
      }
      for (const attr of [...child.attributes]) child.removeAttribute(attr.name)
      for (const [name, value] of Object.entries(keep)) child.setAttribute(name, value)
    }
  }
  walk(doc.body)
  return doc.body.innerHTML
}
const textOf = (html) => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim()

const img = (id, cls = 'pic', alt) => { const m = db.media(id); return m ? `<img class="${cls}" src="${m.url}" alt="${esc(alt || m.alt)}">` : '' }
const link = (path, inner, cls = '') => `<a class="${cls}" href="owner-site.html?path=${encodeURIComponent(path)}" data-path="${esc(path)}">${inner}</a>`
const button = (url, label) => {
  if (!safeUrl(url) || !label) return ''
  return url.startsWith('/') ? link(url.slice(1), esc(label), 'button') : `<a class="button" href="${esc(url)}" rel="noopener" target="_blank">${esc(label)}</a>`
}
const paragraphs = (text) => String(text || '').split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('')
const heading = (text) => text ? `<h2>${esc(text)}</h2>` : ''

const BLOCKS = {
  hero: (d) => `<section class="hero">${img(d.gambar, 'heroimg')}<h1>${esc(d.judul)}</h1>${d.teks ? `<p>${esc(d.teks)}</p>` : ''}${button(d.tautan, d.tombol)}</section>`,
  teks: (d) => `<section class="narrow">${heading(d.judul)}<div class="prose">${clean(d.isi, { resolve: true })}</div></section>`,
  gambarteks: (d) => `<section class="half ${d.posisi === 'kanan' ? 'flip' : ''}">${img(d.gambar, 'pic', d.alt)}<div class="narrow">${heading(d.judul)}${paragraphs(d.teks)}</div></section>`,
  galeri: (d) => `<section class="narrow">${heading(d.judul)}<div class="cols">${d.items.filter((i) => db.media(i.gambar)).map((i) => `<figure style="margin:0">${img(i.gambar, 'pic', i.keterangan)}${i.keterangan ? `<figcaption class="dim">${esc(i.keterangan)}</figcaption>` : ''}</figure>`).join('')}</div></section>`,
  keunggulan: (d) => `<section class="narrow">${heading(d.judul)}<div class="cols">${d.items.filter((i) => i.judul).map((i) => `<div class="features">${img(i.gambar, 'icon', '')}<strong>${esc(i.judul)}</strong>${i.teks ? `<span class="dim">${esc(i.teks)}</span>` : ''}</div>`).join('')}</div></section>`,
  harga: (d) => `<section class="narrow">${heading(d.judul)}<div class="cols">${d.items.filter((i) => i.nama).map((i) => `<div class="plan ${i.unggulan ? 'best' : ''}"><strong>${esc(i.nama)}</strong><span class="price">${esc(i.harga)}</span>${i.isi ? `<ul>${i.isi.split('\n').filter(Boolean).map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</div>`).join('')}</div>${d.catatan ? `<p class="dim">${esc(d.catatan)}</p>` : ''}${button(d.tautan, d.tombol)}</section>`,
  terbaru: (d) => {
    if (!TYPES[d.jenis]?.list) return ''
    const records = published(d.jenis).slice(0, Number(d.jumlah) || 3)
    return records.length ? `<section class="narrow">${heading(d.judul)}<div class="cols">${tiles(d.jenis, records)}</div>${d.semua ? `<p>${link(TYPES[d.jenis].list, 'Lihat semua ›')}</p>` : ''}</section>` : ''
  },
  peta: (d) => {
    const address = d.alamat || db.S.site.address
    if (!address) return ''
    // A plain link: nothing is loaded from a map service, and no key is needed.
    const href = /^https:\/\//i.test(d.tautan || '') ? d.tautan : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
    return `<section class="narrow">${heading(d.judul)}${img(d.gambar)}${paragraphs(address)}<a class="button" href="${esc(href)}" rel="noopener" target="_blank">Petunjuk arah</a></section>`
  },
  kontak: (d) => {
    const S = db.S.site
    const lines = [d.alamat && S.address && esc(S.address), d.surel && S.email && `<a href="mailto:${esc(S.email)}">${esc(S.email)}</a>`, d.wa && S.wa && `<a href="https://wa.me/${esc(S.wa)}" rel="noopener" target="_blank">WhatsApp ${esc(S.wa)}</a>`].filter(Boolean)
    return `<section class="narrow">${heading(d.judul)}${d.jam ? `<div><strong>Jam buka</strong>${paragraphs(d.jam)}</div>` : ''}${lines.length ? `<p>${lines.join('<br>')}</p>` : ''}${d.sosial && socials(S) ? `<ul class="links">${socials(S)}</ul>` : ''}</section>`
  },
  testimoni: (d) => `<section class="narrow">${heading(d.judul)}<div class="cols">${d.items.filter((i) => i.kutipan).map((i) => `<blockquote class="quote" style="margin:0"><p>“${esc(i.kutipan)}”</p><p class="dim">${esc(i.nama)}${i.peran ? ', ' + esc(i.peran) : ''}</p></blockquote>`).join('')}</div></section>`,
  faq: (d) => `<section class="narrow">${heading(d.judul)}<div>${d.items.filter((i) => i.tanya).map((i) => `<details><summary>${esc(i.tanya)}</summary><p>${esc(i.jawab)}</p></details>`).join('')}</div></section>`,
  ajakan: (d) => `<section class="cta">${heading(d.judul)}${d.teks ? `<p>${esc(d.teks)}</p>` : ''}${button(d.tautan, d.tombol)}</section>`,
  wa: (d) => /^\d{8,15}$/.test(d.nomor || '') && d.tombol ? `<section class="hero"><a class="button" href="https://wa.me/${d.nomor}?text=${encodeURIComponent(d.pesan || '')}" rel="noopener" target="_blank">${esc(d.tombol)}</a></section>` : '',
}

function menuItems(items) {
  return items.map((item) => {
    const t = item.target
    let path = null, href = null
    if (t.kind === 'list') path = TYPES[t.type].list
    else if (t.kind === 'entry') { const e = db.entry(t.id); if (!e?.live) return ''; path = db.path(e, 'live') }
    else if (safeUrl(t.url)) href = t.url
    else return ''
    const a = href ? (href.startsWith('/') ? link(href.slice(1), esc(item.label)) : `<a href="${esc(href)}" rel="noopener" target="_blank">${esc(item.label)}</a>`) : link(path, esc(item.label))
    const children = item.children?.length ? menuItems(item.children) : ''
    return `<li>${a}${children ? `<ul>${children}</ul>` : ''}</li>`
  }).join('')
}

const article = (e, d) => `<article class="narrow"><h1>${esc(d.judul || 'Tanpa judul')}</h1>
  ${e.type === 'artikel' ? `<p class="dim">${e.publishedAt ? day(e.publishedAt) : 'Belum terbit'}${d.kategori && db.entry(d.kategori)?.live ? ' · ' + esc(db.entry(d.kategori).live.judul) : ''}</p>` : ''}
  ${e.type === 'produk' && d.harga ? `<p><strong>Rp ${Number(d.harga).toLocaleString('id-ID')}</strong></p>` : ''}
  ${d.cover ? img(d.cover) : ''}
  ${d.ringkasan ? `<p>${esc(d.ringkasan)}</p>` : ''}<div class="prose">${clean(d.isi, { resolve: true })}</div></article>`

/** Whether a block has enough to show. A draft preview marks the ones that do not. */
const READY = {
  hero: (d) => d.judul, teks: (d) => textOf(d.isi) || d.isi.includes('<img'), gambarteks: (d) => d.gambar, galeri: (d) => d.items.some((i) => i.gambar),
  keunggulan: (d) => d.items.some((i) => i.judul), testimoni: (d) => d.items.some((i) => i.kutipan), faq: (d) => d.items.some((i) => i.tanya),
  harga: (d) => d.items.some((i) => i.nama), terbaru: () => true, ajakan: (d) => d.judul, wa: (d) => d.tombol && d.nomor,
  peta: (d) => d.alamat || db.S.site.address, kontak: () => true,
}
const NAMES = { hero: 'Pembuka', teks: 'Teks', gambarteks: 'Gambar dan teks', galeri: 'Galeri', keunggulan: 'Keunggulan', testimoni: 'Testimoni', faq: 'Tanya jawab', harga: 'Daftar harga', ajakan: 'Ajakan', wa: 'Tombol WhatsApp', peta: 'Lokasi' }
const page = (e, d, draft = false) => {
  const title = `<div class="narrow"><h1>${esc(d.judul || 'Tanpa judul')}</h1></div>`
  // Written before blocks: the title and the text, which is also how its one text block looks after the upgrade.
  if (d.blocks === undefined) return `${title}<section class="narrow"><div class="prose">${clean(d.isi, { resolve: true })}</div></section>`
  // Hidden blocks and blocks the code does not know are never part of what visitors get.
  const shown = d.blocks.filter((b) => !b.hidden && BLOCKS[b.type])
  if (!shown.length) return `${title}<div class="narrow"><p class="dim">Halaman ini belum berisi apa pun.</p></div>`
  return (shown[0].type === 'hero' ? '' : title) + shown.map((b) => READY[b.type](b.data) ? BLOCKS[b.type](b.data) : draft ? `<div class="narrow unfilled">Blok ${NAMES[b.type]} belum diisi</div>` : '').join('')
}

const published = (type) => db.entries(type).filter((e) => e.live).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
const price = (v) => /^\d+$/.test(v) ? 'Rp ' + Number(v).toLocaleString('id-ID') : v
const tiles = (type, entries) => entries.map((e) => link(db.path(e, 'live'), `${img(e.live.cover)}<strong>${esc(e.live.judul)}</strong><span class="dim">${type === 'produk' && e.live.harga ? esc(price(e.live.harga)) : esc(e.live.ringkasan || day(e.publishedAt))}</span>`, 'tile')).join('')
const list = (type) => {
  const all = tiles(type, published(type))
  return `<section class="narrow"><h1>${TYPES[type].label}</h1>${all ? `<div class="cols">${all}</div>` : `<p class="dim">Belum ada ${TYPES[type].label.toLowerCase()} yang terbit.</p>`}</section>`
}

// The standard list and detail pages Ruang makes for a type the owner made. They show the fields marked for the site,
// in form order. A field hidden by "show only when" is left out.
const shows = (f, data) => !f.showIf || String(data[f.showIf.field] ?? false) === String(f.showIf.value)
const filled = (v) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)
const labelled = (label, html) => `<p><span class="dim">${esc(label)}</span><br>${html}</p>`
function valueHtml(f, v) {
  if (!filled(v)) return ''
  if (f.type === 'image') return img(v)
  if (f.type === 'gallery') return v.length ? `<div class="cols">${v.map((m) => img(m)).join('')}</div>` : ''
  if (f.type === 'group') { const inner = f.fields.filter((x) => x.public).map((x) => valueHtml(x, v[x.name])).join(''); return inner ? `<div class="quote"><strong>${esc(f.label)}</strong>${inner}</div>` : '' }
  if (f.type === 'repeater') {
    const cards = v.map((row) => f.fields.filter((x) => x.public).map((x) => valueHtml(x, row[x.name])).join('')).filter(Boolean)
    return cards.length ? `<div><span class="dim">${esc(f.label)}</span><div class="cols">${cards.map((c) => `<div class="quote">${c}</div>`).join('')}</div></div>` : ''
  }
  if (f.type === 'relations') {
    const links = v.map((id) => db.entry(id)).filter((e) => e?.live).map((e) => `<li>${link(db.path(e, 'live') || '', esc(db.title(e)))}</li>`).join('')
    return links ? `<div><span class="dim">${esc(f.label)}</span><ul>${links}</ul></div>` : ''
  }
  if (f.type === 'link') return safeUrl(v) ? `<p>${button(v, f.label)}</p>` : ''
  if (f.type === 'email') return labelled(f.label, `<a href="mailto:${esc(v)}">${esc(v)}</a>`)
  if (f.type === 'file') return `<p><a href="#">Unduh ${esc(f.label.toLowerCase())}</a> <span class="dim">(PDF, ${Math.max(1, Math.round(v.size / 1024))} KB)</span></p>`
  if (f.type === 'markdown') return `<div class="prose">${clean(v, { resolve: true })}</div>`
  if (f.type === 'textarea') return paragraphs(v)
  if (f.type === 'boolean') return v === true ? `<p><strong>✓ ${esc(f.label)}</strong></p>` : ''
  if (f.type === 'integer') return Number.isFinite(Number(v)) ? labelled(f.label, `<strong>${Number(v).toLocaleString('id-ID')}</strong>`) : ''
  if (f.type === 'date') return labelled(f.label, esc(day(v + 'T05:00:00Z')))
  if (f.type === 'relation') { const e = db.entry(v); return e?.live ? labelled(f.label, link(db.path(e, 'live') || '', esc(db.title(e)))) : '' }
  return labelled(f.label, esc(v))
}
const publicFields = (def, data) => def.fields.filter((f) => f.public && f.name !== def.titleField && shows(f, data))
const standard = {
  detail: (def, data, crumbs = '', children = '') => `<article class="narrow">${crumbs}<h1>${esc(data[def.titleField] || 'Tanpa judul')}</h1>${publicFields(def, data).map((f) => valueHtml(f, data[f.name])).join('')}${children}</article>`,
  list(def, records) {
    const tiles = records.map(({ path, data }) => {
      const picture = publicFields(def, data).find((f) => (f.type === 'image' || f.type === 'gallery') && filled(data[f.name]))
      const line = publicFields(def, data).find((f) => ['text', 'textarea', 'select', 'integer', 'date'].includes(f.type) && filled(data[f.name]))
      const text = !line ? '' : line.type === 'integer' ? `${line.label}: ${Number(data[line.name]).toLocaleString('id-ID')}` : line.type === 'date' ? day(data[line.name] + 'T05:00:00Z') : data[line.name]
      return link(path, `${picture ? img([data[picture.name]].flat()[0]) : ''}<strong>${esc(data[def.titleField])}</strong><span class="dim">${esc(text)}</span>`, 'tile')
    }).join('')
    return `<section class="narrow"><h1>${esc(def.label)}</h1>${tiles ? `<div class="cols">${tiles}</div>` : `<p class="dim">Belum ada ${esc(def.label.toLowerCase())} yang terbit.</p>`}</section>`
  },
}
const typeList = (id) => standard.list(db.S.types[id], db.entries(id).filter((e) => e.live).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).map((e) => ({ path: db.path(e, 'live'), data: e.live })))
function typeDetail(e) {
  const def = db.S.types[e.type]
  if (!def.page.nested) return standard.detail(def, e.live)
  const chain = []
  for (let p = e.live.parent, guard = 0; p && guard < 20; guard++) { const up = db.entry(p); if (!up?.live) break; chain.unshift(link(db.path(up, 'live'), esc(db.title(up)))); p = up.live.parent }
  const children = db.entries(e.type).filter((c) => c.live?.parent === e.id).map((c) => `<li>${link(db.path(c, 'live'), esc(db.title(c)))}</li>`).join('')
  return standard.detail(def, e.live, chain.length ? `<p class="dim">${chain.join(' › ')}</p>` : '', children ? `<h2>Di bagian ini</h2><ul>${children}</ul>` : '')
}

const missing = '<div class="narrow"><h1>Halaman tidak ditemukan</h1><p class="dim">Alamat ini belum ada di situs.</p></div>'

/** What the site shows at `path` to a visitor. */
function body(path) {
  const S = db.S
  if (!path) {
    if (S.home.kind === 'list') return list(S.home.type)
    const e = db.entry(S.home.id)
    return e?.live ? page(e, e.live) : list('artikel')
  }
  const listed = Object.keys(TYPES).find((t) => TYPES[t].list === path)
  if (listed) return db.S.types[listed] ? typeList(listed) : list(listed)
  const e = db.S.entries.find((x) => x.live && db.path(x, 'live') === path)
  if (!e) return missing
  if (db.S.types[e.type]) return typeDetail(e)
  if (e.type === 'halaman') return page(e, e.live)
  if (e.type === 'kategori') return `<section class="narrow"><h1>${esc(e.live.judul)}</h1><p>${esc(e.live.ringkasan || '')}</p><ul>${db.entries('artikel').filter((a) => a.live?.kategori === e.id).map((a) => `<li>${link(db.path(a, 'live'), esc(a.live.judul))}</li>`).join('') || '<li class="dim">Belum ada artikel.</li>'}</ul></section>`
  return article(e, e.live)
}

const socials = (S) => ['instagram', 'facebook', 'tiktok'].filter((k) => safeUrl(S[k])).map((k) => `<li><a href="${esc(S[k])}" rel="noopener" target="_blank">${k[0].toUpperCase() + k.slice(1)}</a></li>`).join('')

/**
 * Draws the site into `host`. `site` and `menus` may be unsaved values (live preview); `preview` is {entry, data} for a
 * draft; `framed` draws a border and keeps clicks inside the preview.
 */
function render(host, { path = '', content: given = null, preview = null, site = db.S.site, menus = db.S.menus, home, framed = false, note = '' } = {}) {
  const savedHome = db.S.home
  if (home) db.S.home = home
  const content = given ?? (preview ? (preview.entry.type === 'halaman' ? page(preview.entry, preview.data, true) : article(preview.entry, preview.data)) : body(path))
  db.S.home = savedHome
  const accent = /^#[0-9a-f]{6}$/i.test(site.accent) ? site.accent : '#296c4e'
  host.classList.add('site')
  host.classList.toggle('framed', framed)
  host.style.setProperty('--site-accent', accent)
  host.style.setProperty('--site-on-accent', onColor(accent))
  host.style.setProperty('--site-font', (FONTS[site.font] || FONTS.sans).stack)
  const footerMenu = menuItems(menus.footer)
  const contact = [site.address && esc(site.address), site.email && `<a href="mailto:${esc(site.email)}">${esc(site.email)}</a>`, site.wa && `WhatsApp ${esc(site.wa)}`].filter(Boolean)
  host.innerHTML = `${note ? `<p class="note">${esc(note)}</p>` : ''}
    <div class="sh">${link('', `<i>${esc((site.name || 'R')[0])}</i>${esc(site.name)}`, 'logo')}<nav aria-label="Menu situs"><ul>${menuItems(menus.header)}</ul></nav></div>
    <div class="sb">${content}</div>
    <div class="sf"><div>${paragraphs(site.footer)}</div>${contact.length ? `<div>${contact.join('<br>')}</div>` : ''}${socials(site) ? `<ul>${socials(site)}</ul>` : ''}${footerMenu ? `<nav aria-label="Menu bawah"><ul>${footerMenu}</ul></nav>` : ''}</div>`
  if (framed && !host.dataset.wired) {
    host.dataset.wired = '1'
    host.addEventListener('click', (e) => { if (e.target.closest('a')) e.preventDefault() })
  }
}

window.Site = { render, clean, textOf, onColor, FONTS, standard, shows }
})()
