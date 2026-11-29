// The admin shell (src/ui/Shell.tsx): sidebar with the CMS entries and the starter's entries, a top bar with a
// breadcrumb, and the theme toggle. A page puts its content in
// <main id="page" data-page="..." data-crumbs="A|B" [data-full]> and this file builds the rest.
// Content types appear in the sidebar from the active definitions, so an imported type shows up without a deploy.
// Prototype only: "Lihat sebagai" in the account menu switches between an administrator and a member.
(() => {
const C = window.CMS
const ROLES = { admin: { name: C.ADMIN, label: 'Admin' }, member: { name: 'Dewi Lestari', label: 'Anggota' } }
const role = localStorage.getItem('cms-proto-role') || 'admin'
window.ROLE = role
window.ACC = ROLES[role]
const TYPE_ICON = { produk: 'package', artikel: 'newspaper', halaman: 'file-text', kategori: 'tag' }
window.typeIcon = (id) => TYPE_ICON[id] || 'database'

const nav = () => [
  { label: 'Konten', items: C.S.types.map((t) => ({ id: 'type:' + t.id, label: t.definition.label, icon: typeIcon(t.id), href: `app-entri.html?type=${t.id}`, badge: C.entries(t.id).length })) },
  { label: 'Situs', items: [
    { id: 'media', label: 'Media', icon: 'image', href: 'app-media.html', badge: C.S.media.length },
    { id: 'template', label: 'Template', icon: 'layout-template', href: 'app-template.html' },
    { id: 'rute', label: 'Rute', icon: 'route', href: 'app-rute.html' },
  ] },
  { label: 'Skema', items: [
    { id: 'tipe', label: 'Tipe konten', icon: 'blocks', href: 'app-tipe.html' },
    { id: 'migrasi', label: 'Migrasi', icon: 'git-merge', href: 'app-migrasi.html', badge: C.S.migrations.filter((m) => m.status === 'draft').length || '', warn: true },
  ] },
  { label: 'Admin', items: [
    { id: 'mcp', label: 'Koneksi MCP', icon: 'plug', href: 'app-mcp.html' },
    { id: 'pengguna', label: 'Pengguna', icon: 'users', href: '#', starter: true },
    { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: '#', starter: true },
    { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#', starter: true },
  ] },
]

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  const groups = nav()
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}" ${i.starter ? 'title="Halaman starter, tidak dibuat di prototipe ini"' : ''}
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      <i data-lucide="${i.icon}"></i><span class="truncate">${P.esc(i.label)}</span>
      ${i.starter ? `<span class="ml-auto rounded border border-dashed px-1 text-[10px] text-muted-foreground">starter</span>` : ''}
      ${i.badge ? `<span class="ml-auto rounded-md px-1.5 text-xs font-medium tabular-nums ${i.warn ? 'bg-warning/15 text-warning' : ''}">${i.badge}</span>` : ''}</a>`
  const sidebar = `<aside id="sidebar" class="fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="app-entri.html?type=artikel" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><i data-lucide="panels-top-left" class="size-4"></i></div>
        <span class="grid leading-tight"><span class="truncate text-sm font-semibold">Ruang</span><span class="truncate text-xs text-muted-foreground">Kopi Lereng</span></span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-0 overflow-auto">${(role === 'admin' ? groups : groups.slice(-1)).map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      <div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>
      <div class="flex flex-col gap-1">${g.items.filter((i) => role === 'admin' || i.id === 'mcp').map(item).join('')}</div></div>`).join('')}
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <div class="relative">
        <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent" onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">
          <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">${C.initials(window.ACC.name)}</span>
          <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${window.ACC.name}</span><span class="truncate text-xs text-muted-foreground">${window.ACC.label}</span></span>
          <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
        </button>
        <div hidden class="absolute bottom-14 left-0 w-full rounded-md border bg-popover p-1 text-sm shadow-md">
          <div class="px-2 py-1.5 text-xs text-muted-foreground">Prototipe: lihat sebagai</div>
          ${Object.entries(ROLES).map(([k, r]) => `<button onclick="localStorage.setItem('cms-proto-role','${k}');location.reload()" class="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-accent [&>svg]:size-4"><i data-lucide="${k === role ? 'circle-dot' : 'circle'}"></i>${r.name}<span class="ml-auto text-xs text-muted-foreground">${r.label}</span></button>`).join('')}
          <div class="my-1 h-px bg-border"></div>
          <a href="index.html" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="layout-grid"></i>Daftar prototipe</a>
          <a href="#" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="log-out"></i>Keluar</a>
        </div>
      </div>
    </div>
  </aside>
  <div id="scrim" class="fixed inset-0 z-30 bg-black/50 md:hidden" hidden></div>`
  const crumbs = (page.dataset.crumbs || '').split('|').filter(Boolean)
  const header = `<header class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
    <button id="toggle" class="btn btn-ghost btn-icon -ml-1 size-7" aria-label="Buka menu"><i data-lucide="panel-left"></i></button>
    <span class="mr-2 h-4 w-px bg-border"></span>
    <nav aria-label="breadcrumb" id="crumbs" class="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      ${crumbs.map((c, i) => { const [label, href] = c.split('>'); const last = i === crumbs.length - 1; return `${i ? '<i data-lucide="chevron-right" class="size-3.5 shrink-0"></i>' : ''}${href && !last ? `<a href="${href}" class="truncate hover:text-foreground">${P.esc(label)}</a>` : `<span class="truncate ${last ? 'text-foreground' : ''}">${P.esc(label)}</span>`}` }).join('')}
    </nav>
    <div class="ml-auto flex items-center gap-2">
      <a href="pub.html" target="_blank" class="btn btn-outline btn-sm hidden sm:inline-flex"><i data-lucide="external-link"></i>Lihat situs</a>
      <button class="btn btn-ghost btn-icon size-8" aria-label="Tema" onclick="document.documentElement.classList.toggle('dark')"><i data-lucide="sun-moon"></i></button>
    </div>
  </header>`

  const wrapper = document.createElement('div')
  wrapper.className = 'flex min-h-svh flex-col md:pl-64'
  wrapper.innerHTML = header
  if (page.hasAttribute('data-full')) page.classList.add('flex', 'min-h-0', 'w-full', 'flex-1')
  else page.classList.add('w-full', 'min-w-0', 'max-w-[1200px]', 'p-5', 'pb-12', 'md:p-8')
  page.before(wrapper)
  wrapper.append(page)
  wrapper.insertAdjacentHTML('beforebegin', sidebar)

  // Every CMS page is admin-only (SPEC §2): a member gets the starter's 403 page instead of the content.
  if (role !== 'admin' && !page.hasAttribute('data-member')) {
    page.innerHTML = `<div class="mx-auto mt-16 max-w-md space-y-3 text-center"><div class="mx-auto flex size-12 items-center justify-center rounded-full bg-muted"><i data-lucide="lock" class="size-5"></i></div>
      <h1 class="text-xl font-semibold">Halaman ini khusus admin</h1><p class="text-sm text-muted-foreground">Konten, template, dan skema hanya bisa diubah admin. API mengembalikan 403 dengan pesan yang sama.</p>
      <button class="btn btn-outline" onclick="localStorage.setItem('cms-proto-role','admin');location.reload()">Lihat sebagai admin</button></div>`
    page.dataset.blocked = '1'
  }

  const aside = document.getElementById('sidebar'), scrim = document.getElementById('scrim')
  const setOpen = (open) => { aside.classList.toggle('-translate-x-full', !open); scrim.hidden = !open }
  document.getElementById('toggle').addEventListener('click', () => {
    if (window.matchMedia('(min-width: 768px)').matches) { aside.classList.toggle('md:translate-x-0'); aside.classList.toggle('md:-translate-x-full'); wrapper.classList.toggle('md:pl-64') }
    else setOpen(aside.classList.contains('-translate-x-full'))
  })
  scrim.addEventListener('click', () => setOpen(false))
  P.icons()
})

/** A page calls this from DOMContentLoaded; it does nothing when a member opened an admin page. */
window.ready = (fn) => document.addEventListener('DOMContentLoaded', () => { if (!document.getElementById('page').dataset.blocked) fn() })
/** A small confirm dialog like the starter's AlertDialog. Resolves true when confirmed. */
window.confirmDialog = ({ title, body, ok = 'Lanjutkan', danger = false }) => new Promise((done) => {
  const el = document.createElement('div')
  el.className = 'fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4'
  el.innerHTML = `<div class="w-full max-w-md space-y-4 rounded-xl border bg-background p-6 shadow-lg"><div class="space-y-1.5"><h2 class="text-lg font-semibold"></h2><div class="text-sm text-muted-foreground">${body}</div></div>
    <div class="flex justify-end gap-2"><button class="btn btn-outline" data-v="0">Batal</button><button class="btn ${danger ? 'btn-destructive' : 'btn-primary'}" data-v="1"></button></div></div>`
  el.querySelector('h2').textContent = title; el.querySelector('[data-v="1"]').textContent = ok
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b || e.target === el) { el.remove(); done(b?.dataset.v === '1') } })
  document.body.append(el); P.icons()
})
})()
