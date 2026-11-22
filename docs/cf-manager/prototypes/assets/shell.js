// The app shell (src/ui/Shell.tsx, areas `combined`): one sidebar for the single admin, a top bar with breadcrumb,
// the palette's search box, and the theme toggle. A page puts its content in
// <main id="page" data-page="..." data-title="..."> and this file builds the rest.
(() => {
const { ACCOUNTS, ZONES, TUNNELS, TOKENS } = window.CF

const NAV = [
  { label: null, items: [
    { id: 'ringkasan', label: 'Ringkasan', icon: 'layout-dashboard', href: 'ringkasan.html' },
  ] },
  { label: 'Cloudflare', items: [
    { id: 'dns', label: 'DNS', icon: 'globe', href: 'dns.html' },
    { id: 'tunnel', label: 'Tunnel', icon: 'cable', href: 'tunnel.html' },
    { id: 'workers', label: 'Workers', icon: 'cpu', href: 'workers.html', phase: 'Fase 4' },
  ] },
  { label: 'Kelola', items: [
    { id: 'akun', label: 'Akun & token', icon: 'key-round', href: 'akun.html', badge: () => TOKENS.filter((t) => t.legacy || t.status !== 'ok').length, badgeHint: 'token perlu diganti' },
    { id: 'aktivitas', label: 'Aktivitas', icon: 'history', href: 'aktivitas.html' },
    { id: 'pengaturan', label: 'Pengaturan', icon: 'settings', href: 'pengaturan.html' },
    { id: 'backup', label: 'Backup', icon: 'database-backup', href: '#' },
    { id: 'pengguna', label: 'Pengguna', icon: 'users', href: '#' },
  ] },
]
const USER = { name: 'Admin', username: 'admin', role: 'admin' }

document.addEventListener('DOMContentLoaded', () => {
  const page = document.getElementById('page')
  const current = NAV.flatMap((g) => g.items).find((i) => i.id === page.dataset.page)
  const badge = (i) => (typeof i.badge === 'function' ? i.badge() : i.badge) || ''
  const item = (i) => `<a href="${i.href}" data-active="${i.id === page.dataset.page}"
      class="flex h-8 w-full items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-hidden hover:bg-sidebar-accent hover:text-sidebar-accent-foreground data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0">
      <i data-lucide="${i.icon}"></i><span class="truncate">${i.label}</span>
      ${i.phase ? `<span class="ml-auto rounded border border-dashed px-1 text-[10px] text-muted-foreground">${i.phase}</span>` : ''}
      ${badge(i) ? `<span class="ml-auto rounded-md bg-warning/15 px-1 text-xs font-medium tabular-nums text-warning" title="${badge(i)} ${i.badgeHint}">${badge(i)}</span>` : ''}</a>`
  const sidebar = `<aside id="sidebar" class="fixed inset-y-0 left-0 z-40 flex w-64 -translate-x-full flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-transform md:translate-x-0">
    <div class="flex flex-col gap-2 p-2">
      <a href="ringkasan.html" class="flex h-12 items-center gap-2 rounded-md p-2 hover:bg-sidebar-accent">
        <div class="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground"><i data-lucide="cloud-cog" class="size-4"></i></div>
        <span class="grid leading-tight"><span class="truncate text-sm font-semibold">CF Manager</span><span class="truncate text-xs text-muted-foreground">${ACCOUNTS.length} akun · ${ZONES.length} domain</span></span>
      </a>
    </div>
    <nav class="flex min-h-0 flex-1 flex-col gap-0 overflow-auto">${NAV.map((g) => `<div class="relative flex w-full min-w-0 flex-col p-2">
      ${g.label ? `<div class="flex h-8 shrink-0 items-center rounded-md px-2 text-xs font-medium text-sidebar-foreground/70">${g.label}</div>` : ''}
      <div class="flex flex-col gap-1">${g.items.map(item).join('')}</div></div>`).join('')}
    </nav>
    <div class="flex flex-col gap-2 p-2">
      <div class="relative">
        <button class="flex h-12 w-full items-center gap-2 rounded-md p-2 text-left text-sm hover:bg-sidebar-accent" onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">
          <span class="flex size-8 items-center justify-center rounded-lg bg-muted text-xs font-medium">AD</span>
          <span class="grid flex-1 leading-tight"><span class="truncate font-medium">${USER.name}</span><span class="truncate text-xs text-muted-foreground">${USER.username} · ${USER.role}</span></span>
          <i data-lucide="chevrons-up-down" class="ml-auto size-4"></i>
        </button>
        <div hidden class="absolute bottom-14 left-0 w-full rounded-md border bg-popover p-1 text-sm shadow-md">
          <a href="#" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="user-round"></i>Profil</a>
          <a href="masuk.html" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4"><i data-lucide="log-out"></i>Keluar</a>
        </div>
      </div>
    </div>
  </aside>
  <div id="scrim" class="fixed inset-0 z-30 bg-black/50 md:hidden" hidden></div>`
  const crumbs = (page.dataset.crumbs || current?.label || '').split('›').map((s) => s.trim()).filter(Boolean)
  const header = `<header class="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur">
    <button id="toggle" class="btn btn-ghost btn-icon -ml-1 size-7" aria-label="Buka menu"><i data-lucide="panel-left"></i></button>
    <span class="mr-2 h-4 w-px bg-border"></span>
    <nav aria-label="breadcrumb" id="crumbs" class="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">${crumbHtml(crumbs)}</nav>
    <div class="ml-auto flex items-center gap-2">
      <button id="palette" class="hidden h-8 w-56 items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-sm text-muted-foreground hover:bg-muted lg:flex"><i data-lucide="search" class="size-4"></i>Cari<kbd class="ml-auto rounded border bg-background px-1.5 text-[10px]">⌘K</kbd></button>
      <button class="btn btn-ghost btn-icon size-8" aria-label="Tema" onclick="document.documentElement.classList.toggle('dark')"><i data-lucide="sun-moon"></i></button>
    </div>
  </header>`

  const wrapper = document.createElement('div')
  wrapper.className = 'flex min-h-svh flex-col md:pl-64'
  wrapper.innerHTML = header
  page.classList.add('w-full', 'min-w-0', 'max-w-[1200px]', 'p-5', 'pb-12', 'md:p-8')
  page.before(wrapper)
  wrapper.append(page)
  wrapper.insertAdjacentHTML('beforebegin', sidebar)

  const aside = document.getElementById('sidebar'), scrim = document.getElementById('scrim')
  const setOpen = (open) => { aside.classList.toggle('-translate-x-full', !open); scrim.hidden = !open }
  document.getElementById('toggle').addEventListener('click', () => {
    if (window.matchMedia('(min-width: 768px)').matches) { aside.classList.toggle('md:translate-x-0'); aside.classList.toggle('md:-translate-x-full'); wrapper.classList.toggle('md:pl-64') }
    else setOpen(aside.classList.contains('-translate-x-full'))
  })
  scrim.addEventListener('click', () => setOpen(false))
  paletteSetup()
  P.icons()
})

function crumbHtml(parts) {
  return parts.map((p, i) => i === parts.length - 1
    ? `<span class="truncate text-foreground">${P.esc(p)}</span>`
    : `<span class="hidden truncate md:block">${P.esc(p)}</span><i data-lucide="chevron-right" class="hidden size-3.5 shrink-0 md:block"></i>`).join('')
}
/** Pages with a URL parameter (account, zone, tunnel) set their own breadcrumb. */
P.crumbs = (...parts) => { document.getElementById('crumbs').innerHTML = crumbHtml(parts); P.icons() }

// The command palette (Ctrl/⌘+K): pages, accounts, domains, and tunnels from the snapshot.
function paletteSetup() {
  document.body.insertAdjacentHTML('beforeend', `<div id="cmdk" data-overlay hidden class="fixed inset-0 z-50 bg-black/40 p-4 pt-[12vh]">
    <div class="mx-auto max-w-lg overflow-hidden rounded-xl border bg-popover shadow-2xl">
      <div class="flex items-center gap-2 border-b px-3"><i data-lucide="search" class="size-4 text-muted-foreground"></i><input id="cmdq" class="h-11 flex-1 bg-transparent text-sm outline-none" placeholder="Cari halaman, akun, domain, tunnel…"></div>
      <div id="cmdr" class="max-h-80 overflow-auto p-1 text-sm"></div>
      <div class="border-t px-3 py-2 text-[11px] text-muted-foreground">Dicari dari snapshot di Durable Object, tanpa memanggil API Cloudflare. Cari isi record di Ringkasan.</div>
    </div></div>`)
  const pages = NAV.flatMap((g) => g.items)
  const row = (href, icon, title, sub) => `<a href="${href}" class="flex items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-accent [&>svg]:size-4 [&>svg]:shrink-0"><i data-lucide="${icon}"></i><span class="min-w-0 flex-1 truncate">${P.esc(title)}</span>${sub ? `<span class="truncate text-xs text-muted-foreground">${P.esc(sub)}</span>` : ''}</a>`
  const head = (t) => `<div class="px-2 py-1.5 text-xs text-muted-foreground">${t}</div>`
  const render = () => {
    const q = document.getElementById('cmdq').value.trim().toLowerCase()
    const has = (s) => !q || s.toLowerCase().includes(q)
    const ps = pages.filter((p) => has(p.label)).slice(0, 5)
    const as = q ? ACCOUNTS.filter((a) => has(a.name)).slice(0, 4) : []
    const zs = q ? ZONES.filter((z) => has(z.name)).slice(0, 5) : []
    const ts = q ? TUNNELS.filter((t) => has(t.name)).slice(0, 4) : []
    document.getElementById('cmdr').innerHTML =
      (ps.length ? head('Halaman') + ps.map((p) => row(p.href, p.icon, p.label)).join('') : '') +
      (as.length ? head('Akun') + as.map((a) => row('dns.html?account=' + a.id, 'building-2', a.name)).join('') : '') +
      (zs.length ? head('Domain') + zs.map((z) => row(`dns.html?account=${z.account}&zone=${z.id}`, 'globe', z.name, CF.account(z.account).name)).join('') : '') +
      (ts.length ? head('Tunnel') + ts.map((t) => row(`tunnel.html?account=${t.account}&tunnel=${t.id}`, 'cable', t.name, CF.account(t.account).name)).join('') : '')
    P.icons()
  }
  const open = () => { P.open('cmdk'); document.getElementById('cmdq').value = ''; render(); setTimeout(() => document.getElementById('cmdq').focus()) }
  document.getElementById('cmdq').addEventListener('input', render)
  document.getElementById('palette')?.addEventListener('click', open)
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open() } })
}

/** Shared bits for the pages. */
P.q = (k) => new URLSearchParams(location.search).get(k)
P.syncBadge = (a) => a.sync === 'ok' ? `<span class="badge badge-success" title="Sinkron terakhir ${a.synced}"><i data-lucide="check"></i>${a.synced}</span>`
  : a.sync === 'partial' ? `<span class="badge badge-warning" title="Sebagian produk dilewati: token kurang izin"><i data-lucide="circle-alert"></i>${a.synced} · sebagian</span>`
  : `<span class="badge badge-destructive" title="Token kedaluwarsa"><i data-lucide="circle-x"></i>gagal · ${a.synced}</span>`
/** A confirmation dialog: P.confirm({ title, body, ok, danger }, onOk). */
P.confirm = ({ title, body, ok = 'Lanjutkan', danger = false }, onOk) => {
  let el = document.getElementById('confirm')
  if (!el) { document.body.insertAdjacentHTML('beforeend', `<div id="confirm" data-overlay hidden class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div class="card w-full max-w-md gap-4 px-6"><h2 class="text-lg font-semibold" id="cfTitle"></h2><div id="cfBody" class="text-sm text-muted-foreground"></div><div class="flex justify-end gap-2"><button class="btn btn-outline" data-close>Batal</button><button id="cfOk" class="btn"></button></div></div></div>`); el = document.getElementById('confirm') }
  document.getElementById('cfTitle').textContent = title
  document.getElementById('cfBody').innerHTML = body
  const b = document.getElementById('cfOk'); b.textContent = ok; b.className = 'btn ' + (danger ? 'btn-destructive' : 'btn-primary')
  b.onclick = () => { P.close('confirm'); onOk() }
  P.open('confirm')
}
})()
