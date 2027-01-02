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
  galeri: (d) => `<section class="narrow">${heading(d.judul)}<div class="cols">${d.items.map((i) => `<figure style="margin:0">${img(i.gambar, 'pic', i.keterangan)}${i.keterangan ? `<figcaption class="dim">${esc(i.keterangan)}</figcaption>` : ''}</figure>`).join('')}</div></section>`,
  testimoni: (d) => `<section class="narrow">${heading(d.judul)}<div class="cols">${d.items.map((i) => `<blockquote class="quote" style="margin:0"><p>“${esc(i.kutipan)}”</p><p class="dim">${esc(i.nama)}${i.peran ? ', ' + esc(i.peran) : ''}</p></blockquote>`).join('')}</div></section>`,
  faq: (d) => `<section class="narrow">${heading(d.judul)}<div>${d.items.map((i) => `<details><summary>${esc(i.tanya)}</summary><p>${esc(i.jawab)}</p></details>`).join('')}</div></section>`,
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

const page = (e, d) => {
  const shown = (d.blocks || []).filter((b) => !b.hidden)
  if (!shown.length) return `<div class="narrow"><h1>${esc(d.judul || 'Tanpa judul')}</h1><p class="dim">Halaman ini belum berisi apa pun.</p></div>`
  const title = shown[0].type === 'hero' ? '' : `<div class="narrow"><h1>${esc(d.judul)}</h1></div>`
  return title + shown.map((b) => BLOCKS[b.type](b.data)).join('')
}

const list = (type) => {
  const entries = db.entries(type).filter((e) => e.live).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
  const tiles = entries.map((e) => link(db.path(e, 'live'), `${img(e.live.cover)}<strong>${esc(e.live.judul)}</strong><span class="dim">${type === 'produk' && e.live.harga ? 'Rp ' + Number(e.live.harga).toLocaleString('id-ID') : esc(e.live.ringkasan || day(e.publishedAt))}</span>`, 'tile')).join('')
  return `<section class="narrow"><h1>${TYPES[type].label}</h1>${tiles ? `<div class="cols">${tiles}</div>` : `<p class="dim">Belum ada ${TYPES[type].label.toLowerCase()} yang terbit.</p>`}</section>`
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
  if (listed) return list(listed)
  const e = db.S.entries.find((x) => x.live && db.path(x, 'live') === path)
  if (!e) return missing
  if (e.type === 'halaman') return page(e, e.live)
  if (e.type === 'kategori') return `<section class="narrow"><h1>${esc(e.live.judul)}</h1><p>${esc(e.live.ringkasan || '')}</p><ul>${db.entries('artikel').filter((a) => a.live?.kategori === e.id).map((a) => `<li>${link(db.path(a, 'live'), esc(a.live.judul))}</li>`).join('') || '<li class="dim">Belum ada artikel.</li>'}</ul></section>`
  return article(e, e.live)
}

const socials = (S) => ['instagram', 'facebook', 'tiktok'].filter((k) => safeUrl(S[k])).map((k) => `<li><a href="${esc(S[k])}" rel="noopener" target="_blank">${k[0].toUpperCase() + k.slice(1)}</a></li>`).join('')

/**
 * Draws the site into `host`. `site` and `menus` may be unsaved values (live preview); `preview` is {entry, data} for a
 * draft; `framed` draws a border and keeps clicks inside the preview.
 */
function render(host, { path = '', preview = null, site = db.S.site, menus = db.S.menus, home, framed = false, note = '' } = {}) {
  const savedHome = db.S.home
  if (home) db.S.home = home
  const content = preview ? (preview.entry.type === 'halaman' ? page(preview.entry, preview.data) : article(preview.entry, preview.data)) : body(path)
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

window.Site = { render, clean, textOf, onColor, FONTS }
})()
