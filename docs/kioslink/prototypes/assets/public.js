// The public pages (storefront, product, checkout, order, Area Pembeli): the creator's theme, the column, and the
// block renderer. `?embed=1` is the editor's phone preview: no prototype bar.
(() => {
const q = new URLSearchParams(location.search)
const embed = q.has('embed')
const t = () => S.db.theme
const fonts = { sans: "'DM Sans', sans-serif", serif: 'Georgia, serif', mono: 'ui-monospace, Menlo, monospace' }
const radius = { kotak: '4px', membulat: '14px', pil: '999px' }

function buttonCss(highlight) {
  const th = t(), base = `border-radius:${radius[th.shape]};border:2px solid ${th.button};`
  const styles = {
    isi: `background:${th.button};color:${th.buttonText};`,
    garis: `background:transparent;color:${th.button};`,
    tegas: `background:#fff;color:${th.text};box-shadow:4px 4px 0 ${th.button};`,
    halus: `background:#fff;color:${th.text};border-color:transparent;box-shadow:0 4px 14px rgb(0 0 0 / .12);`,
  }
  return base + styles[th.style] + (highlight ? 'outline:3px solid #f2b252;outline-offset:2px;' : '')
}

const price = (p) => p.priceType === 'pwyw' ? `Bayar sesukamu, mulai ${S.rp(p.min)}`
  : p.price === 0 ? 'Gratis'
  : `<b>${S.rp(p.price)}</b>${p.compare ? ` <s class="opacity-50">${S.rp(p.compare)}</s>` : ''}`

const art = (seed, cls, icon = 'image') => `<div class="flex items-center justify-center text-white/90 ${cls}" style="background:linear-gradient(135deg, hsl(${(seed * 67) % 360} 45% 55%), hsl(${(seed * 67 + 40) % 360} 50% 40%))"><i data-lucide="${icon}" class="size-7"></i></div>`

function socials() {
  const icons = { instagram: 'camera', tiktok: 'music-2', youtube: 'square-play', whatsapp: 'message-circle' }
  const links = Object.entries(S.db.profile.socials).filter(([, u]) => u)
  return `<div class="flex justify-center gap-3">${links.map(([k, u]) => `<a href="${S.esc(u)}" target="_blank" rel="noopener" aria-label="${k}" class="rounded-full p-2 hover:bg-black/5"><i data-lucide="${icons[k]}" class="size-5"></i></a>`).join('')}</div>`
}

function block(b) {
  const wiggle = b.wiggle ? ' wiggle' : ''
  if (b.type === 'text') return `<div class="rich rounded-xl p-2${wiggle}" style="${b.color ? `color:${S.esc(b.color)};` : ''}${b.bg ? `background:${S.esc(b.bg)};` : ''}">${b.html}</div>`
  if (b.type === 'image') return `<a ${b.url ? `href="${S.esc(b.url)}" target="_blank" rel="noopener"` : ''} class="block overflow-hidden rounded-xl${wiggle}">${art(b.id, 'h-44', 'image')}${b.title ? `<p class="py-2 text-center text-sm">${S.esc(b.title)}</p>` : ''}</a>`
  if (b.type === 'link') return `<a href="${S.esc(b.url)}" target="_blank" rel="noopener" class="block overflow-hidden text-center font-medium${wiggle}" style="${buttonCss(b.highlight)}">${b.layout === 'besar' ? art(b.id, 'h-32', 'link') : ''}<span class="block px-4 py-3">${S.esc(b.title)}</span></a>`
  if (b.type === 'video') return `<div class="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-black text-white${wiggle}"><i data-lucide="circle-play" class="size-12"></i><span class="absolute inset-x-0 bottom-2 truncate px-3 text-center text-xs opacity-70">${S.esc(b.url)}</span></div>`
  if (b.type === 'social') return socials()
  const p = S.productById(b.productId), href = `produk.html?code=${p.code}`
  const sold = p.stock === 0 ? '<span class="badge badge-destructive">Stok habis</span>' : ''
  const card = (inner, cls) => `<a href="${href}" data-title="${S.esc(p.title.toLowerCase())}" class="overflow-hidden rounded-2xl bg-white text-[#1f2a24] shadow-sm ${cls}${wiggle}" style="${b.highlight ? 'outline:3px solid #f2b252;' : ''}">${inner}</a>`
  const info = `<span class="block space-y-1 p-3"><span class="block font-medium leading-snug">${S.esc(p.title)}</span><span class="block text-sm">${price(p)}</span>${sold}</span>`
  if (p.layout === 'besar') return card(art(p.id, 'h-44', 'book-open') + info, 'block')
  if (p.layout === 'grid') return card(art(p.id, 'aspect-square', 'file-down') + info, 'grid-item block')
  if (p.layout === 'ringkas') return `<a href="${href}" data-title="${S.esc(p.title.toLowerCase())}" class="flex items-center justify-between gap-3 px-4 py-3 font-medium${wiggle}" style="${buttonCss(b.highlight)}"><span>${S.esc(p.title)}</span><i data-lucide="chevron-right" class="size-4 shrink-0"></i></a>`
  return card(art(p.id, 'w-24 shrink-0 self-stretch', 'file-down') + info, 'flex items-center')
}

/** Frames a public page: theme on <body>, the column, the prototype bar. */
function frame(html) {
  const th = t()
  const bg = th.bgType === 'polos' ? th.bg : `linear-gradient(${th.bgType === 'atas' ? '0deg' : '180deg'}, ${th.bg}, ${th.bg2})`
  document.body.style.cssText = `background:${bg};color:${th.text};font-family:${fonts[th.font]};min-height:100vh`
  const bar = embed ? '' : `<div class="flex flex-wrap items-center gap-2 border-b border-dashed bg-white/80 px-4 py-1.5 text-xs text-[#4b5a50]"><b>Prototype</b> · halaman publik<a class="ml-auto underline" href="app-beranda.html" onclick="S.role='admin'">Admin</a><a class="underline" href="index.html">Daftar halaman</a><button class="underline" onclick="S.reset()">Reset data</button></div>`
  document.body.innerHTML = `${bar}<main class="mx-auto w-full max-w-md space-y-3 px-4 py-6">${html}</main><style>
    .rich h1,.rich h2,.rich h3{font-weight:600;font-size:1.1rem;margin:.25rem 0}.rich ul{list-style:disc;padding-left:1.2rem}.rich a{text-decoration:underline}
    @keyframes wiggle{0%,88%,100%{transform:rotate(0)}91%{transform:rotate(-2deg)}95%{transform:rotate(2deg)}}.wiggle{animation:wiggle 3s infinite}</style>`
  P.icons()
}

window.PUB = { q, embed, frame, block, buttonCss, price, art, socials }
})()
